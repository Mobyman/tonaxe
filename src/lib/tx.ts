import { Address, type Message, type Transaction } from '@ton/core';
import { Buffer } from 'buffer';

import { autoDecode, parseBoc, type DecodeCandidate } from './boc';
import { getOpcodeName } from './opcodes';

export type TxMessageView = {
  direction: 'in' | 'out';
  index?: number;
  type: string;
  from?: string;
  to?: string;
  value?: string;
  createdAt?: number;
  createdLt?: string;
  opcodeHex?: string;
  opcodeName?: string;
  bodyHash: string;
  bodyBits: number;
  bodyRefs: number;
};

export type TxView = {
  hashHex: string;
  lt: string;
  now: number;
  totalFees: string;
  descriptionType: string;
  accountAddress?: string;
  inMessage?: TxMessageView;
  outMessages: TxMessageView[];
};

export type DetectedTransaction = {
  path: string;
  source: string;
  txView: TxView;
};

type ScanOptions = {
  maxDepth?: number;
  maxResults?: number;
  maxStringLength?: number;
  maxArrayItems?: number;
};

const DEFAULT_SCAN_OPTIONS: Required<ScanOptions> = {
  maxDepth: 6,
  maxResults: 6,
  maxStringLength: 200000,
  maxArrayItems: 50,
};

function formatAddress(value: unknown) {
  if (!value) return undefined;
  if (Address.isAddress(value)) {
    return value.toString({ bounceable: true, urlSafe: true });
  }
  if (typeof (value as { toString?: () => string }).toString === 'function') {
    return (value as { toString: () => string }).toString();
  }
  return undefined;
}

function extractOpcodeHex(message: Message) {
  try {
    const slice = message.body.beginParse();
    if (slice.remainingBits < 32) return undefined;
    const op = slice.loadUint(32);
    return `0x${op.toString(16).padStart(8, '0')}`;
  } catch {
    return undefined;
  }
}

export function buildMessageView(
  message: Message,
  direction: 'in' | 'out',
  index?: number,
): TxMessageView {
  const { info } = message;
  const opcodeHex = extractOpcodeHex(message);
  const opcodeName = opcodeHex ? getOpcodeName(opcodeHex) : undefined;
  const bodyHash = message.body.hash().toString('hex');
  const bodyBits = message.body.bits.length;
  const bodyRefs = message.body.refs.length;

  if (info.type === 'internal') {
    return {
      direction,
      index,
      type: info.type,
      from: formatAddress(info.src),
      to: formatAddress(info.dest),
      value: info.value.coins.toString(),
      createdAt: info.createdAt,
      createdLt: info.createdLt.toString(),
      opcodeHex,
      opcodeName,
      bodyHash,
      bodyBits,
      bodyRefs,
    };
  }

  if (info.type === 'external-in') {
    return {
      direction,
      index,
      type: info.type,
      from: formatAddress(info.src ?? null),
      to: formatAddress(info.dest),
      opcodeHex,
      opcodeName,
      bodyHash,
      bodyBits,
      bodyRefs,
    };
  }

  return {
    direction,
    index,
    type: info.type,
    from: formatAddress(info.src),
    to: formatAddress(info.dest ?? null),
    createdAt: info.createdAt,
    createdLt: info.createdLt.toString(),
    opcodeHex,
    opcodeName,
    bodyHash,
    bodyBits,
    bodyRefs,
  };
}

export function buildTransactionView(tx: Transaction): TxView {
  const outMessages = Array.from(tx.outMessages, ([index, message]) =>
    buildMessageView(message, 'out', index),
  ).sort((a, b) => {
    const aIndex = a.index ?? 0;
    const bIndex = b.index ?? 0;
    return aIndex - bIndex;
  });
  const inMessage = tx.inMessage ? buildMessageView(tx.inMessage, 'in') : undefined;
  let accountAddress: string | undefined;
  if (tx.inMessage) {
    const info = tx.inMessage.info as { dest?: unknown };
    if (info?.dest) {
      accountAddress = formatAddress(info.dest);
    }
  }
  if (!accountAddress) {
    for (const [, message] of tx.outMessages) {
      const info = message.info as { src?: unknown };
      if (info?.src) {
        accountAddress = formatAddress(info.src);
        if (accountAddress) break;
      }
    }
  }

  return {
    hashHex: tx.hash().toString('hex'),
    lt: tx.lt.toString(),
    now: tx.now,
    totalFees: tx.totalFees.coins.toString(),
    descriptionType: tx.description.type,
    accountAddress,
    inMessage,
    outMessages,
  };
}

export function getTransactionViewFromCandidates(
  candidates: DecodeCandidate[],
): TxView | null {
  const candidate = candidates.find(
    (item) => item.ok && item.id === 'transaction' && item.data,
  );
  if (!candidate || !candidate.data) return null;
  return buildTransactionView(candidate.data as Transaction);
}

const BOC_MAGIC = new Set([0xb5ee9c72, 0x68ff65f3, 0xacc3a728]);

function normalizeBase64(input: string) {
  let value = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = value.length % 4;
  if (pad) {
    value += '='.repeat(4 - pad);
  }
  return value;
}

function hasBocMagicFromHex(value: string) {
  if (value.length < 8) return false;
  const magic = Number.parseInt(value.slice(0, 8), 16);
  return BOC_MAGIC.has(magic);
}

function hasBocMagicFromBase64(value: string) {
  try {
    const normalized = normalizeBase64(value);
    const buffer = Buffer.from(normalized, 'base64');
    if (buffer.length < 4) return false;
    return BOC_MAGIC.has(buffer.readUInt32BE(0));
  } catch {
    return false;
  }
}

export function isLikelyBoc(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const compact = trimmed.startsWith('0x') || trimmed.startsWith('0X') ? trimmed.slice(2) : trimmed;
  if (/^[0-9a-fA-F]+$/.test(compact)) {
    if (compact.length % 2 !== 0) return false;
    return hasBocMagicFromHex(compact);
  }
  if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) {
    return hasBocMagicFromBase64(compact);
  }
  return false;
}

function tryTransactionFromBoc(value: string) {
  const trimmed = value.trim();
  if (!isLikelyBoc(trimmed)) return null;
  try {
    const { cells } = parseBoc(trimmed, 'auto');
    for (const cell of cells) {
      const auto = autoDecode(cell);
      const txView = getTransactionViewFromCandidates(auto.candidates);
      if (txView) return txView;
    }
  } catch {
    return null;
  }
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function findTransactionsInValue(
  value: unknown,
  options: ScanOptions = {},
): DetectedTransaction[] {
  const config = { ...DEFAULT_SCAN_OPTIONS, ...options };
  const results: DetectedTransaction[] = [];

  const walk = (node: unknown, path: string, depth: number) => {
    if (results.length >= config.maxResults) return;
    if (depth > config.maxDepth) return;

    if (typeof node === 'string') {
      if (node.length > config.maxStringLength) return;
      const txView = tryTransactionFromBoc(node);
      if (txView) {
        results.push({ path, source: node, txView });
      }
      return;
    }

    if (Array.isArray(node)) {
      const limit = Math.min(node.length, config.maxArrayItems);
      for (let i = 0; i < limit; i += 1) {
        walk(node[i], `${path}[${i}]`, depth + 1);
        if (results.length >= config.maxResults) return;
      }
      return;
    }

    if (isPlainObject(node)) {
      for (const [key, valueInner] of Object.entries(node)) {
        const safeKey = /^[a-zA-Z0-9_]+$/.test(key) ? `.${key}` : `["${key}"]`;
        walk(valueInner, `${path}${safeKey}`, depth + 1);
        if (results.length >= config.maxResults) return;
      }
    }
  };

  walk(value, '$', 0);
  return results;
}

export function findTransactionsInText(
  raw: string,
  options: ScanOptions = {},
): DetectedTransaction[] {
  if (!raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return findTransactionsInValue(parsed, options);
  } catch {
    return [];
  }
}
