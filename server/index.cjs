const http = require('node:http');
const https = require('node:https');
const { URL } = require('node:url');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream');
const { LiteClient, LiteRoundRobinEngine, LiteSingleEngine } = require('ton-lite-client');
const { Functions } = require('ton-lite-client/dist/schema');
const {
  Address,
  Cell,
  Dictionary,
  TupleReader,
  beginCell,
  parseTuple,
  serializeTuple,
} = require('@ton/core');
const { sha256_sync } = require('@ton/crypto');
const { TonApiClient, ContentType } = require('@ton-api/client');
const { generateCodeFromData } = require('@ton-community/tlb-codegen');
const ts = require('typescript');

const PORT = Number(process.env.PORT || 8080);
const CONFIG_URLS = {
  mainnet: 'https://ton.org/global.config.json',
  testnet: 'https://ton.org/testnet-global.config.json',
};

const PROVIDER_BASE_URLS = {
  tonapi: {
    mainnet: 'https://tonapi.io',
    testnet: 'https://testnet.tonapi.io',
  },
  toncenter: {
    mainnet: 'https://toncenter.com',
    testnet: 'https://testnet.toncenter.com',
  },
};

const PROVIDER_SCHEMA_PATHS = {
  tonapi: '/v2/openapi.json',
  toncenter: '/api/v3/doc.json',
};

const configCache = new Map();
const clientCache = new Map();
const customClientCache = new Map();
const schemaCache = new Map();
const apiCache = new Map();
const dnsRootCache = new Map();
const rateLimit = new Map();
const tlbCache = new Map();

const DEFAULT_TIMEOUT_MS = 10000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 60;
const TON_STORAGE_PROXY = process.env.TON_STORAGE_PROXY || '';
const TON_STORAGE_PATH_PREFIX = process.env.TON_STORAGE_PATH_PREFIX || '/tonstorage/';
const TON_STORAGE_TIMEOUT_MS = Number(process.env.TON_STORAGE_TIMEOUT_MS || 120000);

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head']);
const LITE_METHOD_ALIASES = {
  getTime: 'getCurrentTime',
  getOneTransaction: 'getAccountTransaction',
  getTransactions: 'getAccountTransactions',
};

function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const signal = controller.signal;
  const merged = { ...options, signal };
  return fetch(url, merged).finally(() => clearTimeout(timeout));
}

function getClientId(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function checkRateLimit(req) {
  const id = getClientId(req);
  const now = Date.now();
  const entry = rateLimit.get(id);
  if (!entry || now > entry.resetAt) {
    rateLimit.set(id, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX) {
    return false;
  }
  entry.count += 1;
  return true;
}

function getCached(key) {
  const cached = apiCache.get(key);
  if (!cached) return null;
  if (Date.now() > cached.expiresAt) {
    apiCache.delete(key);
    return null;
  }
  return cached.data;
}

function setCached(key, data, ttlMs) {
  apiCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

function intToIP(int) {
  const part1 = int & 255;
  const part2 = (int >> 8) & 255;
  const part3 = (int >> 16) & 255;
  const part4 = (int >> 24) & 255;
  return `${part4}.${part3}.${part2}.${part1}`;
}

function normalizeHost(ipValue) {
  if (typeof ipValue === 'string') {
    return ipValue;
  }

  if (typeof ipValue === 'number') {
    return intToIP(ipValue);
  }

  throw new Error('Invalid liteserver ip');
}

async function fetchConfig(network) {
  if (!CONFIG_URLS[network]) {
    throw new Error('Unsupported network');
  }

  const cached = configCache.get(network);
  const now = Date.now();
  if (cached && now - cached.timestamp < 5 * 60 * 1000) {
    return cached.data;
  }

  const res = await fetchWithTimeout(CONFIG_URLS[network]);
  if (!res.ok) {
    throw new Error(`Failed to load config (${res.status})`);
  }

  const data = await res.json();
  configCache.set(network, { data, timestamp: now });
  return data;
}

function buildClientFromConfig(config) {
  const servers = Array.isArray(config?.liteservers) ? config.liteservers : [];

  if (!servers.length) {
    throw new Error('No liteservers available in config');
  }

  const engines = servers.slice(0, 8).map((server) => {
    if (!server?.id?.key || !server?.port) {
      throw new Error('Invalid liteserver entry');
    }
    const host = `tcp://${normalizeHost(server.ip)}:${server.port}`;
    return new LiteSingleEngine({
      host,
      publicKey: Buffer.from(server.id.key, 'base64'),
    });
  });

  const engine = new LiteRoundRobinEngine(engines);
  return new LiteClient({ engine });
}

async function getClient(network, customConfig) {
  if (network === 'custom') {
    if (!customConfig || typeof customConfig !== 'object') {
      throw new Error('Custom config is required');
    }
    const hash = crypto
      .createHash('sha256')
      .update(JSON.stringify(customConfig))
      .digest('hex');
    const cached = customClientCache.get(hash);
    if (cached) {
      return cached;
    }
    const client = buildClientFromConfig(customConfig);
    customClientCache.set(hash, client);
    return client;
  }

  const cached = clientCache.get(network);
  if (cached) {
    return cached;
  }

  const config = await fetchConfig(network);
  const client = buildClientFromConfig(config);
  clientCache.set(network, client);
  return client;
}

function normalize(value) {
  if (Buffer.isBuffer(value)) {
    return value.toString('base64');
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (Array.isArray(value)) {
    return value.map((item) => normalize(item));
  }

  if (value && typeof value === 'object') {
    const output = {};
    for (const [key, item] of Object.entries(value)) {
      output[key] = normalize(item);
    }
    return output;
  }

  return value;
}

function normalizeBase64(value) {
  let normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  if (pad) {
    normalized += '='.repeat(4 - pad);
  }
  return normalized;
}

function decodeBocBuffer(input, format = 'auto') {
  const raw = String(input ?? '').trim();
  if (!raw) {
    throw new Error('BOC is required');
  }
  const compact = raw.startsWith('0x') || raw.startsWith('0X') ? raw.slice(2) : raw;
  if (format === 'hex') {
    return Buffer.from(compact, 'hex');
  }
  if (format === 'base64') {
    return Buffer.from(normalizeBase64(raw), 'base64');
  }
  if (/^[0-9a-fA-F]+$/.test(compact) && compact.length % 2 === 0) {
    return Buffer.from(compact, 'hex');
  }
  return Buffer.from(normalizeBase64(raw), 'base64');
}

function normalizeTlbValue(value, seen = new WeakSet()) {
  if (Buffer.isBuffer(value)) {
    return value.toString('base64');
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (value instanceof Address) {
    return value.toString({ bounceable: true, urlSafe: true });
  }
  if (value instanceof Cell) {
    return {
      boc: value.toBoc({ idx: false, crc32: true }).toString('base64'),
      hash: value.hash().toString('hex'),
    };
  }
  if (value instanceof Dictionary) {
    const entries = [];
    for (const [key, val] of value) {
      entries.push([normalizeTlbValue(key, seen), normalizeTlbValue(val, seen)]);
    }
    return entries;
  }
  if (value && typeof value === 'object') {
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);
    if (value instanceof Map) {
      return Array.from(value.entries()).map(([key, val]) => [
        normalizeTlbValue(key, seen),
        normalizeTlbValue(val, seen),
      ]);
    }
    if (value instanceof Set) {
      return Array.from(value.values()).map((item) => normalizeTlbValue(item, seen));
    }
    if (Array.isArray(value)) {
      return value.map((item) => normalizeTlbValue(item, seen));
    }
    const output = {};
    for (const [key, item] of Object.entries(value)) {
      output[key] = normalizeTlbValue(item, seen);
    }
    return output;
  }
  return value;
}

async function compileTlbModule(tlbText) {
  const hash = crypto.createHash('sha256').update(tlbText).digest('hex');
  const cached = tlbCache.get(hash);
  if (cached) {
    return cached;
  }
  const tsCode = await generateCodeFromData(tlbText, 'typescript');
  const jsCode = ts.transpileModule(tsCode, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2019,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  const fn = new Function('require', 'exports', 'module', jsCode);
  fn(require, module.exports, module);
  const exportsObj = module.exports;
  const loaders = Object.keys(exportsObj).filter((name) => name.startsWith('load'));
  const entry = { exports: exportsObj, loaders };
  tlbCache.set(hash, entry);
  return entry;
}

function parseNumber(value, label) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new Error(`${label} must be a number`);
  }
  return num;
}

function parseBigInt(value, label) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return BigInt(value);
  if (typeof value === 'string' && value.trim()) {
    return BigInt(value.trim());
  }
  throw new Error(`${label} must be a bigint`);
}

function parseBoolean(value, label) {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error(`${label} must be true or false`);
}

function parseBufferValue(value, label) {
  if (Buffer.isBuffer(value)) {
    return value;
  }
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${label} is required`);
  }
  const hexCandidate = trimmed.startsWith('0x') ? trimmed.slice(2) : trimmed;
  if (/^[0-9a-fA-F]+$/.test(hexCandidate) && hexCandidate.length % 2 === 0) {
    return Buffer.from(hexCandidate, 'hex');
  }
  return Buffer.from(trimmed, 'base64');
}

function parseNumberList(value, label) {
  if (Array.isArray(value)) {
    return value.map((item, index) => parseNumber(item, `${label}[${index}]`));
  }
  if (typeof value === 'string') {
    const parts = value
      .split(/[\s,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (!parts.length) {
      throw new Error(`${label} is required`);
    }
    return parts.map((item, index) => parseNumber(item, `${label}[${index}]`));
  }
  throw new Error(`${label} must be a string or array`);
}

function parseAddressValue(value, label) {
  if (value instanceof Address) return value;
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} is required`);
  }
  return Address.parse(value.trim());
}

function parseQueryArgs(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const out = {};
  if (raw.timeout !== undefined && raw.timeout !== '') {
    out.timeout = parseNumber(raw.timeout, 'queryArgs.timeout');
  }
  if (raw.awaitSeqno !== undefined && raw.awaitSeqno !== '') {
    out.awaitSeqno = parseNumber(raw.awaitSeqno, 'queryArgs.awaitSeqno');
  }
  return Object.keys(out).length ? out : undefined;
}

function parseBlockSelector(value, label) {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'object') return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    try {
      return JSON.parse(trimmed);
    } catch {
      throw new Error(`${label} must be valid JSON`);
    }
  }
  throw new Error(`${label} must be an object or JSON string`);
}

function bigIntToBuffer(value, size = 32) {
  const hex = value.toString(16).padStart(size * 2, '0');
  return Buffer.from(hex.slice(-size * 2), 'hex');
}

function normalizeDnsName(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) {
    throw new Error('params.name is required');
  }
  const noTrailingDot = trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed;
  const labels = noTrailingDot.split('.').filter(Boolean);
  if (!labels.length) {
    throw new Error('DNS name is invalid');
  }
  const internal = labels.reverse().map((label) => `${label}\0`).join('');
  return {
    name: noTrailingDot,
    bytes: Buffer.from(internal, 'utf8'),
  };
}

function getDnsCategory(value) {
  const name = typeof value === 'string' && value.trim() ? value.trim() : 'wallet';
  const hash = sha256_sync(name);
  return BigInt(`0x${hash.toString('hex')}`);
}

function getDnsCacheKey(network, config) {
  if (network !== 'custom') return network;
  const hash = crypto
    .createHash('sha256')
    .update(JSON.stringify(config || {}))
    .digest('hex');
  return `custom:${hash}`;
}

async function getDnsRoot(client, cacheKey) {
  const cached = dnsRootCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.address;
  }
  const master = await client.getMasterchainInfo();
  const extras = await client.getConfig(master.last);
  const paramCell = extras?.config?.get(4);
  if (!paramCell) {
    throw new Error('DNS root not found in config param 4');
  }
  const slice = paramCell.beginParse();
  const hash = slice.loadUintBig(256);
  const address = new Address(-1, bigIntToBuffer(hash));
  dnsRootCache.set(cacheKey, { address, expiresAt: Date.now() + 5 * 60 * 1000 });
  return address;
}

function parseDnsRecord(cell) {
  if (!cell) return null;
  const slice = cell.beginParse();
  if (slice.remainingBits < 16) return null;
  const tag = slice.loadUint(16);
  if (tag === 0x9fd3) {
    const address = slice.loadAddress();
    const flags = slice.loadUint(8);
    return { type: 'wallet', address, flags, tag };
  }
  if (tag === 0xba93) {
    const address = slice.loadAddress();
    return { type: 'resolver', address, tag };
  }
  return { type: 'unknown', tag };
}

async function runDnsResolve(client, resolver, bytes, category, block, queryArgs) {
  const sliceCell = beginCell().storeBuffer(bytes).endCell();
  const paramsCell = serializeTuple([
    { type: 'slice', cell: sliceCell },
    { type: 'int', value: category },
  ]);
  const res = await client.runMethod(
    resolver,
    'dnsresolve',
    paramsCell.toBoc({ idx: false, crc32: true }),
    block,
    queryArgs,
  );
  if (res.exitCode !== 0) {
    throw new Error(`dnsresolve failed (exit ${res.exitCode})`);
  }
  if (!res.result) {
    return { resolvedBits: 0n, record: null };
  }
  const tuple = parseTuple(Cell.fromBoc(Buffer.from(res.result, 'base64'))[0]);
  const reader = new TupleReader(tuple);
  const resolvedBits = reader.readBigNumber();
  const recordCell = reader.readCellOpt();
  return { resolvedBits, record: recordCell };
}

async function resolveDnsName(client, cacheKey, name, category, queryArgs) {
  const { name: normalizedName, bytes } = normalizeDnsName(name);
  const master = await client.getMasterchainInfo();
  const block = master.last;
  const root = await getDnsRoot(client, cacheKey);
  let resolver = root;
  let remaining = bytes;
  const steps = [];

  for (let i = 0; i < 8; i += 1) {
    const { resolvedBits, record } = await runDnsResolve(
      client,
      resolver,
      remaining,
      category,
      block,
      queryArgs,
    );
    const resolvedBytes = resolvedBits / 8n;
    if (resolvedBits % 8n !== 0n) {
      throw new Error('DNS resolution returned non-byte-aligned bits');
    }
    const resolvedCount = Number(resolvedBytes);
    if (resolvedCount > remaining.length) {
      throw new Error('DNS resolution returned invalid bit length');
    }
    remaining = remaining.slice(resolvedCount);
    const parsed = parseDnsRecord(record);
    steps.push({
      resolver: resolver.toString(),
      resolvedBits: resolvedBits.toString(),
      remainingBytes: remaining.length,
      recordType: parsed?.type || null,
      recordTag: parsed?.tag ? `0x${parsed.tag.toString(16)}` : null,
      recordAddress: parsed?.address ? parsed.address.toString() : null,
      recordFlags: parsed?.flags ?? null,
      recordBoc: record ? record.toBoc({ idx: false, crc32: true }).toString('base64') : null,
    });

    if (remaining.length === 0) {
      if (parsed?.type === 'wallet' && parsed.address) {
        return { name: normalizedName, address: parsed.address, steps };
      }
      return { name: normalizedName, address: null, steps };
    }

    if (parsed?.type !== 'resolver' || !parsed.address) {
      return { name: normalizedName, address: null, steps };
    }
    resolver = parsed.address;
  }

  throw new Error('DNS resolution exceeded max depth');
}

async function resolveBlockId(client, block) {
  if (!block || block.mode === 'last' || block.useMasterchainLast) {
    const master = await client.getMasterchainInfo();
    return master.last;
  }

  if (block.mode === 'utime' || block.utime !== undefined) {
    const utime = parseNumber(block.utime, 'block.utime');
    const workchain = parseNumber(block.workchain, 'block.workchain');
    const shard = String(block.shard || '').trim();
    if (!shard) {
      throw new Error('block.shard is required');
    }
    const header = await client.lookupBlockByUtime({ workchain, shard, utime });
    return header.id;
  }

  if (block.mode === 'lt' || block.lt !== undefined) {
    const lt = parseBigInt(block.lt, 'block.lt');
    const workchain = parseNumber(block.workchain, 'block.workchain');
    const shard = String(block.shard || '').trim();
    if (!shard) {
      throw new Error('block.shard is required');
    }
    const header = await client.lookupBlockByLt({ workchain, shard, lt });
    return header.id;
  }

  const workchain = parseNumber(block.workchain, 'block.workchain');
  const shard = String(block.shard || '').trim();
  const seqno = parseNumber(block.seqno, 'block.seqno');
  if (!shard) {
    throw new Error('block.shard is required');
  }

  if (block.rootHash && block.fileHash) {
    return {
      workchain,
      shard,
      seqno,
      rootHash: parseBufferValue(block.rootHash, 'block.rootHash'),
      fileHash: parseBufferValue(block.fileHash, 'block.fileHash'),
    };
  }

  const header = await client.lookupBlockByID({ workchain, shard, seqno });
  return header.id;
}

function normalizeUrl(url) {
  if (!url) return '';
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

async function fetchJson(url) {
  const res = await fetchWithTimeout(url);
  if (!res.ok) {
    throw new Error(`Failed to load schema (${res.status})`);
  }
  return res.json();
}

function resolveRef(root, ref) {
  if (!ref || typeof ref !== 'string' || !ref.startsWith('#/')) {
    return null;
  }
  return ref
    .slice(2)
    .split('/')
    .reduce((acc, key) => (acc && acc[key] !== undefined ? acc[key] : null), root);
}

function normalizeSchema(schema) {
  if (!schema) return null;
  if (schema.$ref) {
    return { ref: schema.$ref };
  }
  const normalized = {
    type: schema.type,
    format: schema.format,
    enum: schema.enum,
    default: schema.default,
  };
  if (schema.items) {
    normalized.items = normalizeSchema(schema.items);
  }
  return normalized;
}

function normalizeOpenApi(spec) {
  const methods = [];
  for (const [path, pathItem] of Object.entries(spec.paths || {})) {
    const commonParams = Array.isArray(pathItem.parameters)
      ? pathItem.parameters
          .map((param) => resolveRef(spec, param.$ref) || param)
          .filter(Boolean)
      : [];

    for (const [method, operation] of Object.entries(pathItem)) {
      if (!HTTP_METHODS.has(method)) continue;
      if (!operation || typeof operation !== 'object') continue;

      const opParams = Array.isArray(operation.parameters)
        ? operation.parameters
            .map((param) => resolveRef(spec, param.$ref) || param)
            .filter(Boolean)
        : [];
      const allParams = [...commonParams, ...opParams].filter((param) => param.in !== 'cookie');

      const parameters = allParams
        .filter((param) => param.in !== 'body')
        .map((param) => ({
          name: param.name,
          in: param.in,
          required: Boolean(param.required),
          description: param.description,
          schema: normalizeSchema(param.schema),
        }));

      let requestBody;
      const rawRequestBody =
        resolveRef(spec, operation.requestBody?.$ref) || operation.requestBody;
      if (rawRequestBody && rawRequestBody.content) {
        const contentTypes = Object.keys(rawRequestBody.content);
        const preferred =
          contentTypes.find((type) => type.includes('json')) || contentTypes[0];
        const schema = normalizeSchema(rawRequestBody.content[preferred]?.schema);
        requestBody = {
          required: Boolean(rawRequestBody.required),
          description: rawRequestBody.description,
          contentTypes,
          schema,
        };
      }

      methods.push({
        id: operation.operationId || `${method.toUpperCase()} ${path}`,
        method: method.toUpperCase(),
        path,
        summary: operation.summary,
        description: operation.description,
        tags: operation.tags || [],
        parameters,
        requestBody,
      });
    }
  }
  return {
    title: spec.info?.title,
    version: spec.info?.version,
    methods,
  };
}

function normalizeSwagger(spec) {
  const methods = [];
  for (const [path, pathItem] of Object.entries(spec.paths || {})) {
    const commonParams = Array.isArray(pathItem.parameters)
      ? pathItem.parameters
          .map((param) => resolveRef(spec, param.$ref) || param)
          .filter(Boolean)
      : [];

    for (const [method, operation] of Object.entries(pathItem)) {
      if (!HTTP_METHODS.has(method)) continue;
      if (!operation || typeof operation !== 'object') continue;

      const opParams = Array.isArray(operation.parameters)
        ? operation.parameters
            .map((param) => resolveRef(spec, param.$ref) || param)
            .filter(Boolean)
        : [];
      const allParams = [...commonParams, ...opParams];
      const bodyParam = allParams.find((param) => param.in === 'body');

      const parameters = allParams
        .filter((param) => param.in !== 'body')
        .map((param) => ({
          name: param.name,
          in: param.in,
          required: Boolean(param.required),
          description: param.description,
          schema: normalizeSchema(
            param.schema || {
              type: param.type,
              format: param.format,
              enum: param.enum,
              default: param.default,
              items: param.items,
            },
          ),
        }));

      let requestBody;
      if (bodyParam) {
        requestBody = {
          required: Boolean(bodyParam.required),
          description: bodyParam.description,
          contentTypes: operation.consumes || spec.consumes || ['application/json'],
          schema: normalizeSchema(bodyParam.schema),
        };
      }

      methods.push({
        id: operation.operationId || `${method.toUpperCase()} ${path}`,
        method: method.toUpperCase(),
        path,
        summary: operation.summary,
        description: operation.description,
        tags: operation.tags || [],
        parameters,
        requestBody,
      });
    }
  }
  return {
    title: spec.info?.title,
    version: spec.info?.version,
    methods,
  };
}

async function getProviderSchema(provider, baseUrlOverride) {
  const baseUrl =
    normalizeUrl(baseUrlOverride) ||
    PROVIDER_BASE_URLS[provider]?.mainnet ||
    '';
  const cacheKey = `${provider}:${baseUrl}`;
  const cached = schemaCache.get(cacheKey);
  const now = Date.now();
  if (cached && now - cached.timestamp < 10 * 60 * 1000) {
    return cached.data;
  }
  const schemaUrl = `${baseUrl}${PROVIDER_SCHEMA_PATHS[provider]}`;
  const rawSchema = await fetchJson(schemaUrl);
  const normalized =
    provider === 'toncenter' ? normalizeSwagger(rawSchema) : normalizeOpenApi(rawSchema);
  const data = {
    provider,
    source: schemaUrl,
    ...normalized,
  };
  schemaCache.set(cacheKey, { data, timestamp: now });
  return data;
}

function applyPathParams(path, params) {
  let result = path;
  result = result.replace(/{([^}]+)}/g, (match, key) => {
    const value = params?.[key];
    if (value === undefined || value === null || value === '') {
      throw new Error(`Missing path parameter: ${key}`);
    }
    return encodeURIComponent(String(value));
  });
  result = result.replace(/:([A-Za-z0-9_]+)/g, (match, key) => {
    const value = params?.[key];
    if (value === undefined || value === null || value === '') {
      throw new Error(`Missing path parameter: ${key}`);
    }
    return encodeURIComponent(String(value));
  });
  return result;
}

function coerceQueryValue(value) {
  if (value === null || value === undefined) return undefined;
  if (Array.isArray(value)) return value;
  return value;
}

async function handleTonapiRequest(body) {
  const baseUrl = normalizeUrl(body?.baseUrl || PROVIDER_BASE_URLS.tonapi.mainnet);
  const method = body?.method?.toUpperCase();
  const path = body?.path;
  const query = body?.query || {};
  const headers = body?.headers || {};
  const token = body?.token || '';
  const payload = body?.body;
  const pathParams = body?.pathParams || {};

  if (!method || !path) {
    throw new Error('method and path are required');
  }

  const client = new TonApiClient({
    baseUrl,
    apiKey: token || undefined,
    fetch: (input, init) => fetchWithTimeout(input, init),
  });

  const resolvedPath = applyPathParams(path, pathParams);
  const cacheKey =
    method === 'GET' && payload === undefined
      ? `tonapi|${baseUrl}|${method}|${resolvedPath}|${JSON.stringify(query)}|${JSON.stringify(headers)}|${token}`
      : null;
  if (cacheKey) {
    const cached = getCached(cacheKey);
    if (cached) {
      return cached;
    }
  }
  const requestParams = {
    method,
    path: resolvedPath,
    query: Object.keys(query).length ? query : undefined,
    headers: Object.keys(headers).length ? headers : undefined,
    format: 'json',
  };
  if (payload !== undefined) {
    requestParams.body = payload;
    requestParams.type = ContentType.Json;
  }

  const data = await client.http.request(requestParams);
  const result = {
    provider: 'tonapi',
    baseUrl,
    method,
    path: resolvedPath,
    data,
  };
  if (cacheKey) {
    setCached(cacheKey, result, 10000);
  }
  return result;
}

async function handleToncenterRequest(body) {
  const baseUrl = normalizeUrl(body?.baseUrl || PROVIDER_BASE_URLS.toncenter.mainnet);
  const method = body?.method?.toUpperCase();
  const path = body?.path;
  const query = body?.query || {};
  const headers = body?.headers || {};
  const token = body?.token || '';
  const payload = body?.body;
  const pathParams = body?.pathParams || {};

  if (!method || !path) {
    throw new Error('method and path are required');
  }

  const resolvedPath = applyPathParams(path, pathParams);
  const url = new URL(`${baseUrl}${resolvedPath}`);
  Object.entries(query).forEach(([key, value]) => {
    const coerced = coerceQueryValue(value);
    if (coerced === undefined || coerced === '') return;
    if (Array.isArray(coerced)) {
      coerced.forEach((item) => url.searchParams.append(key, String(item)));
    } else {
      url.searchParams.append(key, String(coerced));
    }
  });

  const finalHeaders = {
    ...headers,
    ...(token ? { 'X-Api-Key': token } : {}),
  };

  const cacheKey =
    method === 'GET' && payload === undefined
      ? `toncenter|${baseUrl}|${method}|${resolvedPath}|${url.searchParams.toString()}|${JSON.stringify(headers)}|${token}`
      : null;
  if (cacheKey) {
    const cached = getCached(cacheKey);
    if (cached) {
      return cached;
    }
  }

  let requestBody;
  if (payload !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
    requestBody = JSON.stringify(payload);
  }

  const res = await fetchWithTimeout(url, {
    method,
    headers: finalHeaders,
    body: requestBody,
  });

  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    const message = data?.error || data?.message || `Request failed (${res.status})`;
    throw new Error(message);
  }

  const result = {
    provider: 'toncenter',
    baseUrl,
    method,
    path: resolvedPath,
    status: res.status,
    data,
  };
  if (cacheKey) {
    setCached(cacheKey, result, 10000);
  }
  return result;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        req.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
  });
}

async function handleQuery(body) {
  const network = body?.network === 'testnet' ? 'testnet' : body?.network === 'custom' ? 'custom' : 'mainnet';
  const rawMethod = body?.method;
  const method = LITE_METHOD_ALIASES[rawMethod] ?? rawMethod;
  const params = body?.params ?? {};
  const config = body?.config;
  const queryArgs = parseQueryArgs(body?.queryArgs);

  const client = await getClient(network, config);

  switch (method) {
    case 'getMasterchainInfo':
      return {
        network,
        method,
        data: await client.getMasterchainInfo(queryArgs),
      };
    case 'getMasterchainInfoExt':
      return {
        network,
        method,
        data: await client.getMasterchainInfoExt(queryArgs),
      };
    case 'getCurrentTime':
      return {
        network,
        method,
        data: await client.getCurrentTime(queryArgs),
      };
    case 'getVersion':
      return {
        network,
        method,
        data: await client.getVersion(queryArgs),
      };
    case 'resolveDns': {
      const name = params.name ?? params.domain ?? '';
      const category = getDnsCategory(params.category);
      const cacheKey = getDnsCacheKey(network, config);
      const resolved = await resolveDnsName(client, cacheKey, name, category, queryArgs);
      return {
        network,
        method,
        data: {
          name: resolved.name,
          address: resolved.address ? resolved.address.toString() : null,
          rawAddress: resolved.address ? resolved.address.toRawString() : null,
          steps: resolved.steps,
        },
      };
    }
    case 'getBlock': {
      const block = await resolveBlockId(client, params.block);
      const data = await client.engine.query(
        Functions.liteServer_getBlock,
        { kind: 'liteServer.getBlock', id: block },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'getState': {
      const block = await resolveBlockId(client, params.block);
      const data = await client.engine.query(
        Functions.liteServer_getState,
        { kind: 'liteServer.getState', id: block },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'getConfig': {
      const block = await resolveBlockId(client, params.block);
      return {
        network,
        method,
        data: await client.getConfig(block, queryArgs),
      };
    }
    case 'getAccountState': {
      const address = parseAddressValue(params.address, 'params.address');
      const block = await resolveBlockId(client, params.block);
      const data = await client.getAccountState(address, block);
      return { network, method, data };
    }
    case 'getAccountStateRaw': {
      const address = parseAddressValue(params.address, 'params.address');
      const block = await resolveBlockId(client, params.block);
      const data = await client.getAccountStateRaw(address, block, queryArgs);
      return { network, method, data };
    }
    case 'getAccountStatePrunned': {
      const address = parseAddressValue(params.address, 'params.address');
      const block = await resolveBlockId(client, params.block);
      const data = await client.getAccountStatePrunned(address, block, queryArgs);
      return { network, method, data };
    }
    case 'getAccountTransaction': {
      const address = parseAddressValue(params.address, 'params.address');
      if (!params.lt) {
        throw new Error('params.lt is required');
      }
      const lt = String(params.lt);
      const block = await resolveBlockId(client, params.block);
      const data = await client.getAccountTransaction(address, lt, block);
      return { network, method, data };
    }
    case 'getAccountTransactions': {
      const address = parseAddressValue(params.address, 'params.address');
      if (!params.lt) {
        throw new Error('params.lt is required');
      }
      if (!params.hash) {
        throw new Error('params.hash is required');
      }
      if (params.count === undefined) {
        throw new Error('params.count is required');
      }
      const lt = String(params.lt);
      const hash = parseBufferValue(params.hash, 'params.hash');
      const count = parseNumber(params.count, 'params.count');
      const data = await client.getAccountTransactions(address, lt, hash, count, queryArgs);
      return { network, method, data };
    }
    case 'runMethod': {
      const address = parseAddressValue(params.address, 'params.address');
      if (!params.method) {
        throw new Error('params.method is required');
      }
      if (!params.params) {
        throw new Error('params.params is required');
      }
      const block = await resolveBlockId(client, params.block);
      const data = await client.runMethod(
        address,
        String(params.method),
        parseBufferValue(params.params, 'params.params'),
        block,
        queryArgs,
      );
      return { network, method, data };
    }
    case 'runSmcMethod': {
      const address = parseAddressValue(params.address, 'params.address');
      if (params.methodId === undefined && params.method === undefined) {
        throw new Error('params.methodId is required');
      }
      if (!params.params) {
        throw new Error('params.params is required');
      }
      const block = await resolveBlockId(client, params.block);
      const mode = params.mode !== undefined ? parseNumber(params.mode, 'params.mode') : 4;
      const methodId = parseBigInt(params.methodId ?? params.method, 'params.methodId').toString();
      const data = await client.engine.query(
        Functions.liteServer_runSmcMethod,
        {
          kind: 'liteServer.runSmcMethod',
          mode,
          id: block,
          account: { kind: 'liteServer.accountId', workchain: address.workChain, id: address.hash },
          methodId,
          params: parseBufferValue(params.params, 'params.params'),
        },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'sendMessage': {
      if (!params.message) {
        throw new Error('params.message is required');
      }
      const data = await client.sendMessage(parseBufferValue(params.message, 'params.message'));
      return { network, method, data };
    }
    case 'lookupBlock': {
      const workchain = parseNumber(params.workchain, 'params.workchain');
      const shard = String(params.shard || '').trim();
      if (!shard) {
        throw new Error('params.shard is required');
      }
      const rawMode = params.mode !== undefined ? parseNumber(params.mode, 'params.mode') : undefined;
      const lt = params.lt !== undefined && params.lt !== '' ? parseBigInt(params.lt, 'params.lt') : null;
      const utime =
        params.utime !== undefined && params.utime !== '' ? parseNumber(params.utime, 'params.utime') : null;
      const mode = rawMode ?? (lt !== null ? 2 : utime !== null ? 4 : 1);
      if (mode === 1 && params.seqno === undefined) {
        throw new Error('params.seqno is required for mode 1');
      }
      if (mode === 2 && lt === null) {
        throw new Error('params.lt is required for mode 2');
      }
      if (mode === 4 && utime === null) {
        throw new Error('params.utime is required for mode 4');
      }
      const seqno = mode === 1 ? parseNumber(params.seqno, 'params.seqno') : 0;
      const data = await client.engine.query(
        Functions.liteServer_lookupBlock,
        {
          kind: 'liteServer.lookupBlock',
          mode,
          id: { kind: 'tonNode.blockId', workchain, shard, seqno },
          lt: mode === 2 ? lt.toString() : null,
          utime: mode === 4 ? utime : null,
        },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'lookupBlockByID': {
      const workchain = parseNumber(params.workchain, 'params.workchain');
      const shard = String(params.shard || '').trim();
      const seqno = parseNumber(params.seqno, 'params.seqno');
      if (!shard) {
        throw new Error('params.shard is required');
      }
      const data = await client.lookupBlockByID({ workchain, shard, seqno });
      return { network, method, data };
    }
    case 'lookupBlockByUtime': {
      const workchain = parseNumber(params.workchain, 'params.workchain');
      const shard = String(params.shard || '').trim();
      const utime = parseNumber(params.utime, 'params.utime');
      if (!shard) {
        throw new Error('params.shard is required');
      }
      const data = await client.lookupBlockByUtime({ workchain, shard, utime });
      return { network, method, data };
    }
    case 'lookupBlockByLt': {
      const workchain = parseNumber(params.workchain, 'params.workchain');
      const shard = String(params.shard || '').trim();
      const lt = parseBigInt(params.lt, 'params.lt');
      if (!shard) {
        throw new Error('params.shard is required');
      }
      const data = await client.lookupBlockByLt({ workchain, shard, lt });
      return { network, method, data };
    }
    case 'getBlockHeader': {
      const block = await resolveBlockId(client, params.block);
      const data = await client.getBlockHeader(block);
      return { network, method, data };
    }
    case 'getAllShardsInfo': {
      const block = await resolveBlockId(client, params.block);
      const data = await client.getAllShardsInfo(block);
      return { network, method, data };
    }
    case 'getShardInfo': {
      const block = await resolveBlockId(client, params.block);
      const workchain = parseNumber(params.workchain, 'params.workchain');
      const shard = String(params.shard || '').trim();
      if (!shard) {
        throw new Error('params.shard is required');
      }
      const exact = parseBoolean(params.exact, 'params.exact') ?? false;
      const data = await client.engine.query(
        Functions.liteServer_getShardInfo,
        {
          kind: 'liteServer.getShardInfo',
          id: block,
          workchain,
          shard,
          exact,
        },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'listBlockTransactions': {
      const block = await resolveBlockId(client, params.block);
      const mode = parseNumber(params.mode, 'params.mode');
      const count = parseNumber(params.count, 'params.count');
      let after;
      if (params.after && typeof params.after === 'object') {
        if (params.after.account && params.after.lt) {
          after = {
            account: parseBufferValue(params.after.account, 'params.after.account'),
            lt: parseBigInt(params.after.lt, 'params.after.lt'),
          };
        }
      }
      if (params.afterAccount && params.afterLt) {
        after = {
          account: parseBufferValue(params.afterAccount, 'params.afterAccount'),
          lt: parseBigInt(params.afterLt, 'params.afterLt'),
        };
      }
      const wantProof =
        params.wantProof === true || params.wantProof === 'true' ? true : undefined;
      const data = await client.listBlockTransactions(
        block,
        {
          mode,
          count,
          after,
          wantProof,
        },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'getFullBlock': {
      const seqno = parseNumber(params.seqno, 'params.seqno');
      const data = await client.getFullBlock(seqno);
      return { network, method, data };
    }
    case 'getBlockProof': {
      const knownBlock = await resolveBlockId(client, params.block);
      let targetBlock = null;
      const targetBlockParams = parseBlockSelector(params.targetBlock, 'params.targetBlock');
      if (targetBlockParams) {
        targetBlock = await resolveBlockId(client, targetBlockParams);
      }
      let mode = params.mode !== undefined ? parseNumber(params.mode, 'params.mode') : 0;
      if (targetBlock) {
        if (params.mode === undefined) {
          mode |= 1;
        }
      } else if (mode & 1) {
        throw new Error('params.targetBlock is required when mode includes target block');
      }
      const data = await client.engine.query(
        Functions.liteServer_getBlockProof,
        {
          kind: 'liteServer.getBlockProof',
          mode,
          knownBlock,
          targetBlock,
        },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'getConfigAll': {
      const block = await resolveBlockId(client, params.block);
      const mode = params.mode !== undefined ? parseNumber(params.mode, 'params.mode') : 0;
      const data = await client.engine.query(
        Functions.liteServer_getConfigAll,
        { kind: 'liteServer.getConfigAll', mode, id: block },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'getConfigParams': {
      const block = await resolveBlockId(client, params.block);
      const mode = params.mode !== undefined ? parseNumber(params.mode, 'params.mode') : 0;
      const paramList = parseNumberList(params.paramList, 'params.paramList');
      const data = await client.engine.query(
        Functions.liteServer_getConfigParams,
        { kind: 'liteServer.getConfigParams', mode, id: block, paramList },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'getValidatorStats': {
      const block = await resolveBlockId(client, params.block);
      const mode = params.mode !== undefined ? parseNumber(params.mode, 'params.mode') : 0;
      const limit = parseNumber(params.limit, 'params.limit');
      let startAfter = null;
      if (params.startAfter) {
        startAfter = parseBufferValue(params.startAfter, 'params.startAfter');
      }
      let modifiedAfter = null;
      if (params.modifiedAfter !== undefined && params.modifiedAfter !== '') {
        modifiedAfter = parseNumber(params.modifiedAfter, 'params.modifiedAfter');
      }
      const data = await client.engine.query(
        Functions.liteServer_getValidatorStats,
        {
          kind: 'liteServer.getValidatorStats',
          mode,
          id: block,
          limit,
          startAfter,
          modifiedAfter,
        },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'getShardBlockProof': {
      const block = await resolveBlockId(client, params.block);
      const data = await client.engine.query(
        Functions.liteServer_getShardBlockProof,
        { kind: 'liteServer.getShardBlockProof', id: block },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'getLibraries': {
      let hashes = params.hashes;
      if (typeof hashes === 'string') {
        hashes = hashes
          .split(/\r?\n|,/)
          .map((value) => value.trim())
          .filter(Boolean);
      }
      if (!Array.isArray(hashes) || hashes.length === 0) {
        throw new Error('params.hashes is required');
      }
      const buffers = hashes.map((hash) => parseBufferValue(hash, 'params.hashes'));
      const data = await client.getLibraries(buffers, queryArgs);
      return { network, method, data };
    }
    case 'queryPrefix': {
      const data = await client.engine.query(
        Functions.liteServer_queryPrefix,
        { kind: 'liteServer.queryPrefix' },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'query': {
      if (!params.data) {
        throw new Error('params.data is required');
      }
      const data = await client.engine.query(
        Functions.liteServer_query,
        { kind: 'liteServer.query', data: parseBufferValue(params.data, 'params.data') },
        queryArgs,
      );
      return { network, method, data };
    }
    case 'waitMasterchainSeqno': {
      const seqno = parseNumber(params.seqno, 'params.seqno');
      const timeoutMs = parseNumber(params.timeoutMs, 'params.timeoutMs');
      const data = await client.engine.query(
        Functions.liteServer_waitMasterchainSeqno,
        { kind: 'liteServer.waitMasterchainSeqno', seqno, timeoutMs },
        queryArgs,
      );
      return { network, method, data };
    }
    default:
      throw new Error('Unsupported method');
  }
}

function jsonReplacer(_key, value) {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (Buffer.isBuffer(value)) {
    return value.toString('base64');
  }
  return value;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload, jsonReplacer);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function pickProxyClient(url) {
  return url.protocol === 'https:' ? https : http;
}

function sanitizeProxyHeaders(headers) {
  const hopByHop = new Set([
    'connection',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'te',
    'trailers',
    'transfer-encoding',
    'upgrade',
  ]);
  const sanitized = {};
  Object.entries(headers || {}).forEach(([key, value]) => {
    if (hopByHop.has(key.toLowerCase())) return;
    sanitized[key] = value;
  });
  return sanitized;
}

function extractTonStorageTarget(url, hostHeader) {
  const host = (hostHeader || '').split(',')[0].trim().split(':')[0];
  if (host && host.toLowerCase().endsWith('.bag')) {
    const bagId = host.slice(0, -4);
    if (/^[0-9a-fA-F]{64}$/.test(bagId)) {
      return { bagId: bagId.toLowerCase(), path: url.pathname.replace(/^\/+/, ''), search: url.search };
    }
  }

  const prefix = TON_STORAGE_PATH_PREFIX.endsWith('/')
    ? TON_STORAGE_PATH_PREFIX
    : `${TON_STORAGE_PATH_PREFIX}/`;
  if (url.pathname.startsWith(prefix)) {
    const trimmed = url.pathname.slice(prefix.length);
    const [bagIdRaw, ...pathParts] = trimmed.split('/');
    if (/^[0-9a-fA-F]{64}$/.test(bagIdRaw || '')) {
      return {
        bagId: bagIdRaw.toLowerCase(),
        path: pathParts.join('/'),
        search: url.search,
      };
    }
  }

  return null;
}

function proxyTonStorage(req, res, target) {
  if (!TON_STORAGE_PROXY) {
    return sendJson(res, 502, { ok: false, error: 'TON_STORAGE_PROXY is not configured.' });
  }

  const proxyUrl = new URL(TON_STORAGE_PROXY);
  const client = pickProxyClient(proxyUrl);
  const targetPath = target.path ? target.path.replace(/^\/+/, '') : '';
  const targetUrl = `http://${target.bagId}.bag/${targetPath}${target.search || ''}`;
  const headers = sanitizeProxyHeaders(req.headers);
  headers.host = `${target.bagId}.bag`;

  const proxyReq = client.request(
    {
      hostname: proxyUrl.hostname,
      port: proxyUrl.port || (proxyUrl.protocol === 'https:' ? 443 : 80),
      family: 4,
      method: req.method,
      path: targetUrl,
      headers,
      timeout: TON_STORAGE_TIMEOUT_MS,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, sanitizeProxyHeaders(proxyRes.headers));
      pipeline(proxyRes, res, () => undefined);
    },
  );

  proxyReq.on('timeout', () => {
    proxyReq.destroy(new Error('Proxy timeout'));
  });

  proxyReq.on('error', (err) => {
    sendJson(res, 502, { ok: false, error: err.message || 'Proxy error' });
  });

  if (req.method === 'GET' || req.method === 'HEAD') {
    proxyReq.end();
    return;
  }

  pipeline(req, proxyReq, () => undefined);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);
  const tonStorageTarget = extractTonStorageTarget(url, req.headers.host);
  if (tonStorageTarget) {
    return proxyTonStorage(req, res, tonStorageTarget);
  }

  if (url.pathname.startsWith('/api/') && url.pathname !== '/api/health') {
    if (!checkRateLimit(req)) {
      return sendJson(res, 429, { ok: false, error: 'Rate limit exceeded' });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/schema/tonapi') {
    try {
      const baseUrl = url.searchParams.get('baseUrl') || PROVIDER_BASE_URLS.tonapi.mainnet;
      const schema = await getProviderSchema('tonapi', baseUrl);
      return sendJson(res, 200, { ok: true, ...schema });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Schema load failed';
      return sendJson(res, 400, { ok: false, error: message });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/schema/toncenter') {
    try {
      const baseUrl = url.searchParams.get('baseUrl') || PROVIDER_BASE_URLS.toncenter.mainnet;
      const schema = await getProviderSchema('toncenter', baseUrl);
      return sendJson(res, 200, { ok: true, ...schema });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Schema load failed';
      return sendJson(res, 400, { ok: false, error: message });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/query') {
    readJsonBody(req)
      .then(async (parsed) => {
        const start = Date.now();
        const result = await handleQuery(parsed);
        const durationMs = Date.now() - start;
        return sendJson(res, 200, {
          ok: true,
          durationMs,
          ...result,
          data: normalize(result.data),
        });
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'Unknown error';
        return sendJson(res, 400, { ok: false, error: message });
      });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/tlb/decode') {
    readJsonBody(req)
      .then(async (parsed) => {
        const tlbText = String(parsed?.tlb ?? '').trim();
        const rootType = String(parsed?.root ?? parsed?.rootType ?? '').trim();
        const boc = parsed?.boc;
        const format = parsed?.format ?? 'auto';

        if (!tlbText) {
          throw new Error('TL-B schema is required');
        }
        if (!rootType) {
          throw new Error('Root type is required');
        }
        if (!boc) {
          throw new Error('BOC is required');
        }

        const { exports: tlbExports, loaders } = await compileTlbModule(tlbText);
        const desiredName = `load${rootType}`;
        let loader = tlbExports[desiredName];
        if (!loader) {
          const match = loaders.find(
            (name) => name.toLowerCase() === desiredName.toLowerCase(),
          );
          if (match) loader = tlbExports[match];
        }

        if (!loader) {
          return sendJson(res, 400, {
            ok: false,
            error: `Loader for ${rootType} not found`,
            available: loaders.map((name) => name.replace(/^load/, '')),
          });
        }

        const buffer = decodeBocBuffer(boc, format);
        const cells = Cell.fromBoc(buffer);
        if (!cells.length) {
          throw new Error('BOC has no cells');
        }
        const slice = cells[0].beginParse();
        const args = [slice];
        if (loader.length > 1) {
          const anyLoader = (innerSlice) => innerSlice.asCell();
          for (let index = 1; index < loader.length; index += 1) {
            args.push(anyLoader);
          }
        }
        const value = loader(...args);
        return sendJson(res, 200, {
          ok: true,
          rootType,
          remainingBits: slice.remainingBits,
          remainingRefs: slice.remainingRefs,
          value: normalizeTlbValue(value),
        });
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'TL-B decode failed';
        return sendJson(res, 400, { ok: false, error: message });
      });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/tonapi/request') {
    readJsonBody(req)
      .then(async (parsed) => {
        const start = Date.now();
        const result = await handleTonapiRequest(parsed);
        const durationMs = Date.now() - start;
        return sendJson(res, 200, {
          ok: true,
          durationMs,
          ...result,
          data: normalize(result.data),
        });
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'Request failed';
        return sendJson(res, 400, { ok: false, error: message });
      });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/toncenter/request') {
    readJsonBody(req)
      .then(async (parsed) => {
        const start = Date.now();
        const result = await handleToncenterRequest(parsed);
        const durationMs = Date.now() - start;
        return sendJson(res, 200, {
          ok: true,
          durationMs,
          ...result,
          data: normalize(result.data),
        });
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'Request failed';
        return sendJson(res, 400, { ok: false, error: message });
      });
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Not found' });
});

if (require.main === module) {
  server.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`API listening on ${PORT}`);
  });
}

module.exports = {
  server,
  intToIP,
  normalizeHost,
  parseNumber,
  parseBigInt,
  parseBoolean,
  parseBufferValue,
  parseNumberList,
  parseAddressValue,
  parseQueryArgs,
  parseBlockSelector,
  bigIntToBuffer,
  normalizeDnsName,
  getDnsCategory,
  getDnsCacheKey,
  normalizeSchema,
  normalizeOpenApi,
  normalizeSwagger,
  resolveRef,
  applyPathParams,
  coerceQueryValue,
  extractTonStorageTarget,
  sanitizeProxyHeaders,
  handleTonapiRequest,
  handleToncenterRequest,
  rateLimit,
};
