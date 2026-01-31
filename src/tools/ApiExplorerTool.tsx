import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  Alert,
  Button,
  Icon,
  SegmentedRadioGroup,
  TextArea,
  TextInput,
} from '@gravity-ui/uikit';
import { Play } from '@gravity-ui/icons';

import { BocInlinePopover } from '../components/BocInlinePopover';
import { CopyButton } from '../components/CopyButton';
import { InlineLinks } from '../components/InlineLinks';
import { TransactionPreview } from '../components/TransactionPreview';
import { ToolLayout } from '../components/ToolLayout';
import {
  findBlockArtifactsInText,
  type DetectedBlockArtifact,
} from '../lib/blockArtifacts';
import { highlightJson } from '../lib/jsonHighlight';
import { findTransactionsInText, type DetectedTransaction } from '../lib/tx';
import { getPackedState, readToolParams, setToolStateUrl } from '../lib/urlState';
import { buildToolUrl } from '../lib/toolLinks';
import { buildBlockProofAction, buildBocAction } from '../components/inlineActions';

type Network = 'mainnet' | 'testnet' | 'custom';

type ApiSchemaHint = {
  type?: string;
  format?: string;
  enum?: unknown[];
  default?: unknown;
  items?: ApiSchemaHint | null;
  ref?: string;
};

type ApiParameter = {
  name: string;
  in: string;
  required: boolean;
  description?: string;
  schema?: ApiSchemaHint | null;
};

type ApiRequestBody = {
  required?: boolean;
  description?: string;
  contentTypes?: string[];
  schema?: ApiSchemaHint | null;
};

type ApiMethod = {
  id: string;
  method: string;
  path: string;
  summary?: string;
  description?: string;
  tags?: string[];
  parameters: ApiParameter[];
  requestBody?: ApiRequestBody;
};

type ApiSchema = {
  provider: string;
  title?: string;
  version?: string;
  source?: string;
  methods: ApiMethod[];
};

type ApiHistoryItem = {
  id: string;
  methodId: string;
  method: string;
  path: string;
  baseUrl: string;
  network: Network;
  timestamp: number;
  ok: boolean;
  durationMs?: number;
  paramValues: Record<string, string>;
  bodyText?: string;
};

type ApiUrlState = {
  network?: Network;
  baseUrl?: string;
  token?: string;
  methodId?: string;
  methodFilter?: string;
  paramValues?: Record<string, string>;
  bodyText?: string;
};

type ProviderConfig = {
  id: 'tonapi' | 'toncenter';
  title: string;
  description: string;
  schemaEndpoint: string;
  requestEndpoint: string;
  tokenLabel: string;
  tokenHint: string;
  defaultBaseUrls: {
    mainnet: string;
    testnet: string;
  };
};

const PROVIDERS: Record<ProviderConfig['id'], ProviderConfig> = {
  tonapi: {
    id: 'tonapi',
    title: 'TONAPI',
    description: 'Request TONAPI endpoints from the latest OpenAPI schema.',
    schemaEndpoint: '/api/schema/tonapi',
    requestEndpoint: '/api/tonapi/request',
    tokenLabel: 'TONAPI token',
    tokenHint: 'Authorization: Bearer <token>',
    defaultBaseUrls: {
      mainnet: 'https://tonapi.io',
      testnet: 'https://testnet.tonapi.io',
    },
  },
  toncenter: {
    id: 'toncenter',
    title: 'TON Center',
    description: 'Query toncenter indexer endpoints (v3).',
    schemaEndpoint: '/api/schema/toncenter',
    requestEndpoint: '/api/toncenter/request',
    tokenLabel: 'toncenter API key',
    tokenHint: 'X-Api-Key: <token>',
    defaultBaseUrls: {
      mainnet: 'https://toncenter.com',
      testnet: 'https://testnet.toncenter.com',
    },
  },
};

function paramKey(param: ApiParameter) {
  return `${param.in}:${param.name}`;
}

function describeSchema(schema?: ApiSchemaHint | null): string {
  if (!schema) return '';
  if (schema.ref) {
    const parts = schema.ref.split('/');
    return parts[parts.length - 1] || schema.ref;
  }
  if (schema.type === 'array' && schema.items) {
    const item = describeSchema(schema.items);
    return item ? `array<${item}>` : 'array';
  }
  const typeLabel = schema.type ? schema.type : '';
  const formatLabel = schema.format ? `:${schema.format}` : '';
  return `${typeLabel}${formatLabel}`.trim();
}

function buildParamHint(param: ApiParameter): string {
  const parts: string[] = [];
  if (param.in) parts.push(param.in);
  if (param.required) parts.push('required');
  const schemaHint = describeSchema(param.schema);
  if (schemaHint) parts.push(schemaHint);
  if (param.schema?.enum?.length) {
    parts.push(`enum: ${param.schema.enum.join(', ')}`);
  }
  if (param.schema?.default !== undefined) {
    parts.push(`default: ${param.schema.default}`);
  }
  return parts.join(' • ');
}

function applyPathParams(path: string, params: Record<string, unknown>) {
  let result = path;
  result = result.replace(/{([^}]+)}/g, (_match, key) => {
    const value = params?.[key];
    if (value === undefined || value === null || value === '') {
      throw new Error(`Missing path parameter: ${key}`);
    }
    return encodeURIComponent(String(value));
  });
  result = result.replace(/:([A-Za-z0-9_]+)/g, (_match, key) => {
    const value = params?.[key];
    if (value === undefined || value === null || value === '') {
      throw new Error(`Missing path parameter: ${key}`);
    }
    return encodeURIComponent(String(value));
  });
  return result;
}

function escapeSingleQuotes(value: string) {
  return value.replace(/'/g, "'\"'\"'");
}

function buildCurlCommand(params: {
  provider: ProviderConfig['id'];
  baseUrl: string;
  method: string;
  path: string;
  pathParams: Record<string, unknown>;
  query: Record<string, unknown>;
  headers: Record<string, string>;
  bodyValue?: unknown;
  token?: string;
}) {
  const resolvedPath = applyPathParams(params.path, params.pathParams);
  const url = new URL(`${params.baseUrl}${resolvedPath}`);
  Object.entries(params.query).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    if (Array.isArray(value)) {
      value.forEach((item) => url.searchParams.append(key, String(item)));
    } else {
      url.searchParams.append(key, String(value));
    }
  });

  const finalHeaders: Record<string, string> = { ...params.headers };
  if (params.token) {
    if (params.provider === 'tonapi') {
      finalHeaders.Authorization = `Bearer ${params.token}`;
    } else {
      finalHeaders['X-Api-Key'] = params.token;
    }
  }

  const curlParts = [`curl -X ${params.method.toUpperCase()} '${url.toString()}'`];
  Object.entries(finalHeaders).forEach(([key, value]) => {
    curlParts.push(`-H '${escapeSingleQuotes(`${key}: ${value}`)}'`);
  });
  if (params.bodyValue !== undefined) {
    curlParts.push(`-H 'Content-Type: application/json'`);
    curlParts.push(`-d '${escapeSingleQuotes(JSON.stringify(params.bodyValue))}'`);
  }
  return curlParts.join(' ');
}

function coerceValue(raw: string, schema?: ApiSchemaHint | null) {
  if (!schema?.type) return raw;
  if (schema.type === 'boolean') {
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return raw;
  }
  if (schema.type === 'integer' || schema.type === 'number') {
    const num = Number(raw);
    return Number.isNaN(num) ? raw : num;
  }
  if (schema.type === 'array') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return raw.split(',').map((item) => item.trim()).filter(Boolean);
      }
    }
    return raw.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return raw;
}

function ApiExplorerTool({ config }: { config: ProviderConfig }) {
  const [network, setNetwork] = useState<Network>('mainnet');
  const [baseUrl, setBaseUrl] = useState(() => {
    if (typeof window === 'undefined') return config.defaultBaseUrls.mainnet;
    return (
      window.localStorage.getItem(`tonaxe-api:${config.id}:baseUrl`) ||
      config.defaultBaseUrls.mainnet
    );
  });
  const [token, setToken] = useState(() => {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem(`tonaxe-api:${config.id}:token`) || '';
  });
  const [schema, setSchema] = useState<ApiSchema | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [methodFilter, setMethodFilter] = useState('');
  const [selectedMethodId, setSelectedMethodId] = useState<string | null>(null);
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [bodyText, setBodyText] = useState('');
  const [responseText, setResponseText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'response' | null>(null);
  const [copiedTxIndex, setCopiedTxIndex] = useState<number | null>(null);
  const [activeTxIndex, setActiveTxIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [highlightedResponse, setHighlightedResponse] = useState('');
  const [highlightedBocs, setHighlightedBocs] = useState<string[]>([]);
  const [inlineBoc, setInlineBoc] = useState<string | null>(null);
  const [inlineAnchor, setInlineAnchor] = useState<DOMRect | null>(null);
  const [inlineArtifact, setInlineArtifact] = useState<DetectedBlockArtifact | null>(null);
  const [history, setHistory] = useState<ApiHistoryItem[]>([]);
  const applyHistoryRef = useRef<ApiHistoryItem | null>(null);
  const initialUrlState = useMemo<ApiUrlState | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = readToolParams(config.id, { prefix: `${config.id}_` });
    const readValue = (key: string) => {
      const value = params[key];
      return value && value.trim() ? value : undefined;
    };
    const readJson = <T,>(key: string): T | undefined => {
      const raw = readValue(key);
      if (!raw) return undefined;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return undefined;
      }
    };
    const networkValue = readValue('network');
    const parsedNetwork =
      networkValue === 'mainnet' || networkValue === 'testnet' || networkValue === 'custom'
        ? networkValue
        : undefined;
    return {
      network: parsedNetwork,
      baseUrl: readValue('baseUrl'),
      token: readValue('token'),
      methodId: readValue('method'),
      methodFilter: readValue('filter'),
      paramValues: readJson<Record<string, string>>('params'),
      bodyText: readValue('body'),
    };
  }, [config.id]);
  const initialUrlStateRef = useRef<ApiUrlState | null>(initialUrlState);
  const initialStateAppliedRef = useRef(false);
  const initialSkipUrlSync =
    typeof window === 'undefined'
      ? true
      : Boolean(getPackedState()?.tool === config.id);
  const skipUrlSyncRef = useRef(initialSkipUrlSync);

  useEffect(() => {
    if (network === 'custom') return;
    const nextBaseUrl = config.defaultBaseUrls[network] ?? config.defaultBaseUrls.mainnet;
    setBaseUrl((current) => {
      if (
        current === config.defaultBaseUrls.mainnet ||
        current === config.defaultBaseUrls.testnet
      ) {
        return nextBaseUrl;
      }
      return current;
    });
  }, [network, config.defaultBaseUrls]);

  useEffect(() => {
    if (!initialUrlState) return;
    if (initialUrlState.network) setNetwork(initialUrlState.network);
    if (initialUrlState.baseUrl) setBaseUrl(initialUrlState.baseUrl);
    if (initialUrlState.token) setToken(initialUrlState.token);
    if (initialUrlState.methodFilter) setMethodFilter(initialUrlState.methodFilter);
    if (initialUrlState.methodId) setSelectedMethodId(initialUrlState.methodId);
  }, [initialUrlState]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(`tonaxe-api:${config.id}:baseUrl`, baseUrl);
  }, [baseUrl, config.id]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (token) {
      window.localStorage.setItem(`tonaxe-api:${config.id}:token`, token);
    } else {
      window.localStorage.removeItem(`tonaxe-api:${config.id}:token`);
    }
  }, [token, config.id]);

  const loadSchema = async (schemaBaseUrl = config.defaultBaseUrls.mainnet) => {
    setSchemaLoading(true);
    setSchemaError(null);
    try {
      const res = await fetch(
        `${config.schemaEndpoint}?baseUrl=${encodeURIComponent(schemaBaseUrl)}`,
      );
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Schema load failed');
      }
      const { ok: _ok, ...schemaPayload } = json;
      setSchema(schemaPayload as ApiSchema);
      if (schemaPayload.methods?.length) {
        setSelectedMethodId((current) => current || schemaPayload.methods[0].id);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Schema load failed';
      setSchemaError(message);
    } finally {
      setSchemaLoading(false);
    }
  };

  useEffect(() => {
    loadSchema();
  }, [config.schemaEndpoint]);

  const methods = useMemo(() => schema?.methods ?? [], [schema]);
  const filteredMethods = useMemo(() => {
    if (!methodFilter.trim()) return methods;
    const needle = methodFilter.trim().toLowerCase();
    return methods.filter(
      (method) =>
        method.path.toLowerCase().includes(needle) ||
        method.method.toLowerCase().includes(needle) ||
        (method.summary || '').toLowerCase().includes(needle) ||
        (method.id || '').toLowerCase().includes(needle),
    );
  }, [methods, methodFilter]);

  useEffect(() => {
    if (!methods.length) {
      setSelectedMethodId(null);
      return;
    }
    if (!selectedMethodId || !methods.some((method) => method.id === selectedMethodId)) {
      setSelectedMethodId(methods[0].id);
    }
  }, [methods, selectedMethodId]);

  const selectedMethod = useMemo(() => {
    if (!selectedMethodId) return null;
    return methods.find((method) => method.id === selectedMethodId) ?? null;
  }, [methods, selectedMethodId]);

  useEffect(() => {
    if (!selectedMethod) return;
    const defaults: Record<string, string> = {};
    selectedMethod.parameters.forEach((param) => {
      const key = paramKey(param);
      if (param.schema?.default !== undefined && param.schema?.default !== null) {
        defaults[key] = String(param.schema.default);
      }
    });
    const pendingHistory = applyHistoryRef.current;
    if (pendingHistory && pendingHistory.methodId === selectedMethod.id) {
      const merged = { ...defaults, ...(pendingHistory.paramValues ?? {}) };
      setParamValues(merged);
      if (selectedMethod.requestBody) {
        setBodyText(pendingHistory.bodyText ?? '{\n  \n}');
      } else {
        setBodyText('');
      }
      applyHistoryRef.current = null;
      return;
    }
    const initialState = initialUrlStateRef.current;
    if (!initialStateAppliedRef.current && initialState?.methodId === selectedMethod.id) {
      const merged = { ...defaults, ...(initialState.paramValues ?? {}) };
      setParamValues(merged);
      if (selectedMethod.requestBody) {
        setBodyText(initialState.bodyText ?? '{\n  \n}');
      } else {
        setBodyText('');
      }
      initialStateAppliedRef.current = true;
      return;
    }
    setParamValues(defaults);
    setBodyText(selectedMethod.requestBody ? '{\n  \n}' : '');
  }, [selectedMethod?.id]);

  const updateUrlState = useCallback(
    (nextState: ApiUrlState, options: { push?: boolean } = {}) => {
      if (typeof window === 'undefined') return;
      const packed: Record<string, string> = {};
      if (nextState.network) packed.network = nextState.network;
      if (nextState.baseUrl) packed.baseUrl = nextState.baseUrl;
      if (nextState.token) packed.token = nextState.token;
      if (nextState.methodId) packed.method = nextState.methodId;
      if (nextState.methodFilter) packed.filter = nextState.methodFilter;
      if (nextState.paramValues && Object.keys(nextState.paramValues).length) {
        packed.params = JSON.stringify(nextState.paramValues);
      }
      if (nextState.bodyText) packed.body = nextState.bodyText;
      setToolStateUrl(config.id, packed, options);
    },
    [config.id],
  );

  const hasResponse = useMemo(
    () => responseText.trim().length > 0,
    [responseText],
  );
  const detectedTransactions = useMemo(
    () => findTransactionsInText(responseText),
    [responseText],
  );
  const detectedBlockArtifacts = useMemo(
    () => findBlockArtifactsInText(responseText),
    [responseText],
  );
  const artifactByBoc = useMemo(() => {
    const map = new Map<string, DetectedBlockArtifact>();
    detectedBlockArtifacts.forEach((item) => {
      if (item.boc && !map.has(item.boc)) {
        map.set(item.boc, item);
      }
    });
    return map;
  }, [detectedBlockArtifacts]);

  useEffect(() => {
    setActiveTxIndex(0);
  }, [detectedTransactions.length]);

  const activeTx = detectedTransactions[activeTxIndex];

  useEffect(() => {
    const { html, bocs } = highlightJson(responseText);
    setHighlightedResponse(html);
    setHighlightedBocs(bocs);
    setInlineBoc(null);
    setInlineAnchor(null);
    setInlineArtifact(null);
  }, [responseText]);

  const handleCopy = async () => {
    if (!responseText) return;
    try {
      await navigator.clipboard.writeText(responseText);
      setCopiedField('response');
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      setCopiedField(null);
    }
  };

  const openBocInspector = (boc: string) => {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem('tonaxe-boc', boc);
    window.location.assign(buildToolUrl('boc-inspector', { bocSource: 'session' }));
  };

  const openBlockTool = (artifact: DetectedBlockArtifact) => {
    if (typeof window === 'undefined') return;
    const params: Record<string, string> = {};
    if (artifact.blockId) {
      params.blockId = JSON.stringify(artifact.blockId);
    }
    if (artifact.boc) {
      const key = `tonaxe-block-${artifact.kind}`;
      window.sessionStorage.setItem(key, artifact.boc);
      params.bocSource = 'session';
      params.bocKind = artifact.kind;
    }
    window.location.assign(buildToolUrl('block-proofs', params));
  };

  const handleCopyTx = async (index: number, tx: DetectedTransaction) => {
    if (!tx.source) return;
    try {
      await navigator.clipboard.writeText(tx.source);
      setCopiedTxIndex(index);
      setTimeout(() => setCopiedTxIndex(null), 1500);
    } catch {
      setCopiedTxIndex(null);
    }
  };

  const handleOpenTxInBoc = (tx: DetectedTransaction) => {
    if (!tx.source) return;
    openBocInspector(tx.source);
  };

  const handleJsonClick = (event: React.MouseEvent<HTMLPreElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const linkMatch = target.closest('.json-link') as HTMLElement | null;
    if (linkMatch) {
      const url = linkMatch.getAttribute('data-url');
      if (url) {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      return;
    }
    const addressMatch = target.closest('.json-address') as HTMLElement | null;
    if (addressMatch) {
      const address = addressMatch.getAttribute('data-address');
      if (address) {
        navigator.clipboard.writeText(address).catch(() => null);
      }
      return;
    }
    const bocMatch = target.closest('.json-boc') as HTMLElement | null;
    if (!bocMatch) return;
    const indexValue = bocMatch.getAttribute('data-boc-index');
    if (!indexValue) return;
    const index = Number(indexValue);
    if (!Number.isFinite(index)) return;
    const boc = highlightedBocs[index];
    if (!boc) return;
    const rect = bocMatch.getBoundingClientRect();
    setInlineAnchor(rect);
    setInlineBoc(boc);
    setInlineArtifact(artifactByBoc.get(boc) ?? null);
  };

  const applyHistory = (item: ApiHistoryItem) => {
    applyHistoryRef.current = item;
    setNetwork(item.network);
    setBaseUrl(item.baseUrl);
    setSelectedMethodId(item.methodId);
    setParamValues(item.paramValues);
    const useBody =
      selectedMethod && selectedMethod.id === item.methodId && !selectedMethod.requestBody
        ? ''
        : item.bodyText ?? '';
    setBodyText(useBody);
    if (item.methodId === selectedMethodId) {
      applyHistoryRef.current = null;
    }
  };

  const buildRequestPayload = () => {
    if (!selectedMethod) {
      throw new Error('Select a method.');
    }
    updateUrlState(
      {
        network,
        baseUrl,
        token,
        methodId: selectedMethod.id,
        methodFilter: methodFilter.trim() ? methodFilter : undefined,
        paramValues: Object.fromEntries(
          Object.entries(paramValues).filter(([, value]) => value !== ''),
        ),
        bodyText: bodyText.trim() ? bodyText : undefined,
      },
      { push: true },
    );

    const pathParams: Record<string, unknown> = {};
    const query: Record<string, unknown> = {};
    const headers: Record<string, string> = {};
    const missing: string[] = [];

    selectedMethod.parameters.forEach((param) => {
      const key = paramKey(param);
      const rawValue = paramValues[key] ?? '';
      if (!rawValue) {
        if (param.required) {
          missing.push(param.name);
        }
        return;
      }
      const coerced = coerceValue(rawValue, param.schema);
      if (param.in === 'path') {
        pathParams[param.name] = coerced;
      } else if (param.in === 'query') {
        query[param.name] = coerced;
      } else if (param.in === 'header') {
        headers[param.name] = String(coerced);
      }
    });

    if (missing.length) {
      throw new Error(`Missing required parameters: ${missing.join(', ')}`);
    }

    let bodyValue: unknown = undefined;
    if (bodyText.trim()) {
      try {
        bodyValue = JSON.parse(bodyText);
      } catch {
        throw new Error('Body must be valid JSON.');
      }
    } else if (selectedMethod.requestBody?.required) {
      throw new Error('Body is required for this method.');
    }

    return {
      pathParams,
      query,
      headers,
      bodyValue,
    };
  };

  const handleSend = async () => {
    if (!selectedMethod) return;
    setIsLoading(true);
    setError(null);

    try {
      const { pathParams, query, headers, bodyValue } = buildRequestPayload();
      const res = await fetch(config.requestEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl,
          method: selectedMethod.method,
          path: selectedMethod.path,
          pathParams,
          query,
          headers,
          body: bodyValue,
          token,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Request failed.');
      }
      setResponseText(JSON.stringify(json, null, 2));
      setHistory((current) => [
        {
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          methodId: selectedMethod.id,
          method: selectedMethod.method,
          path: selectedMethod.path,
          baseUrl,
          network,
          timestamp: Date.now(),
          ok: true,
          durationMs: json.durationMs,
          paramValues: { ...paramValues },
          bodyText,
        },
        ...current,
      ].slice(0, 20));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Request failed.';
      setError(message);
      setHistory((current) => [
        {
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          methodId: selectedMethod.id,
          method: selectedMethod.method,
          path: selectedMethod.path,
          baseUrl,
          network,
          timestamp: Date.now(),
          ok: false,
          paramValues: { ...paramValues },
          bodyText,
        },
        ...current,
      ].slice(0, 20));
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyCurl = async () => {
    if (!selectedMethod) return;
    try {
      const { pathParams, query, headers, bodyValue } = buildRequestPayload();
      const curl = buildCurlCommand({
        provider: config.id,
        baseUrl,
        method: selectedMethod.method,
        path: selectedMethod.path,
        pathParams,
        query,
        headers,
        bodyValue,
        token,
      });
      await navigator.clipboard.writeText(curl);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to build cURL.';
      setError(message);
    }
  };

  useEffect(() => {
    if (skipUrlSyncRef.current) {
      skipUrlSyncRef.current = false;
      return;
    }
    updateUrlState({
      network,
      baseUrl,
      token,
      methodId: selectedMethodId ?? undefined,
      methodFilter: methodFilter.trim() ? methodFilter : undefined,
      paramValues: Object.fromEntries(
        Object.entries(paramValues).filter(([, value]) => value !== ''),
      ),
      bodyText: bodyText.trim() ? bodyText : undefined,
    });
  }, [
    network,
    baseUrl,
    token,
    selectedMethodId,
    methodFilter,
    paramValues,
    bodyText,
    updateUrlState,
  ]);

  const settings = (
    <div className="control-row triple">
      <div className="control-group">
        <div className="control-label">Network</div>
        <SegmentedRadioGroup value={network} onUpdate={setNetwork} size="m">
          <SegmentedRadioGroup.Option value="mainnet">Mainnet</SegmentedRadioGroup.Option>
          <SegmentedRadioGroup.Option value="testnet">Testnet</SegmentedRadioGroup.Option>
          <SegmentedRadioGroup.Option value="custom">Custom</SegmentedRadioGroup.Option>
        </SegmentedRadioGroup>
      </div>
      <div className="control-group">
        <div className="control-label">Base URL</div>
        <TextInput
          value={baseUrl}
          size="m"
          placeholder="https://"
          onUpdate={setBaseUrl}
        />
        <div className="control-hint">Override the default endpoint if needed.</div>
      </div>
      <div className="control-group">
        <div className="control-label">{config.tokenLabel}</div>
        <TextInput
          value={token}
          size="m"
          type="password"
          placeholder="Optional"
          onUpdate={setToken}
        />
        <div className="control-hint">{config.tokenHint}</div>
      </div>
    </div>
  );

  return (
    <ToolLayout
      title={config.title}
      description={config.description}
      actions={
        <>
          <Button
            view="outlined"
            size="m"
            onClick={() => loadSchema(baseUrl)}
            loading={schemaLoading}
          >
            Reload schema
          </Button>
          <Button view="outlined" size="m" onClick={handleCopyCurl}>
            Copy cURL
          </Button>
          <Button view="action" size="m" onClick={handleSend} loading={isLoading}>
            <Icon data={Play} size={16} />
            Send request
          </Button>
        </>
      }
      settings={settings}
      settingsTitle="Request settings"
    >
      <div className="api-explorer-grid">
        <section className="panel api-methods-panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Methods</div>
              <div className="panel-hint">
                {schema?.title ? `${schema.title} • ` : ''}
                {schema?.version ? `v${schema.version}` : 'Schema'}
              </div>
            </div>
          </div>
          <TextInput
            value={methodFilter}
            size="m"
            placeholder="Filter methods"
            onUpdate={setMethodFilter}
          />
          <div className="method-list">
            {filteredMethods.map((method) => (
              <Button
                key={method.id}
                view="flat"
                size="m"
                width="max"
                pin="brick-brick"
                selected={method.id === selectedMethodId}
                className="method-item"
                onClick={() => setSelectedMethodId(method.id)}
              >
                <span className="method-line is-truncated">
                  <span
                    className="method-badge"
                    data-method={method.method.toLowerCase()}
                  >
                    {method.method}
                  </span>
                  <span className="method-path">{method.path}</span>
                </span>
              </Button>
            ))}
          </div>
        </section>

        <div className="api-request-stack">
          <section className="panel request-panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Request</div>
                <div className="panel-hint">Parameters and body</div>
              </div>
            </div>
            <div className="request-scroll">
              {selectedMethod ? (
                <div className="method-details">
                  <div className="method-selected">
                    <div className="method-line is-truncated">
                      <span
                        className="method-badge"
                        data-method={selectedMethod.method.toLowerCase()}
                      >
                        {selectedMethod.method}
                      </span>
                      <span className="method-path">{selectedMethod.path}</span>
                    </div>
                    <div className="method-summary">
                      {selectedMethod.summary || selectedMethod.description || selectedMethod.id}
                    </div>
                  </div>
                  <div className="panel-title">Parameters</div>
                  {selectedMethod.parameters.length ? (
                    <div className="parameter-list">
                      {selectedMethod.parameters.map((param) => {
                        const key = paramKey(param);
                        return (
                          <div key={key} className="control-group">
                            <div className="control-label">{param.name}</div>
                            <TextInput
                              value={paramValues[key] ?? ''}
                              size="m"
                              placeholder={param.required ? 'Required' : 'Optional'}
                              onUpdate={(value) =>
                                setParamValues((current) => ({ ...current, [key]: value }))
                              }
                            />
                            <div className="control-hint">{buildParamHint(param)}</div>
                            {param.description ? (
                              <div className="control-hint">{param.description}</div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="panel-hint">No parameters.</div>
                  )}

                  {selectedMethod.requestBody ? (
                    <div className="request-body">
                      <div className="panel-title">Body</div>
                      <div className="panel-hint">
                        {selectedMethod.requestBody.contentTypes?.join(', ') ||
                          'application/json'}
                      </div>
                      {selectedMethod.requestBody.description ? (
                        <div className="panel-hint">
                          {selectedMethod.requestBody.description}
                        </div>
                      ) : null}
                      <TextArea
                        value={bodyText}
                        minRows={6}
                        className="code-area"
                        controlProps={{ spellCheck: false }}
                        onUpdate={setBodyText}
                      />
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="panel-hint">Select a method to see parameters.</div>
              )}
            </div>
          </section>
          {history.length ? (
            <section className="panel history-panel">
              <div className="panel-header compact">
                <div>
                  <div className="panel-title">History</div>
                  <div className="panel-hint">Recent requests</div>
                </div>
              </div>
              <div className="method-list history-list">
                {history.map((item) => (
                  <Button
                    key={item.id}
                    view="flat"
                    size="s"
                    width="max"
                    className="method-item"
                    onClick={() => applyHistory(item)}
                  >
                    <span className="method-line is-truncated">
                      <span
                        className="method-badge"
                        data-method={item.method.toLowerCase()}
                      >
                        {item.method}
                      </span>
                      <span className="method-path">{item.path}</span>
                    </span>
                    <span className="method-summary">
                      {item.ok ? 'ok' : 'error'} • {item.baseUrl}
                    </span>
                  </Button>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <section className="panel response-panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Response</div>
              <div className="panel-hint">Formatted JSON</div>
            </div>
            <CopyButton
              copied={copiedField === 'response'}
              onClick={handleCopy}
              disabled={!hasResponse}
              label="response"
            />
          </div>
          <div className="response-body">
            {error ? (
              <div className="response-alert">
                <Alert
                  theme="danger"
                  view="outlined"
                  corners="square"
                  title="Request error"
                  message={error}
                />
              </div>
            ) : null}
            <div className="json-output">
              <pre
                className="json-view"
                onClick={handleJsonClick}
                // eslint-disable-next-line react/no-danger
                dangerouslySetInnerHTML={{
                  __html: highlightedResponse,
                }}
              />
            </div>
            {inlineBoc && inlineAnchor ? (
              <BocInlinePopover
                boc={inlineBoc}
                anchorRect={inlineAnchor}
                onClose={() => {
                  setInlineBoc(null);
                  setInlineAnchor(null);
                  setInlineArtifact(null);
                }}
                onOpenInspector={() => openBocInspector(inlineBoc)}
                extraActions={
                  inlineArtifact
                    ? [
                        {
                          label: 'Open block/proof',
                          onClick: () => openBlockTool(inlineArtifact),
                        },
                      ]
                    : undefined
                }
              />
            ) : null}
            {activeTx ? (
              <div className="tx-detected">
                <div className="panel-header compact">
                  <div>
                    <div className="panel-title">Detected transactions</div>
                    <div className="panel-hint">Parsed from response payload</div>
                  </div>
                  <div className="tx-detected-actions">
                    <CopyButton
                      copied={copiedTxIndex === activeTxIndex}
                      onClick={() => handleCopyTx(activeTxIndex, activeTx)}
                      disabled={!activeTx.source}
                      label="transaction boc"
                    />
                    <InlineLinks
                      items={[
                        buildBocAction(
                          () => handleOpenTxInBoc(activeTx),
                          true,
                          'BOC inspector',
                        ),
                      ]}
                    />
                  </div>
                </div>
                {detectedTransactions.length > 1 ? (
                  <div className="tx-detected-list">
                    {detectedTransactions.map((tx, index) => (
                      <Button
                        key={tx.path}
                        view="flat"
                        size="s"
                        selected={index === activeTxIndex}
                        onClick={() => setActiveTxIndex(index)}
                        className="tx-detected-item"
                      >
                        <span className="tx-detected-title">Tx #{index + 1}</span>
                        <span className="tx-detected-path mono" title={tx.path}>
                          {tx.path}
                        </span>
                      </Button>
                    ))}
                  </div>
                ) : (
                  <div className="tx-detected-path mono" title={activeTx.path}>
                    {activeTx.path}
                  </div>
                )}
                <TransactionPreview txView={activeTx.txView} />
              </div>
            ) : null}
            {detectedBlockArtifacts.length ? (
              <div className="tx-detected">
                <div className="panel-header compact">
                  <div>
                    <div className="panel-title">Detected blocks & proofs</div>
                    <div className="panel-hint">Parsed from response payload</div>
                  </div>
                </div>
                <div className="tx-detected-list">
                  {detectedBlockArtifacts.map((item, index) => (
                    <div key={`${item.kind}-${index}`} className="output-item">
                      <div className="panel-header compact">
                        <div>
                          <div className="panel-title">{item.label}</div>
                          <div className="panel-hint">{item.path}</div>
                        </div>
                        <InlineLinks
                          items={[
                            buildBlockProofAction(
                              () => openBlockTool(item),
                              true,
                              'Block proofs',
                            ),
                            buildBocAction(
                              () => {
                                if (!item.boc) return;
                                openBocInspector(item.boc);
                              },
                              true,
                              'BOC inspector',
                              !item.boc,
                            ),
                          ]}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </section>
      </div>

      {schemaError ? (
        <Alert
          theme="danger"
          view="outlined"
          corners="square"
          title="Schema error"
          message={schemaError}
        />
      ) : null}

      <footer className="tool-footer">
        Schema source:{' '}
        <code>{schema?.source || config.defaultBaseUrls.mainnet}</code>
      </footer>
    </ToolLayout>
  );
}

export function TonApiTool() {
  return <ApiExplorerTool config={PROVIDERS.tonapi} />;
}

export function ToncenterTool() {
  return <ApiExplorerTool config={PROVIDERS.toncenter} />;
}
