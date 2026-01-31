import { Buffer } from 'buffer';

import { isLikelyBoc } from './tx';

export type BlockId = {
  workchain: number;
  shard: string;
  seqno: number;
  rootHash?: string;
  fileHash?: string;
};

export type ArtifactKind =
  | 'block'
  | 'state'
  | 'blockProof'
  | 'shardProof'
  | 'stateProof'
  | 'configProof'
  | 'headerProof'
  | 'dataProof'
  | 'destProof'
  | 'proof'
  | 'transaction'
  | 'transactions'
  | 'shardDescr'
  | 'blockId';

export type DetectedBlockArtifact = {
  kind: ArtifactKind;
  path: string;
  label: string;
  boc?: string;
  blockId?: BlockId;
};

type ScanOptions = {
  maxDepth?: number;
  maxResults?: number;
  maxArrayItems?: number;
};

const DEFAULT_SCAN_OPTIONS: Required<ScanOptions> = {
  maxDepth: 6,
  maxResults: 10,
  maxArrayItems: 50,
};

const LABELS: Record<ArtifactKind, string> = {
  block: 'Block data',
  state: 'Block state',
  blockProof: 'Block proof',
  shardProof: 'Shard proof',
  stateProof: 'State proof',
  configProof: 'Config proof',
  headerProof: 'Header proof',
  dataProof: 'Data proof',
  destProof: 'Dest proof',
  proof: 'Proof',
  transaction: 'Transaction',
  transactions: 'Transactions',
  shardDescr: 'Shard descr',
  blockId: 'Block id',
};

const KEY_KIND_MAP: Record<string, ArtifactKind> = {
  proof: 'proof',
  shardProof: 'shardProof',
  stateProof: 'stateProof',
  configProof: 'configProof',
  headerProof: 'headerProof',
  dataProof: 'dataProof',
  destProof: 'destProof',
  transaction: 'transaction',
  transactions: 'transactions',
  state: 'state',
  shardDescr: 'shardDescr',
};

const KIND_DATA_MAP: Record<string, ArtifactKind> = {
  'liteServer.blockData': 'block',
  'liteServer.blockState': 'state',
  'liteServer.blockHeader': 'headerProof',
  'liteServer.partialBlockProof': 'blockProof',
  'liteServer.blockTransactions': 'blockProof',
  'liteServer.shardBlockProof': 'shardProof',
  'liteServer.transactionInfo': 'transaction',
  'liteServer.accountState': 'state',
  'liteServer.allShardsInfo': 'shardDescr',
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const num = Number(value.trim());
    if (Number.isFinite(num) && Number.isInteger(num)) return num;
  }
  return null;
}

function normalizeHash(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const raw = value.trim();
    return raw ? raw : undefined;
  }
  if (Array.isArray(value) && value.every((item) => Number.isInteger(item))) {
    return Buffer.from(value as number[]).toString('base64');
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    (value as { type?: string }).type === 'Buffer' &&
    'data' in value &&
    Array.isArray((value as { data?: unknown }).data)
  ) {
    return Buffer.from((value as { data: number[] }).data).toString('base64');
  }
  const raw = String(value).trim();
  return raw ? raw : undefined;
}

function extractBlockId(value: unknown): BlockId | null {
  if (!isPlainObject(value)) return null;
  const workchain = parseInteger(value.workchain);
  const seqno = parseInteger(value.seqno);
  const shardRaw = value.shard;
  if (workchain === null || seqno === null || shardRaw === undefined) return null;
  const shard = String(shardRaw).trim();
  if (!shard) return null;
  const rootHash = normalizeHash(value.rootHash ?? value.root_hash);
  const fileHash = normalizeHash(value.fileHash ?? value.file_hash);
  return {
    workchain,
    shard,
    seqno,
    ...(rootHash ? { rootHash } : {}),
    ...(fileHash ? { fileHash } : {}),
  };
}

type WalkContext = {
  defaultBlockId?: BlockId;
  masterchainId?: BlockId;
};

function pickBlockIdForKey(
  key: string,
  context: WalkContext,
  fromBlockId?: BlockId | null,
  toBlockId?: BlockId | null,
) {
  if (key === 'proof') {
    return fromBlockId ?? context.masterchainId ?? context.defaultBlockId ?? null;
  }
  if (key === 'destProof') {
    return toBlockId ?? context.defaultBlockId ?? null;
  }
  if (key === 'stateProof') {
    return null;
  }
  return context.defaultBlockId ?? null;
}

function artifactKey(item: DetectedBlockArtifact) {
  if (item.boc) return `${item.kind}:${item.boc}`;
  if (item.blockId) return `${item.kind}:${JSON.stringify(item.blockId)}`;
  return `${item.kind}:${item.path}`;
}

export function findBlockArtifactsInValue(
  value: unknown,
  options: ScanOptions = {},
): DetectedBlockArtifact[] {
  const config = { ...DEFAULT_SCAN_OPTIONS, ...options };
  const results: DetectedBlockArtifact[] = [];
  const seen = new Set<string>();

  const push = (item: DetectedBlockArtifact) => {
    const key = artifactKey(item);
    if (seen.has(key)) return;
    seen.add(key);
    results.push(item);
  };

  const walk = (
    node: unknown,
    path: string,
    depth: number,
    context: WalkContext,
  ) => {
    if (results.length >= config.maxResults) return;
    if (depth > config.maxDepth) return;

    if (Array.isArray(node)) {
      const limit = Math.min(node.length, config.maxArrayItems);
      for (let i = 0; i < limit; i += 1) {
        walk(node[i], `${path}[${i}]`, depth + 1, context);
        if (results.length >= config.maxResults) return;
      }
      return;
    }

    if (!isPlainObject(node)) return;

    const nodeBlockId = extractBlockId(node);
    const idBlockId = extractBlockId(node.id);
    const masterchainId = extractBlockId(node.masterchainId);
    const localContext: WalkContext = {
      defaultBlockId: idBlockId ?? nodeBlockId ?? context.defaultBlockId,
      masterchainId: masterchainId ?? context.masterchainId,
    };
    if (nodeBlockId) {
      push({
        kind: 'blockId',
        path,
        label: LABELS.blockId,
        blockId: nodeBlockId,
      });
    }
    if (idBlockId) {
      push({
        kind: 'blockId',
        path: `${path}.id`,
        label: LABELS.blockId,
        blockId: idBlockId,
      });
    }
    if (masterchainId) {
      push({
        kind: 'blockId',
        path: `${path}.masterchainId`,
        label: LABELS.blockId,
        blockId: masterchainId,
      });
    }

    const kindValue = typeof node.kind === 'string' ? node.kind : '';
    const fromBlockId = extractBlockId(node.from);
    const toBlockId = extractBlockId(node.to);
    const mappedKind = KIND_DATA_MAP[kindValue];
    if (mappedKind && typeof node.data === 'string' && isLikelyBoc(node.data)) {
      push({
        kind: mappedKind,
        path: `${path}.data`,
        label: LABELS[mappedKind],
        boc: node.data,
        blockId: localContext.defaultBlockId,
      });
    }

    for (const [key, value] of Object.entries(node)) {
      const nextPath = /^[a-zA-Z0-9_]+$/.test(key) ? `${path}.${key}` : `${path}["${key}"]`;
      if (typeof value === 'string') {
        const mappedKeyKind = KEY_KIND_MAP[key];
        if (mappedKeyKind && isLikelyBoc(value)) {
          const blockIdForKey = pickBlockIdForKey(key, localContext, fromBlockId, toBlockId);
          push({
            kind: mappedKeyKind,
            path: nextPath,
            label: LABELS[mappedKeyKind],
            boc: value,
            blockId: blockIdForKey ?? undefined,
          });
          continue;
        }
        if (key === 'data' && kindValue === 'liteServer.blockData' && isLikelyBoc(value)) {
          push({
            kind: 'block',
            path: nextPath,
            label: LABELS.block,
            boc: value,
            blockId: localContext.defaultBlockId,
          });
          continue;
        }
        if (key === 'data' && kindValue === 'liteServer.blockState' && isLikelyBoc(value)) {
          push({
            kind: 'state',
            path: nextPath,
            label: LABELS.state,
            boc: value,
            blockId: localContext.defaultBlockId,
          });
          continue;
        }
        if (key === 'headerProof' && kindValue === 'liteServer.blockHeader' && isLikelyBoc(value)) {
          push({
            kind: 'headerProof',
            path: nextPath,
            label: LABELS.headerProof,
            boc: value,
            blockId: localContext.defaultBlockId,
          });
          continue;
        }
      }

      walk(value, nextPath, depth + 1, localContext);
      if (results.length >= config.maxResults) return;
    }
  };

  walk(value, '$', 0, {});
  return results;
}

export function findBlockArtifactsInText(
  raw: string,
  options: ScanOptions = {},
): DetectedBlockArtifact[] {
  if (!raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return findBlockArtifactsInValue(parsed, options);
  } catch {
    return [];
  }
}
