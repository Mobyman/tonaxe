import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  Alert,
  Button,
  Icon,
  SegmentedRadioGroup,
  Select,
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
import { buildBlockProofAction, buildBocAction } from '../components/inlineActions';
import { highlightJson } from '../lib/jsonHighlight';
import { sampleAddress, sampleLiteClientText } from '../lib/samples';
import { findTransactionsInText, type DetectedTransaction } from '../lib/tx';
import { buildToolUrl } from '../lib/toolLinks';
import { getPackedState, readToolParams, setToolStateUrl } from '../lib/urlState';

type Network = 'mainnet' | 'testnet' | 'custom';

type CopyField = 'response' | 'config';

type LiteUrlState = {
  network?: Network;
  methodId?: string;
  methodFilter?: string;
  fieldValues?: Record<string, string>;
  blockMode?: string;
  blockValues?: Record<string, string>;
  queryArgsValues?: Record<string, string>;
  configText?: string;
};

type FieldType = 'text' | 'number' | 'boolean' | 'textarea';

type Field = {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  hint?: string;
  placeholder?: string;
};

type LiteMethod = {
  id: string;
  title: string;
  summary: string;
  params: Field[];
  usesBlock?: boolean;
  usesQueryArgs?: boolean;
  aliases?: string[];
};

const LITE_METHODS: LiteMethod[] = [
  {
    id: 'getMasterchainInfo',
    title: 'getMasterchainInfo',
    summary: 'Fetch current masterchain info.',
    params: [],
    usesQueryArgs: true,
  },
  {
    id: 'getMasterchainInfoExt',
    title: 'getMasterchainInfoExt',
    summary: 'Fetch extended masterchain info.',
    params: [],
    usesQueryArgs: true,
  },
  {
    id: 'getCurrentTime',
    title: 'getCurrentTime',
    summary: 'Get lite server time.',
    aliases: ['getTime'],
    params: [],
    usesQueryArgs: true,
  },
  {
    id: 'getVersion',
    title: 'getVersion',
    summary: 'Get lite server version.',
    params: [],
    usesQueryArgs: true,
  },
  {
    id: 'getConfig',
    title: 'getConfig',
    summary: 'Fetch masterchain config for a block.',
    params: [],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'getConfigAll',
    title: 'getConfigAll',
    summary: 'Fetch all config params for a block.',
    params: [
      {
        name: 'mode',
        label: 'Mode',
        type: 'number',
        hint: 'Optional TL mode flags.',
      },
    ],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'getConfigParams',
    title: 'getConfigParams',
    summary: 'Fetch specific config params.',
    params: [
      {
        name: 'paramList',
        label: 'Param list',
        type: 'textarea',
        required: true,
        hint: 'One param id per line or comma-separated.',
      },
      {
        name: 'mode',
        label: 'Mode',
        type: 'number',
        hint: 'Optional TL mode flags.',
      },
    ],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'lookupBlock',
    title: 'lookupBlock',
    summary: 'Lookup block using TL mode.',
    params: [
      {
        name: 'mode',
        label: 'Mode',
        type: 'number',
        hint: '1=id, 2=lt, 4=utime. If omitted, inferred.',
      },
      {
        name: 'workchain',
        label: 'Workchain',
        type: 'number',
        required: true,
      },
      {
        name: 'shard',
        label: 'Shard',
        type: 'text',
        required: true,
        hint: 'Shard as 64-bit hex string.',
      },
      {
        name: 'seqno',
        label: 'Seqno',
        type: 'number',
      },
      {
        name: 'lt',
        label: 'Logical time (lt)',
        type: 'text',
      },
      {
        name: 'utime',
        label: 'Utime',
        type: 'number',
      },
    ],
    usesQueryArgs: true,
  },
  {
    id: 'lookupBlockByID',
    title: 'lookupBlockByID',
    summary: 'Lookup block by seqno/shard/workchain.',
    params: [
      {
        name: 'workchain',
        label: 'Workchain',
        type: 'number',
        required: true,
      },
      {
        name: 'shard',
        label: 'Shard',
        type: 'text',
        required: true,
        hint: 'Shard as 64-bit hex string.',
      },
      {
        name: 'seqno',
        label: 'Seqno',
        type: 'number',
        required: true,
      },
    ],
  },
  {
    id: 'lookupBlockByUtime',
    title: 'lookupBlockByUtime',
    summary: 'Lookup block by utime.',
    params: [
      {
        name: 'workchain',
        label: 'Workchain',
        type: 'number',
        required: true,
      },
      {
        name: 'shard',
        label: 'Shard',
        type: 'text',
        required: true,
      },
      {
        name: 'utime',
        label: 'Utime',
        type: 'number',
        required: true,
      },
    ],
  },
  {
    id: 'lookupBlockByLt',
    title: 'lookupBlockByLt',
    summary: 'Lookup block by logical time.',
    params: [
      {
        name: 'workchain',
        label: 'Workchain',
        type: 'number',
        required: true,
      },
      {
        name: 'shard',
        label: 'Shard',
        type: 'text',
        required: true,
      },
      {
        name: 'lt',
        label: 'Logical time (lt)',
        type: 'text',
        required: true,
      },
    ],
  },
  {
    id: 'getBlock',
    title: 'getBlock',
    summary: 'Fetch raw block data.',
    params: [],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'getState',
    title: 'getState',
    summary: 'Fetch raw block state.',
    params: [],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'getBlockHeader',
    title: 'getBlockHeader',
    summary: 'Get block header for a block.',
    params: [],
    usesBlock: true,
  },
  {
    id: 'getBlockProof',
    title: 'getBlockProof',
    summary: 'Get partial block proof.',
    params: [
      {
        name: 'targetBlock',
        label: 'Target block',
        type: 'textarea',
        hint: 'Optional block selector JSON.',
      },
      {
        name: 'mode',
        label: 'Mode',
        type: 'number',
        hint: 'Optional TL mode flags.',
      },
    ],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'getAllShardsInfo',
    title: 'getAllShardsInfo',
    summary: 'Get all shards info for a block.',
    params: [],
    usesBlock: true,
  },
  {
    id: 'getShardInfo',
    title: 'getShardInfo',
    summary: 'Fetch shard info for a block.',
    params: [
      {
        name: 'workchain',
        label: 'Workchain',
        type: 'number',
        required: true,
      },
      {
        name: 'shard',
        label: 'Shard',
        type: 'text',
        required: true,
        hint: 'Shard as 64-bit hex string.',
      },
      {
        name: 'exact',
        label: 'Exact',
        type: 'boolean',
        hint: 'true/false',
      },
    ],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'getShardBlockProof',
    title: 'getShardBlockProof',
    summary: 'Get shard block proof for a block.',
    params: [],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'listBlockTransactions',
    title: 'listBlockTransactions',
    summary: 'List block transactions.',
    params: [
      {
        name: 'mode',
        label: 'Mode',
        type: 'number',
        required: true,
      },
      {
        name: 'count',
        label: 'Count',
        type: 'number',
        required: true,
      },
      {
        name: 'afterAccount',
        label: 'After account',
        type: 'text',
        hint: 'Account hash (base64 or hex).',
      },
      {
        name: 'afterLt',
        label: 'After lt',
        type: 'text',
      },
      {
        name: 'wantProof',
        label: 'Want proof',
        type: 'boolean',
      },
    ],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'getFullBlock',
    title: 'getFullBlock',
    summary: 'Fetch full block data by masterchain seqno.',
    params: [
      {
        name: 'seqno',
        label: 'Seqno',
        type: 'number',
        required: true,
      },
    ],
  },
  {
    id: 'getAccountState',
    title: 'getAccountState',
    summary: 'Account state for a block.',
    params: [
      {
        name: 'address',
        label: 'Address',
        type: 'text',
        required: true,
        hint: 'Friendly or raw address.',
      },
    ],
    usesBlock: true,
  },
  {
    id: 'getAccountStateRaw',
    title: 'getAccountStateRaw',
    summary: 'Raw account state with proofs.',
    params: [
      {
        name: 'address',
        label: 'Address',
        type: 'text',
        required: true,
        hint: 'Friendly or raw address.',
      },
    ],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'getAccountStatePrunned',
    title: 'getAccountStatePrunned',
    summary: 'Pruned account state with proofs.',
    params: [
      {
        name: 'address',
        label: 'Address',
        type: 'text',
        required: true,
        hint: 'Friendly or raw address.',
      },
    ],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'getAccountTransaction',
    title: 'getAccountTransaction',
    summary: 'Get a single account transaction.',
    aliases: ['getOneTransaction'],
    params: [
      {
        name: 'address',
        label: 'Address',
        type: 'text',
        required: true,
      },
      {
        name: 'lt',
        label: 'Logical time (lt)',
        type: 'text',
        required: true,
      },
    ],
    usesBlock: true,
  },
  {
    id: 'getAccountTransactions',
    title: 'getAccountTransactions',
    summary: 'Get account transactions batch.',
    aliases: ['getTransactions'],
    params: [
      {
        name: 'address',
        label: 'Address',
        type: 'text',
        required: true,
      },
      {
        name: 'lt',
        label: 'Logical time (lt)',
        type: 'text',
        required: true,
      },
      {
        name: 'hash',
        label: 'Transaction hash',
        type: 'text',
        required: true,
        hint: 'Base64 or hex.',
      },
      {
        name: 'count',
        label: 'Count',
        type: 'number',
        required: true,
      },
    ],
    usesQueryArgs: true,
  },
  {
    id: 'runMethod',
    title: 'runMethod',
    summary: 'Run get-method on account.',
    params: [
      {
        name: 'address',
        label: 'Address',
        type: 'text',
        required: true,
      },
      {
        name: 'method',
        label: 'Method name',
        type: 'text',
        required: true,
      },
      {
        name: 'params',
        label: 'Serialized params',
        type: 'textarea',
        required: true,
        hint: 'BOC in base64 or hex.',
      },
    ],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'runSmcMethod',
    title: 'runSmcMethod',
    summary: 'Run get-method by method id.',
    params: [
      {
        name: 'address',
        label: 'Address',
        type: 'text',
        required: true,
      },
      {
        name: 'methodId',
        label: 'Method id',
        type: 'text',
        required: true,
        hint: 'Decimal method id.',
      },
      {
        name: 'params',
        label: 'Serialized params',
        type: 'textarea',
        required: true,
        hint: 'BOC in base64 or hex.',
      },
      {
        name: 'mode',
        label: 'Mode',
        type: 'number',
        hint: 'Optional TL mode flags.',
      },
    ],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'sendMessage',
    title: 'sendMessage',
    summary: 'Send serialized message to network.',
    params: [
      {
        name: 'message',
        label: 'Message BOC',
        type: 'textarea',
        required: true,
        hint: 'Base64 or hex.',
      },
    ],
  },
  {
    id: 'getValidatorStats',
    title: 'getValidatorStats',
    summary: 'Fetch validator stats for a block.',
    params: [
      {
        name: 'limit',
        label: 'Limit',
        type: 'number',
        required: true,
      },
      {
        name: 'startAfter',
        label: 'Start after',
        type: 'text',
        hint: 'Validator key hash (base64 or hex).',
      },
      {
        name: 'modifiedAfter',
        label: 'Modified after',
        type: 'number',
        hint: 'Unix time.',
      },
      {
        name: 'mode',
        label: 'Mode',
        type: 'number',
        hint: 'Optional TL mode flags.',
      },
    ],
    usesBlock: true,
    usesQueryArgs: true,
  },
  {
    id: 'getLibraries',
    title: 'getLibraries',
    summary: 'Fetch library cells by hashes.',
    params: [
      {
        name: 'hashes',
        label: 'Library hashes',
        type: 'textarea',
        required: true,
        hint: 'One hash per line (base64 or hex).',
      },
    ],
    usesQueryArgs: true,
  },
  {
    id: 'queryPrefix',
    title: 'queryPrefix',
    summary: 'Fetch lite server query prefix.',
    params: [],
    usesQueryArgs: true,
  },
  {
    id: 'query',
    title: 'query',
    summary: 'Send raw lite query.',
    params: [
      {
        name: 'data',
        label: 'Query data',
        type: 'textarea',
        required: true,
        hint: 'Base64 or hex.',
      },
    ],
    usesQueryArgs: true,
  },
  {
    id: 'waitMasterchainSeqno',
    title: 'waitMasterchainSeqno',
    summary: 'Wait for masterchain seqno.',
    params: [
      {
        name: 'seqno',
        label: 'Seqno',
        type: 'number',
        required: true,
      },
      {
        name: 'timeoutMs',
        label: 'Timeout (ms)',
        type: 'number',
        required: true,
      },
    ],
    usesQueryArgs: true,
  },
];

const METHOD_DEFAULTS: Record<string, Record<string, string>> = {
  getConfigParams: { paramList: '0\n1\n2' },
  lookupBlock: { workchain: '-1', shard: '8000000000000000', seqno: '1' },
  getAccountState: { address: sampleAddress.bounceable },
  getAccountStateRaw: { address: sampleAddress.bounceable },
  getAccountStatePrunned: { address: sampleAddress.bounceable },
  getAccountTransaction: { address: sampleAddress.bounceable },
  getAccountTransactions: { address: sampleAddress.bounceable, count: '10' },
  runMethod: { address: sampleAddress.bounceable },
  runSmcMethod: { address: sampleAddress.bounceable },
  listBlockTransactions: { count: '20', mode: '3', wantProof: 'false' },
  getValidatorStats: { limit: '10' },
  waitMasterchainSeqno: { seqno: '1', timeoutMs: '10000' },
};

const resolveMethodId = (value?: string) => {
  if (!value) return undefined;
  const direct = LITE_METHODS.find((method) => method.id === value);
  if (direct) return direct.id;
  const needle = value.toLowerCase();
  const aliasMatch = LITE_METHODS.find((method) =>
    method.aliases?.some((alias) => alias.toLowerCase() === needle),
  );
  return aliasMatch?.id;
};

const matchesMethodFilter = (method: LiteMethod, needle: string) => {
  if (method.title.toLowerCase().includes(needle)) return true;
  if (method.summary.toLowerCase().includes(needle)) return true;
  return method.aliases?.some((alias) => alias.toLowerCase().includes(needle)) ?? false;
};

const BLOCK_MODE_OPTIONS = [
  { value: 'last', content: 'Latest masterchain' },
  { value: 'id', content: 'By seqno' },
  { value: 'utime', content: 'By utime' },
  { value: 'lt', content: 'By lt' },
];

export function LiteNodeTool() {
  const [network, setNetwork] = useState<Network>('mainnet');
  const [methodId, setMethodId] = useState<string>(LITE_METHODS[0].id);
  const [methodFilter, setMethodFilter] = useState('');
  const [fieldValues, setFieldValues] = useState<Record<string, string>>(
    METHOD_DEFAULTS[LITE_METHODS[0].id] ?? {},
  );
  const [blockMode, setBlockMode] = useState('last');
  const [blockValues, setBlockValues] = useState<Record<string, string>>({});
  const [queryArgsValues, setQueryArgsValues] = useState<Record<string, string>>({});
  const [configText, setConfigText] = useState(sampleLiteClientText);
  const [responseText, setResponseText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);
  const [copiedTxIndex, setCopiedTxIndex] = useState<number | null>(null);
  const [activeTxIndex, setActiveTxIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [inlineBoc, setInlineBoc] = useState<string | null>(null);
  const [inlineAnchor, setInlineAnchor] = useState<DOMRect | null>(null);
  const [inlineArtifact, setInlineArtifact] = useState<DetectedBlockArtifact | null>(null);
  const initialUrlState = useMemo<LiteUrlState | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = readToolParams('lite-node', { prefix: 'lite_' });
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
      methodId: readValue('method'),
      methodFilter: readValue('filter'),
      fieldValues: readJson<Record<string, string>>('fields'),
      blockMode: readValue('blockMode'),
      blockValues: readJson<Record<string, string>>('block'),
      queryArgsValues: readJson<Record<string, string>>('query'),
      configText: readValue('config'),
    };
  }, []);
  const initialUrlStateRef = useRef<LiteUrlState | null>(initialUrlState);
  const initialStateAppliedRef = useRef(false);
  const initialSkipUrlSync =
    typeof window === 'undefined'
      ? true
      : Boolean(getPackedState()?.tool === 'lite-node');
  const skipUrlSyncRef = useRef(initialSkipUrlSync);

  const hasResponse = useMemo(() => responseText.trim().length > 0, [responseText]);
  const highlightedResponse = useMemo(() => highlightJson(responseText), [responseText]);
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
    setInlineBoc(null);
    setInlineAnchor(null);
    setInlineArtifact(null);
  }, [responseText]);

  const methods = useMemo(() => LITE_METHODS, []);
  const canonicalMethodId = resolveMethodId(methodId) ?? methodId;
  const selectedMethod = useMemo(
    () => methods.find((method) => method.id === canonicalMethodId) ?? methods[0],
    [canonicalMethodId, methods],
  );

  const filteredMethods = useMemo(() => {
    if (!methodFilter.trim()) return methods;
    const needle = methodFilter.trim().toLowerCase();
    return methods.filter((method) => matchesMethodFilter(method, needle));
  }, [methods, methodFilter]);

  useEffect(() => {
    setActiveTxIndex(0);
  }, [detectedTransactions.length]);

  const activeTx = detectedTransactions[activeTxIndex];

  useEffect(() => {
    if (!methods.length) {
      setMethodId('');
      return;
    }
    if (!methodId) {
      setMethodId(methods[0].id);
      return;
    }
    const resolved = resolveMethodId(methodId);
    if (resolved && resolved !== methodId) {
      setMethodId(resolved);
      return;
    }
    if (!methods.some((method) => method.id === methodId)) {
      setMethodId(methods[0].id);
    }
  }, [methodId, methods]);

  useEffect(() => {
    const initialState = initialUrlStateRef.current;
    const initialMethodId = resolveMethodId(initialState?.methodId) ?? initialState?.methodId;
    if (
      initialState &&
      !initialStateAppliedRef.current &&
      initialMethodId === selectedMethod.id
    ) {
      setFieldValues({
        ...(METHOD_DEFAULTS[selectedMethod.id] ?? {}),
        ...(initialState.fieldValues ?? {}),
      });
      setBlockMode(initialState.blockMode ?? 'last');
      setBlockValues(initialState.blockValues ?? {});
      setQueryArgsValues(initialState.queryArgsValues ?? {});
      initialStateAppliedRef.current = true;
      setError(null);
      return;
    }
    setFieldValues(METHOD_DEFAULTS[selectedMethod.id] ?? {});
    setBlockMode('last');
    setBlockValues({});
    setQueryArgsValues({});
    setError(null);
  }, [selectedMethod.id]);

  useEffect(() => {
    if (!initialUrlState) return;
    if (initialUrlState.network) setNetwork(initialUrlState.network);
    if (initialUrlState.methodId) {
      const resolved = resolveMethodId(initialUrlState.methodId);
      setMethodId(resolved ?? initialUrlState.methodId);
    }
    if (initialUrlState.methodFilter) setMethodFilter(initialUrlState.methodFilter);
    if (initialUrlState.configText) setConfigText(initialUrlState.configText);
  }, [initialUrlState]);

  const updateUrlState = useCallback(
    (nextState: LiteUrlState, options: { push?: boolean } = {}) => {
      if (typeof window === 'undefined') return;
      const packed: Record<string, string> = {};
      if (nextState.network) packed.network = nextState.network;
      if (nextState.methodId) packed.method = nextState.methodId;
      if (nextState.methodFilter) packed.filter = nextState.methodFilter;
      if (nextState.fieldValues && Object.keys(nextState.fieldValues).length) {
        packed.fields = JSON.stringify(nextState.fieldValues);
      }
      if (nextState.blockMode) packed.blockMode = nextState.blockMode;
      if (nextState.blockValues && Object.keys(nextState.blockValues).length) {
        packed.block = JSON.stringify(nextState.blockValues);
      }
      if (nextState.queryArgsValues && Object.keys(nextState.queryArgsValues).length) {
        packed.query = JSON.stringify(nextState.queryArgsValues);
      }
      if (nextState.configText) packed.config = nextState.configText;
      setToolStateUrl('lite-node', packed, options);
    },
    [],
  );

  const handleCopy = async (field: CopyField) => {
    const textMap: Record<CopyField, string> = {
      response: responseText,
      config: configText,
    };
    const text = textMap[field];
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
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
    const boc = highlightedResponse.bocs[index];
    if (!boc) return;
    const rect = bocMatch.getBoundingClientRect();
    setInlineAnchor(rect);
    setInlineBoc(boc);
    setInlineArtifact(artifactByBoc.get(boc) ?? null);
  };

  const parseFieldValue = (field: Field, raw: string) => {
    if (field.type === 'number') {
      const value = Number(raw);
      if (Number.isNaN(value)) {
        throw new Error(`${field.label} must be a number.`);
      }
      return value;
    }
    if (field.type === 'boolean') {
      if (!raw) return undefined;
      if (raw === 'true') return true;
      if (raw === 'false') return false;
      throw new Error(`${field.label} must be true or false.`);
    }
    if (field.name === 'hashes') {
      return raw
        .split(/\r?\n|,/)
        .map((value) => value.trim())
        .filter(Boolean);
    }
    if (field.name === 'paramList') {
      return raw
        .split(/\r?\n|,/)
        .map((value) => value.trim())
        .filter(Boolean)
        .map((value) => {
          const num = Number(value);
          if (Number.isNaN(num)) {
            throw new Error(`${field.label} must be numbers.`);
          }
          return num;
        });
    }
    return raw;
  };

  const handleSend = async () => {
    updateUrlState(
      {
        network,
        methodId,
        methodFilter: methodFilter.trim() ? methodFilter : undefined,
        fieldValues: Object.fromEntries(
          Object.entries(fieldValues).filter(([, value]) => value !== ''),
        ),
        blockMode: blockMode || undefined,
        blockValues: Object.fromEntries(
          Object.entries(blockValues).filter(([, value]) => value !== ''),
        ),
        queryArgsValues: Object.fromEntries(
          Object.entries(queryArgsValues).filter(([, value]) => value !== ''),
        ),
        configText: network === 'custom' ? configText : undefined,
      },
      { push: true },
    );
    setIsLoading(true);
    setError(null);

    const params: Record<string, unknown> = {};
    const missing: string[] = [];

    try {
      selectedMethod.params.forEach((field) => {
        const raw = fieldValues[field.name] ?? '';
        if (!raw) {
          if (field.required) {
            missing.push(field.label);
          }
          return;
        }
        params[field.name] = parseFieldValue(field, raw);
      });

      if (missing.length) {
        throw new Error(`Missing required fields: ${missing.join(', ')}`);
      }

      if (selectedMethod.id === 'listBlockTransactions') {
        const afterAccount = fieldValues.afterAccount?.trim();
        const afterLt = fieldValues.afterLt?.trim();
        if ((afterAccount && !afterLt) || (!afterAccount && afterLt)) {
          throw new Error('Both afterAccount and afterLt are required together.');
        }
        if (afterAccount && afterLt) {
          params.after = { account: afterAccount, lt: afterLt };
        }
        delete params.afterAccount;
        delete params.afterLt;
      }

      if (selectedMethod.usesBlock) {
        const block: Record<string, string> = { mode: blockMode };
        if (blockMode === 'id') {
          if (blockValues.workchain) block.workchain = blockValues.workchain;
          if (blockValues.shard) block.shard = blockValues.shard;
          if (blockValues.seqno) block.seqno = blockValues.seqno;
          if (blockValues.rootHash) block.rootHash = blockValues.rootHash;
          if (blockValues.fileHash) block.fileHash = blockValues.fileHash;
        } else if (blockMode === 'utime') {
          if (blockValues.workchain) block.workchain = blockValues.workchain;
          if (blockValues.shard) block.shard = blockValues.shard;
          if (blockValues.utime) block.utime = blockValues.utime;
        } else if (blockMode === 'lt') {
          if (blockValues.workchain) block.workchain = blockValues.workchain;
          if (blockValues.shard) block.shard = blockValues.shard;
          if (blockValues.lt) block.lt = blockValues.lt;
        }
        params.block = block;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid parameters.';
      setError(message);
      setIsLoading(false);
      return;
    }

    let config: Record<string, unknown> | undefined;
    if (network === 'custom') {
      try {
        config = JSON.parse(configText) as Record<string, unknown>;
      } catch {
        setError('Custom config must be valid JSON.');
        setIsLoading(false);
        return;
      }
    }

    try {
      const res = await fetch('/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          network,
          method: selectedMethod.id,
          params,
          config,
          queryArgs: selectedMethod.usesQueryArgs ? queryArgsValues : undefined,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Lite node request failed.');
      }

      setResponseText(JSON.stringify(json, null, 2));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Request failed.';
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (skipUrlSyncRef.current) {
      skipUrlSyncRef.current = false;
      return;
    }
    updateUrlState({
      network,
      methodId,
      methodFilter: methodFilter.trim() ? methodFilter : undefined,
      fieldValues: Object.fromEntries(
        Object.entries(fieldValues).filter(([, value]) => value !== ''),
      ),
      blockMode: blockMode || undefined,
      blockValues: Object.fromEntries(
        Object.entries(blockValues).filter(([, value]) => value !== ''),
      ),
      queryArgsValues: Object.fromEntries(
        Object.entries(queryArgsValues).filter(([, value]) => value !== ''),
      ),
      configText: network === 'custom' ? configText : undefined,
    });
  }, [
    network,
    methodId,
    methodFilter,
    fieldValues,
    blockMode,
    blockValues,
    queryArgsValues,
    configText,
    updateUrlState,
  ]);

  const settings = (
    <>
      <div className="control-row">
        <div className="control-group">
          <div className="control-label">Network</div>
          <SegmentedRadioGroup value={network} onUpdate={setNetwork} size="m">
            <SegmentedRadioGroup.Option value="mainnet">Mainnet</SegmentedRadioGroup.Option>
            <SegmentedRadioGroup.Option value="testnet">Testnet</SegmentedRadioGroup.Option>
            <SegmentedRadioGroup.Option value="custom">Custom</SegmentedRadioGroup.Option>
          </SegmentedRadioGroup>
        </div>
      </div>

      {network === 'custom' ? (
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Custom config</div>
              <div className="panel-hint">liteclient JSON with liteservers</div>
            </div>
          </div>
          <div className="field-row">
            <TextArea
              value={configText}
              minRows={8}
              className="code-area"
              controlProps={{ spellCheck: false }}
              onUpdate={setConfigText}
            />
            <CopyButton
              copied={copiedField === 'config'}
              onClick={() => handleCopy('config')}
              disabled={!configText}
              label="config"
            />
          </div>
        </section>
      ) : null}
    </>
  );

  return (
    <ToolLayout
      title="Lite node query"
      description="Typed lite-server requests with explicit parameters."
      actions={
        <Button view="action" size="m" onClick={handleSend} loading={isLoading}>
          <Icon data={Play} size={16} />
          Send request
        </Button>
      }
      settings={settings}
      settingsTitle="Connection settings"
    >
      <div className="api-explorer-grid">
        <section className="panel api-methods-panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Methods</div>
                <div className="panel-hint">Lite client API</div>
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
                  selected={method.id === selectedMethod.id}
                  className="method-item"
                  onClick={() => setMethodId(method.id)}
                >
                  <span className="method-line is-truncated">
                    <span className="method-badge" data-method="rpc">
                      RPC
                    </span>
                    <span className="method-path">{method.title}</span>
                  </span>
                </Button>
              ))}
            </div>
        </section>

        <section className="panel request-panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Request</div>
                <div className="panel-hint">Parameters and block selector</div>
              </div>
            </div>
            <div className="request-scroll">
              <div className="method-details">
                <div className="method-selected">
                  <div className="method-line is-truncated">
                    <span className="method-badge" data-method="rpc">
                      RPC
                    </span>
                    <span className="method-path">{selectedMethod.title}</span>
                  </div>
                  <div className="method-summary">{selectedMethod.summary}</div>
                  {selectedMethod.aliases?.length ? (
                    <div className="panel-hint">
                      Aliases: {selectedMethod.aliases.join(', ')}
                    </div>
                  ) : null}
                </div>

                {selectedMethod.params.length ? (
                  <div className="parameter-list">
                    {selectedMethod.params.map((field) => (
                      <div key={field.name} className="control-group">
                        <div className="control-label">{field.label}</div>
                        {field.type === 'textarea' ? (
                          <TextArea
                            value={fieldValues[field.name] ?? ''}
                            minRows={3}
                            className="code-area"
                            controlProps={{ spellCheck: false }}
                            onUpdate={(value) =>
                              setFieldValues((current) => ({
                                ...current,
                                [field.name]: value,
                              }))
                            }
                          />
                        ) : field.type === 'boolean' ? (
                          <Select
                            options={[
                              { value: 'true', content: 'true' },
                              { value: 'false', content: 'false' },
                            ]}
                            value={fieldValues[field.name] ? [fieldValues[field.name]] : []}
                            onUpdate={(value) =>
                              setFieldValues((current) => ({
                                ...current,
                                [field.name]: value[0] ?? '',
                              }))
                            }
                            width="max"
                          />
                        ) : (
                          <TextInput
                            value={fieldValues[field.name] ?? ''}
                            size="m"
                            placeholder={
                              field.placeholder || (field.required ? 'Required' : 'Optional')
                            }
                            onUpdate={(value) =>
                              setFieldValues((current) => ({ ...current, [field.name]: value }))
                            }
                          />
                        )}
                        {field.hint ? <div className="control-hint">{field.hint}</div> : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="panel-hint">No parameters.</div>
                )}

                {selectedMethod.usesBlock ? (
                  <div className="request-body">
                    <div className="panel-title">Block selector</div>
                    <Select
                      options={BLOCK_MODE_OPTIONS}
                      value={[blockMode]}
                      onUpdate={(value) => setBlockMode(value[0] ?? 'last')}
                      width="max"
                    />
                    {blockMode === 'id' ? (
                      <div className="parameter-list">
                        <div className="control-group">
                          <div className="control-label">Workchain</div>
                          <TextInput
                            value={blockValues.workchain ?? ''}
                            size="m"
                            placeholder="e.g. -1"
                            onUpdate={(value) =>
                              setBlockValues((current) => ({ ...current, workchain: value }))
                            }
                          />
                        </div>
                        <div className="control-group">
                          <div className="control-label">Shard</div>
                          <TextInput
                            value={blockValues.shard ?? ''}
                            size="m"
                            placeholder="e.g. 8000000000000000"
                            onUpdate={(value) =>
                              setBlockValues((current) => ({ ...current, shard: value }))
                            }
                          />
                        </div>
                        <div className="control-group">
                          <div className="control-label">Seqno</div>
                          <TextInput
                            value={blockValues.seqno ?? ''}
                            size="m"
                            placeholder="e.g. 123456"
                            onUpdate={(value) =>
                              setBlockValues((current) => ({ ...current, seqno: value }))
                            }
                          />
                        </div>
                        <div className="control-group">
                          <div className="control-label">Root hash</div>
                          <TextInput
                            value={blockValues.rootHash ?? ''}
                            size="m"
                            placeholder="Optional (base64 or hex)"
                            onUpdate={(value) =>
                              setBlockValues((current) => ({ ...current, rootHash: value }))
                            }
                          />
                        </div>
                        <div className="control-group">
                          <div className="control-label">File hash</div>
                          <TextInput
                            value={blockValues.fileHash ?? ''}
                            size="m"
                            placeholder="Optional (base64 or hex)"
                            onUpdate={(value) =>
                              setBlockValues((current) => ({ ...current, fileHash: value }))
                            }
                          />
                        </div>
                      </div>
                    ) : null}

                    {blockMode === 'utime' ? (
                      <div className="parameter-list">
                        <div className="control-group">
                          <div className="control-label">Workchain</div>
                          <TextInput
                            value={blockValues.workchain ?? ''}
                            size="m"
                            placeholder="e.g. -1"
                            onUpdate={(value) =>
                              setBlockValues((current) => ({ ...current, workchain: value }))
                            }
                          />
                        </div>
                        <div className="control-group">
                          <div className="control-label">Shard</div>
                          <TextInput
                            value={blockValues.shard ?? ''}
                            size="m"
                            placeholder="e.g. 8000000000000000"
                            onUpdate={(value) =>
                              setBlockValues((current) => ({ ...current, shard: value }))
                            }
                          />
                        </div>
                        <div className="control-group">
                          <div className="control-label">Utime</div>
                          <TextInput
                            value={blockValues.utime ?? ''}
                            size="m"
                            placeholder="Unix time"
                            onUpdate={(value) =>
                              setBlockValues((current) => ({ ...current, utime: value }))
                            }
                          />
                        </div>
                      </div>
                    ) : null}

                    {blockMode === 'lt' ? (
                      <div className="parameter-list">
                        <div className="control-group">
                          <div className="control-label">Workchain</div>
                          <TextInput
                            value={blockValues.workchain ?? ''}
                            size="m"
                            placeholder="e.g. -1"
                            onUpdate={(value) =>
                              setBlockValues((current) => ({ ...current, workchain: value }))
                            }
                          />
                        </div>
                        <div className="control-group">
                          <div className="control-label">Shard</div>
                          <TextInput
                            value={blockValues.shard ?? ''}
                            size="m"
                            placeholder="e.g. 8000000000000000"
                            onUpdate={(value) =>
                              setBlockValues((current) => ({ ...current, shard: value }))
                            }
                          />
                        </div>
                        <div className="control-group">
                          <div className="control-label">Logical time (lt)</div>
                          <TextInput
                            value={blockValues.lt ?? ''}
                            size="m"
                            placeholder="e.g. 123456789"
                            onUpdate={(value) =>
                              setBlockValues((current) => ({ ...current, lt: value }))
                            }
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {selectedMethod.usesQueryArgs ? (
                  <div className="request-body">
                    <div className="panel-title">Query args</div>
                    <div className="parameter-list">
                      <div className="control-group">
                        <div className="control-label">Timeout (ms)</div>
                        <TextInput
                          value={queryArgsValues.timeout ?? ''}
                          size="m"
                          placeholder="Optional"
                          onUpdate={(value) =>
                            setQueryArgsValues((current) => ({ ...current, timeout: value }))
                          }
                        />
                      </div>
                      <div className="control-group">
                        <div className="control-label">Await seqno</div>
                        <TextInput
                          value={queryArgsValues.awaitSeqno ?? ''}
                          size="m"
                          placeholder="Optional"
                          onUpdate={(value) =>
                            setQueryArgsValues((current) => ({
                              ...current,
                              awaitSeqno: value,
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
        </section>

        <section className="panel response-panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Response</div>
              <div className="panel-hint">Lite server reply</div>
            </div>
            <CopyButton
              copied={copiedField === 'response'}
              onClick={() => handleCopy('response')}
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
                  __html: highlightedResponse.html,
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

      <footer className="tool-footer">
        Uses official TON config endpoints for lite server discovery.
      </footer>
    </ToolLayout>
  );
}
