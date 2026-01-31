import { Buffer } from 'buffer';

export type HumanRow = {
  path: string;
  value: string;
  hint?: string;
};

type HumanizeOptions = {
  maxDepth?: number;
  maxRows?: number;
  maxArrayItems?: number;
};

const DEFAULT_OPTIONS: Required<HumanizeOptions> = {
  maxDepth: 4,
  maxRows: 160,
  maxArrayItems: 12,
};

const TIME_KEYS = [/time/i, /utime/i, /^now$/i, /timestamp/i, /created/i, /updated/i];
const TON_KEYS = [/value/i, /amount/i, /coins?/i, /fee/i, /balance/i, /ton$/i];

function isNumericString(value: string) {
  return /^-?\d+$/.test(value.trim());
}

function parseBigInt(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (!Number.isInteger(value)) return null;
    return BigInt(value);
  }
  if (typeof value === 'string' && isNumericString(value)) {
    try {
      return BigInt(value.trim());
    } catch {
      return null;
    }
  }
  return null;
}

function formatTon(nano: bigint) {
  const negative = nano < 0n;
  const abs = negative ? -nano : nano;
  const whole = abs / 1_000_000_000n;
  const fraction = abs % 1_000_000_000n;
  const fractionText = fraction.toString().padStart(9, '0').replace(/0+$/, '');
  const base = fractionText ? `${whole.toString()}.${fractionText}` : whole.toString();
  return negative ? `-${base}` : base;
}

function formatDateHint(raw: bigint | number) {
  const numeric = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(numeric)) return null;
  const ms = numeric > 1_000_000_000_000 ? numeric : numeric * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function describeHex(value: string) {
  const trimmed = value.trim();
  if (!/^[0-9a-fA-F]+$/.test(trimmed)) return null;
  if (trimmed.length % 2 !== 0) return null;
  return `hex · ${trimmed.length / 2} bytes`;
}

function describeBase64(value: string) {
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9+/=_-]+$/.test(trimmed)) return null;
  try {
    const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    const buffer = Buffer.from(normalized, 'base64');
    if (!buffer.length) return null;
    return `base64 · ${buffer.length} bytes`;
  } catch {
    return null;
  }
}

function getKeyFromPath(path: string) {
  if (!path) return '';
  const match = path.match(/([a-zA-Z0-9_]+)(?:\[\d+\])?$/);
  return match ? match[1] : path;
}

function shouldFormatTime(key: string) {
  return TIME_KEYS.some((pattern) => pattern.test(key));
}

function shouldFormatTon(key: string) {
  return TON_KEYS.some((pattern) => pattern.test(key));
}

function getHintForValue(path: string, value: unknown) {
  const key = getKeyFromPath(path);
  if (!key) return undefined;

  const numeric = parseBigInt(value);
  if (numeric !== null) {
    if (shouldFormatTime(key)) {
      const timeHint = formatDateHint(numeric);
      if (timeHint) return timeHint;
    }
    if (shouldFormatTon(key)) {
      return `${formatTon(numeric)} TON`;
    }
  }

  if (typeof value === 'string') {
    const hexHint = describeHex(value);
    if (hexHint) return hexHint;
    const base64Hint = describeBase64(value);
    if (base64Hint) return base64Hint;
  }

  return undefined;
}

function formatValue(value: unknown) {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return value.toString();
  }
  if (Array.isArray(value)) return `Array(${value.length})`;
  if (typeof value === 'object') return 'Object';
  return String(value);
}

function isShardIdent(value: Record<string, unknown>) {
  return (
    typeof value.shardPrefixBits === 'number' &&
    typeof value.workchainId === 'number' &&
    (typeof value.shardPrefix === 'string' || typeof value.shardPrefix === 'number')
  );
}

function formatShardIdent(value: Record<string, unknown>) {
  const workchain = value.workchainId;
  const bits = value.shardPrefixBits;
  const prefix = value.shardPrefix;
  return `${workchain}:${String(prefix)} (bits=${String(bits)})`;
}

export function buildHumanRows(input: unknown, options: HumanizeOptions = {}) {
  const config = { ...DEFAULT_OPTIONS, ...options };
  const rows: HumanRow[] = [];
  const seen = new Set<unknown>();

  const pushRow = (path: string, value: unknown) => {
    if (rows.length >= config.maxRows) return;
    rows.push({
      path: path || 'value',
      value: formatValue(value),
      hint: getHintForValue(path, value),
    });
  };

  const walk = (value: unknown, path: string, depth: number) => {
    if (rows.length >= config.maxRows) return;
    if (depth > config.maxDepth) {
      pushRow(path, '[MaxDepth]');
      return;
    }

    if (value === null || value === undefined) {
      pushRow(path, value);
      return;
    }

    if (typeof value !== 'object') {
      pushRow(path, value);
      return;
    }

    if (seen.has(value)) {
      pushRow(path, '[Circular]');
      return;
    }
    seen.add(value);

    if (Array.isArray(value)) {
      pushRow(path, value);
      const limit = Math.min(value.length, config.maxArrayItems);
      for (let index = 0; index < limit; index += 1) {
        const nextPath = `${path}[${index}]`;
        walk(value[index], nextPath, depth + 1);
        if (rows.length >= config.maxRows) return;
      }
      if (value.length > limit && rows.length < config.maxRows) {
        rows.push({
          path: `${path}[${limit}…]`,
          value: `… +${value.length - limit} items`,
        });
      }
      return;
    }

    const record = value as Record<string, unknown>;
    if (isShardIdent(record) && path) {
      rows.push({
        path,
        value: formatShardIdent(record),
        hint: 'Shard ident',
      });
    }

    const entries = Object.entries(record);
    if (!entries.length) {
      pushRow(path, 'Object(0)');
      return;
    }
    for (const [key, child] of entries) {
      const safeKey = /^[a-zA-Z0-9_]+$/.test(key) ? key : `"${key}"`;
      const nextPath = path ? `${path}.${safeKey}` : safeKey;
      walk(child, nextPath, depth + 1);
      if (rows.length >= config.maxRows) return;
    }
  };

  walk(input, '', 0);
  if (rows.length >= config.maxRows) {
    rows.push({
      path: '…',
      value: `Truncated to ${config.maxRows} rows`,
    });
  }
  return rows;
}
