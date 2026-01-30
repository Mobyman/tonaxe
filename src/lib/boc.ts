import {
  Address,
  BitString,
  Builder,
  Cell,
  Dictionary,
  DictionaryValue,
  Slice,
  loadAccount,
  loadAccountState,
  loadMasterchainStateExtra,
  loadMessage,
  loadMessageRelaxed,
  loadShardIdent,
  loadShardStateUnsplit,
  loadStateInit,
  loadTransaction,
} from '@ton/core';
import { Buffer } from 'buffer';

export type BocFormat = 'base64' | 'hex';
export type BocFormatPreference = BocFormat | 'auto';

export type DecodeId =
  | 'message'
  | 'messageRelaxed'
  | 'transaction'
  | 'account'
  | 'accountState'
  | 'stateInit'
  | 'shardState'
  | 'masterchainStateExtra'
  | 'configParams'
  | 'validatorInfo'
  | 'validatorSet'
  | 'blockInfo'
  | 'block';

export type Decoder = {
  id: DecodeId;
  label: string;
  load: (slice: Slice) => unknown;
};

export type DecodeCandidate = {
  id: DecodeId;
  label: string;
  ok: boolean;
  strict: boolean;
  remainingBits: number;
  remainingRefs: number;
  data?: unknown;
  error?: string;
};

export type AutoDecodeResult = {
  selected: DecodeCandidate | null;
  candidates: DecodeCandidate[];
};

export type CellTreeNode = {
  hashHex: string;
  hashBase64: string;
  bits: number;
  refs: number;
  level: number;
  cellDepth: number;
  exotic: boolean;
  repeated: boolean;
  truncated: boolean;
  children: CellTreeNode[];
};

const DECODERS: Decoder[] = [
  { id: 'message', label: 'Message', load: loadMessage },
  { id: 'messageRelaxed', label: 'Message (relaxed)', load: loadMessageRelaxed },
  { id: 'transaction', label: 'Transaction', load: loadTransaction },
  { id: 'account', label: 'Account', load: loadAccount },
  { id: 'accountState', label: 'Account state', load: loadAccountState },
  { id: 'stateInit', label: 'StateInit', load: loadStateInit },
  { id: 'shardState', label: 'ShardState (unsplit)', load: loadShardStateUnsplit },
  {
    id: 'masterchainStateExtra',
    label: 'Masterchain state extra',
    load: loadMasterchainStateExtra,
  },
  {
    id: 'configParams',
    label: 'Config params',
    load: loadConfigParams,
  },
  {
    id: 'validatorInfo',
    label: 'Validator info',
    load: loadValidatorInfo,
  },
  {
    id: 'validatorSet',
    label: 'Validator set',
    load: loadValidatorSet,
  },
  {
    id: 'blockInfo',
    label: 'Block info',
    load: loadBlockInfo,
  },
  {
    id: 'block',
    label: 'Block (header)',
    load: loadBlock,
  },
];

export function getDecoders() {
  return DECODERS.slice();
}

function normalizeBase64(input: string) {
  let value = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = value.length % 4;
  if (pad) {
    value += '='.repeat(4 - pad);
  }
  return value;
}

function stripHexPrefix(input: string) {
  return input.startsWith('0x') || input.startsWith('0X') ? input.slice(2) : input;
}

export function parseBoc(input: string, preference: BocFormatPreference) {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Paste a BOC to decode.');
  }

  const compact = stripHexPrefix(trimmed.replace(/\s+/g, ''));
  if (!compact) {
    throw new Error('BOC payload is empty.');
  }

  const isHex = /^[0-9a-fA-F]+$/.test(compact);
  const tryParse = (format: BocFormat) => {
    if (format === 'hex' && compact.length % 2 !== 0) {
      throw new Error('Hex BOC must have an even number of characters.');
    }

    const payload = format === 'hex' ? compact : normalizeBase64(compact);
    const buffer = Buffer.from(payload, format === 'hex' ? 'hex' : 'base64');

    if (!buffer.length) {
      throw new Error('BOC payload is empty.');
    }

    const cells = Cell.fromBoc(buffer);
    if (!cells.length) {
      throw new Error('No cells found in BOC.');
    }

    return { buffer, format, cells };
  };

  if (preference === 'hex') {
    return tryParse('hex');
  }

  if (preference === 'base64') {
    return tryParse('base64');
  }

  if (isHex) {
    try {
      return tryParse('hex');
    } catch {
      return tryParse('base64');
    }
  }

  try {
    return tryParse('base64');
  } catch {
    return tryParse('hex');
  }
}

export function buildCellTree(cell: Cell, maxDepth: number) {
  const visited = new Set<string>();

  const walk = (current: Cell, depth: number): CellTreeNode => {
    const hashHex = current.hash().toString('hex');
    const hashBase64 = current.hash().toString('base64');
    const repeated = visited.has(hashHex);
    const truncated = depth >= maxDepth;
    const node: CellTreeNode = {
      hashHex,
      hashBase64,
      bits: current.bits.length,
      refs: current.refs.length,
      level: current.level(),
      cellDepth: current.depth(),
      exotic: current.isExotic,
      repeated,
      truncated,
      children: [],
    };

    if (repeated || truncated) {
      return node;
    }

    visited.add(hashHex);
    node.children = current.refs.map((ref) => walk(ref, depth + 1));
    return node;
  };

  return walk(cell, 0);
}

export function formatCellTreeText(node: CellTreeNode) {
  const lines: string[] = [];

  const walk = (current: CellTreeNode, depth: number) => {
    const indent = '  '.repeat(depth);
    const shortHash = current.hashHex.slice(0, 12);
    const flags = [
      current.exotic ? 'exotic' : null,
      current.repeated ? 'reused' : null,
      current.truncated ? 'depth-limit' : null,
    ]
      .filter(Boolean)
      .join(', ');
    const flagText = flags ? ` (${flags})` : '';
    lines.push(
      `${indent}- ${shortHash} bits=${current.bits} refs=${current.refs} depth=${current.cellDepth} level=${current.level}${flagText}`,
    );
    if (!current.repeated && !current.truncated) {
      current.children.forEach((child) => walk(child, depth + 1));
    }
  };

  walk(node, 0);
  return lines.join('\n');
}

type ValidatorDescr =
  | {
      type: 'validator';
      publicKey: string;
      weight: string;
    }
  | {
      type: 'validator_addr';
      publicKey: string;
      weight: string;
      adnlAddress: string;
    };

type ValidatorSet = {
  kind: 'validators' | 'validators_ext';
  utimeSince: number;
  utimeUntil: number;
  total: number;
  main: number;
  totalWeight?: string;
  listSize: number;
  list: Array<{ index: number; descr: ValidatorDescr }>;
};

type ConfigParams = {
  configAddress: string;
  paramsCount: number;
  params: Array<{ id: number; cell: ReturnType<typeof describeCell> }>;
};

type GlobalVersion = {
  version: number;
  capabilities: string;
};

type ExtBlkRef = {
  endLt: string;
  seqNo: number;
  rootHash: string;
  fileHash: string;
};

type BlkPrevInfo =
  | {
      kind: 'prev_blk_info';
      prev: ExtBlkRef;
    }
  | {
      kind: 'prev_blks_info';
      prev1: ExtBlkRef;
      prev2: ExtBlkRef;
    };

type BlockInfo = {
  version: number;
  flags: number;
  notMaster: boolean;
  afterMerge: boolean;
  beforeSplit: boolean;
  afterSplit: boolean;
  wantSplit: boolean;
  wantMerge: boolean;
  keyBlock: boolean;
  vertSeqnoIncr: number;
  seqNo: number;
  vertSeqNo: number;
  shard: ReturnType<typeof loadShardIdent>;
  genUtime: number;
  startLt: string;
  endLt: string;
  genValidatorListHashShort: number;
  genCatchainSeqno: number;
  minRefMcSeqno: number;
  prevKeyBlockSeqno: number;
  genSoftware?: GlobalVersion;
  masterRef?: { master: ExtBlkRef };
  prevRef: BlkPrevInfo;
  prevVertRef?: BlkPrevInfo;
};

type BlockHeader = {
  globalId: number;
  info: BlockInfo;
  valueFlow: ReturnType<typeof describeCell>;
  stateUpdate: ReturnType<typeof describeCell>;
  extra: ReturnType<typeof describeCell>;
};

function describeAddress(address: Address) {
  return {
    raw: address.toRawString(),
    bounceable: address.toString({ bounceable: true, urlSafe: true }),
    unbounceable: address.toString({ bounceable: false, urlSafe: true }),
  };
}

function describeCell(cell: Cell) {
  return {
    hashHex: cell.hash().toString('hex'),
    hashBase64: cell.hash().toString('base64'),
    bits: cell.bits.length,
    refs: cell.refs.length,
    level: cell.level(),
    depth: cell.depth(),
    exotic: cell.isExotic,
  };
}

function loadSigPubKey(slice: Slice) {
  const tag = slice.loadUint(32);
  if (tag !== 0x8e81278a) {
    throw new Error('Invalid SigPubKey tag.');
  }
  return slice.loadBuffer(32).toString('hex');
}

function loadValidatorDescr(slice: Slice): ValidatorDescr {
  const tag = slice.loadUint(8);
  if (tag === 0x53) {
    return {
      type: 'validator',
      publicKey: loadSigPubKey(slice),
      weight: slice.loadUintBig(64).toString(),
    };
  }
  if (tag === 0x73) {
    return {
      type: 'validator_addr',
      publicKey: loadSigPubKey(slice),
      weight: slice.loadUintBig(64).toString(),
      adnlAddress: slice.loadBuffer(32).toString('hex'),
    };
  }
  throw new Error('Invalid ValidatorDescr tag.');
}

const validatorDescrValue: DictionaryValue<ValidatorDescr> = {
  serialize: (_src: ValidatorDescr, _builder: Builder) => {
    throw new Error('ValidatorDescr serialization not supported.');
  },
  parse: (slice: Slice) => {
    const value = loadValidatorDescr(slice);
    slice.endParse();
    return value;
  },
};

function loadValidatorSet(slice: Slice): ValidatorSet {
  const tag = slice.loadUint(8);
  if (tag !== 0x11 && tag !== 0x12) {
    throw new Error('Invalid ValidatorSet tag.');
  }
  const utimeSince = slice.loadUint(32);
  const utimeUntil = slice.loadUint(32);
  const total = slice.loadUint(16);
  const main = slice.loadUint(16);

  if (main < 1 || main > total) {
    throw new Error('Invalid ValidatorSet bounds.');
  }

  if (tag === 0x11) {
    const list = Dictionary.loadDirect(
      Dictionary.Keys.Uint(16),
      validatorDescrValue,
      slice,
    );
    const entries = Array.from(list, ([index, descr]) => ({ index, descr }));
    return {
      kind: 'validators',
      utimeSince,
      utimeUntil,
      total,
      main,
      listSize: list.size,
      list: entries,
    };
  }

  const totalWeight = slice.loadUintBig(64).toString();
  const list = Dictionary.load(Dictionary.Keys.Uint(16), validatorDescrValue, slice);
  const entries = Array.from(list, ([index, descr]) => ({ index, descr }));
  return {
    kind: 'validators_ext',
    utimeSince,
    utimeUntil,
    total,
    main,
    totalWeight,
    listSize: list.size,
    list: entries,
  };
}

function loadValidatorInfo(slice: Slice) {
  return {
    validatorListHashShort: slice.loadUint(32),
    catchainSeqno: slice.loadUint(32),
    nextCatchainConfigUpdated: slice.loadBit(),
  };
}

function loadGlobalVersion(slice: Slice): GlobalVersion {
  const tag = slice.loadUint(8);
  if (tag !== 0xc4) {
    throw new Error('Invalid GlobalVersion tag.');
  }
  return {
    version: slice.loadUint(32),
    capabilities: slice.loadUintBig(64).toString(),
  };
}

function loadExtBlkRef(slice: Slice): ExtBlkRef {
  return {
    endLt: slice.loadUintBig(64).toString(),
    seqNo: slice.loadUint(32),
    rootHash: slice.loadBuffer(32).toString('hex'),
    fileHash: slice.loadBuffer(32).toString('hex'),
  };
}

function loadBlkPrevInfo(slice: Slice, afterMerge: boolean): BlkPrevInfo {
  if (!afterMerge) {
    return {
      kind: 'prev_blk_info',
      prev: loadExtBlkRef(slice),
    };
  }

  const prev1Cell = slice.loadRef();
  const prev2Cell = slice.loadRef();
  return {
    kind: 'prev_blks_info',
    prev1: loadExtBlkRef(prev1Cell.beginParse()),
    prev2: loadExtBlkRef(prev2Cell.beginParse()),
  };
}

function loadBlockInfo(slice: Slice): BlockInfo {
  const tag = slice.loadUint(32);
  if (tag !== 0x9bc7a987) {
    throw new Error('Invalid BlockInfo tag.');
  }

  const version = slice.loadUint(32);
  const notMaster = slice.loadUint(1) === 1;
  const afterMerge = slice.loadUint(1) === 1;
  const beforeSplit = slice.loadUint(1) === 1;
  const afterSplit = slice.loadUint(1) === 1;
  const wantSplit = slice.loadBit();
  const wantMerge = slice.loadBit();
  const keyBlock = slice.loadBit();
  const vertSeqnoIncr = slice.loadUint(1);
  const flags = slice.loadUint(8);

  if (flags > 1) {
    throw new Error('Unsupported BlockInfo flags.');
  }

  const seqNo = slice.loadUint(32);
  const vertSeqNo = slice.loadUint(32);
  if (vertSeqNo < vertSeqnoIncr) {
    throw new Error('Invalid BlockInfo vert_seq_no.');
  }

  const shard = loadShardIdent(slice);
  const genUtime = slice.loadUint(32);
  const startLt = slice.loadUintBig(64).toString();
  const endLt = slice.loadUintBig(64).toString();
  const genValidatorListHashShort = slice.loadUint(32);
  const genCatchainSeqno = slice.loadUint(32);
  const minRefMcSeqno = slice.loadUint(32);
  const prevKeyBlockSeqno = slice.loadUint(32);
  const genSoftware = flags & 1 ? loadGlobalVersion(slice) : undefined;
  const masterRef = notMaster
    ? { master: loadExtBlkRef(slice.loadRef().beginParse()) }
    : undefined;
  const prevRef = loadBlkPrevInfo(slice.loadRef().beginParse(), afterMerge);
  const prevVertRef = vertSeqnoIncr
    ? loadBlkPrevInfo(slice.loadRef().beginParse(), false)
    : undefined;

  return {
    version,
    flags,
    notMaster,
    afterMerge,
    beforeSplit,
    afterSplit,
    wantSplit,
    wantMerge,
    keyBlock,
    vertSeqnoIncr,
    seqNo,
    vertSeqNo,
    shard,
    genUtime,
    startLt,
    endLt,
    genValidatorListHashShort,
    genCatchainSeqno,
    minRefMcSeqno,
    prevKeyBlockSeqno,
    genSoftware,
    masterRef,
    prevRef,
    prevVertRef,
  };
}

function loadBlock(slice: Slice): BlockHeader {
  const tag = slice.loadUint(32);
  if (tag !== 0x11ef55aa) {
    throw new Error('Invalid Block tag.');
  }

  const globalId = slice.loadInt(32);
  const info = loadBlockInfo(slice.loadRef().beginParse());
  const valueFlow = describeCell(slice.loadRef());
  const stateUpdate = describeCell(slice.loadRef());
  const extra = describeCell(slice.loadRef());

  return {
    globalId,
    info,
    valueFlow,
    stateUpdate,
    extra,
  };
}

function loadConfigParams(slice: Slice): ConfigParams {
  const configAddress = slice.loadBuffer(32).toString('hex');
  const dictCell = slice.loadRef();
  const dict = Dictionary.loadDirect(
    Dictionary.Keys.Uint(32),
    Dictionary.Values.Cell(),
    dictCell,
  );
  const params = Array.from(dict, ([id, cell]) => ({
    id,
    cell: describeCell(cell),
  }));

  return {
    configAddress,
    paramsCount: dict.size,
    params,
  };
}

export function serializeValue(value: unknown, maxDepth = 6) {
  const seen = new Set<unknown>();

  const walk = (input: unknown, depth: number): unknown => {
    if (depth > maxDepth) {
      return '[MaxDepth]';
    }

    if (typeof input === 'bigint') {
      return input.toString();
    }

    if (Buffer.isBuffer(input)) {
      return input.toString('base64');
    }

    if (input instanceof Address) {
      return describeAddress(input);
    }

    if (input instanceof Cell) {
      return describeCell(input);
    }

    if (input instanceof Dictionary) {
      const entries = Array.from(input, ([key, value]) => ({
        key: walk(key, depth + 1),
        value: walk(value, depth + 1),
      }));
      return { size: input.size, entries };
    }

    if (BitString.isBitString(input)) {
      return input.toString();
    }

    if (Array.isArray(input)) {
      return input.map((item) => walk(item, depth + 1));
    }

    if (input && typeof input === 'object') {
      if (seen.has(input)) {
        return '[Circular]';
      }
      seen.add(input);
      const output: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(input)) {
        output[key] = walk(value, depth + 1);
      }
      return output;
    }

    return input;
  };

  return walk(value, 0);
}

function tryDecode(cell: Cell, decoder: Decoder): DecodeCandidate {
  try {
    const slice = cell.beginParse(true);
    const data = decoder.load(slice);
    const remainingBits = slice.remainingBits;
    const remainingRefs = slice.remainingRefs;
    const strict = remainingBits === 0 && remainingRefs === 0;
    return {
      id: decoder.id,
      label: decoder.label,
      ok: true,
      strict,
      remainingBits,
      remainingRefs,
      data,
    };
  } catch (error) {
    return {
      id: decoder.id,
      label: decoder.label,
      ok: false,
      strict: false,
      remainingBits: 0,
      remainingRefs: 0,
      error: error instanceof Error ? error.message : 'Decode failed',
    };
  }
}

export function autoDecode(cell: Cell): AutoDecodeResult {
  const candidates = DECODERS.map((decoder) => tryDecode(cell, decoder));
  const strictMatches = candidates.filter((candidate) => candidate.ok && candidate.strict);

  if (strictMatches.length === 1) {
    return { selected: strictMatches[0], candidates };
  }

  return { selected: null, candidates };
}

export function decodeAs(cell: Cell, id: DecodeId) {
  const decoder = DECODERS.find((item) => item.id === id);
  if (!decoder) {
    throw new Error('Unknown decoder.');
  }
  return tryDecode(cell, decoder);
}
