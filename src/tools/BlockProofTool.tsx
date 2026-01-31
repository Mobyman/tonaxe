import { useEffect, useMemo, useRef, useState } from 'react';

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
import { Buffer } from 'buffer';

import { CopyButton } from '../components/CopyButton';
import { HumanRows } from '../components/HumanRows';
import { InlineLinks } from '../components/InlineLinks';
import { buildBocAction } from '../components/inlineActions';
import { ToolLayout } from '../components/ToolLayout';
import { TruncateValue } from '../components/TruncateValue';
import {
  findBlockArtifactsInValue,
  type ArtifactKind,
  type BlockId,
  type DetectedBlockArtifact,
} from '../lib/blockArtifacts';
import { parseBoc } from '../lib/boc';
import { highlightJson } from '../lib/jsonHighlight';
import { sampleLiteClientText } from '../lib/samples';
import { parseTransactionList } from '../lib/txParser';
import { blockTlbRoot, blockTlbSchema } from '../lib/tlbSamples';
import { buildHumanRows } from '../lib/humanize';
import { buildToolUrl } from '../lib/toolLinks';
import { type ExpectedHash, type ProofCheck, type ProofStatus, validateProof } from '../lib/proofValidation';
import { extractStateRootFromBlockLikeBoc } from '../lib/stateRoot';
import { readToolParam } from '../lib/urlState';

const NETWORK_OPTIONS = [
  { value: 'mainnet', content: 'Mainnet' },
  { value: 'testnet', content: 'Testnet' },
  { value: 'custom', content: 'Custom config' },
];

const ROOT_SUGGESTIONS = [
  { value: 'Block', label: 'Block' },
  { value: 'BlockProof', label: 'BlockProof' },
  { value: 'BlockHeader', label: 'BlockHeader' },
  { value: 'ShardState', label: 'ShardState' },
  { value: 'Transaction', label: 'Transaction' },
];

const DEFAULT_ROOT_FOR_KIND: Partial<Record<ArtifactKind, string>> = {
  block: 'Block',
  state: 'ShardState',
  blockProof: 'BlockProof',
  stateProof: 'BlockProof',
  headerProof: 'BlockHeader',
  transaction: 'Transaction',
  transactions: 'Transaction',
};

const PROOF_KINDS = new Set<ArtifactKind>([
  'blockProof',
  'shardProof',
  'stateProof',
  'configProof',
  'headerProof',
  'dataProof',
  'destProof',
  'proof',
]);

const PROOF_STATUS_LABELS: Record<ProofStatus, string> = {
  valid: 'Valid',
  mismatch: 'Mismatch',
  unknown: 'Unknown',
  invalid: 'Invalid',
};

function normalizeHashInput(input?: string | null) {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const hex = trimmed.startsWith('0x') || trimmed.startsWith('0X') ? trimmed.slice(2) : trimmed;
  if (/^[0-9a-fA-F]+$/.test(hex) && hex.length % 2 === 0) {
    return hex.toLowerCase();
  }
  const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  try {
    return Buffer.from(padded, 'base64').toString('hex');
  } catch {
    return null;
  }
}

function normalizeExpectedList(items: ExpectedHash[]) {
  const seen = new Set<string>();
  const list: ExpectedHash[] = [];
  items.forEach((item) => {
    const hash = item.hash?.toLowerCase();
    if (!hash || seen.has(hash)) return;
    seen.add(hash);
    list.push({ ...item, hash });
  });
  return list;
}

type Network = 'mainnet' | 'testnet' | 'custom';

type DecodeState = {
  rootType: string;
  output: string;
  error: string | null;
  info: { remainingBits: number; remainingRefs: number } | null;
  value?: unknown;
};

const SESSION_BOC_PREFIX = 'tonaxe-block-';

function formatBlockId(blockId?: BlockId | null) {
  if (!blockId) return null;
  return `${blockId.workchain}:${blockId.shard}:${blockId.seqno}`;
}

export function BlockProofTool() {
  const [network, setNetwork] = useState<Network>('mainnet');
  const [configText, setConfigText] = useState(sampleLiteClientText);
  const [workchain, setWorkchain] = useState('0');
  const [shard, setShard] = useState('');
  const [seqno, setSeqno] = useState('');
  const [queryTimeout, setQueryTimeout] = useState('30000');
  const [accountAddress, setAccountAddress] = useState('');
  const [txLt, setTxLt] = useState('');
  const [txHash, setTxHash] = useState('');
  const [artifacts, setArtifacts] = useState<DetectedBlockArtifact[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [decodeIndex, setDecodeIndex] = useState('');
  const [decodeState, setDecodeState] = useState<DecodeState>({
    rootType: blockTlbRoot,
    output: '',
    error: null,
    info: null,
  });
  const [decodeView, setDecodeView] = useState<'json' | 'human'>('json');
  const [parsedTxCount, setParsedTxCount] = useState(0);
  const [stateHashHints, setStateHashHints] = useState<string[]>([]);
  const autoFetchedBlockIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const blockIdParam = readToolParam('block-proofs', 'blockId');
    if (blockIdParam) {
      try {
        const parsed = JSON.parse(blockIdParam) as BlockId;
        if (parsed && typeof parsed === 'object') {
          setWorkchain(String(parsed.workchain ?? '0'));
          setShard(parsed.shard ?? '');
          setSeqno(parsed.seqno ? String(parsed.seqno) : '');
        }
      } catch {
        // ignore malformed
      }
    }

    const bocSource = readToolParam('block-proofs', 'bocSource');
    const bocKind = readToolParam('block-proofs', 'bocKind') as ArtifactKind | null;
    if (bocSource === 'session' && bocKind) {
      const key = `${SESSION_BOC_PREFIX}${bocKind}`;
      const boc = window.sessionStorage.getItem(key);
      if (boc) {
        mergeArtifacts([
          {
            kind: bocKind,
            label: bocKind,
            path: 'session',
            boc,
          },
        ]);
      }
    }
  }, []);

  const artifactOptions = useMemo(() => {
    return artifacts
      .map((item, index) => {
        if (!item.boc) return null;
        return {
          value: String(index),
          content: `${item.label}${item.path ? ` · ${item.path}` : ''}`,
        };
      })
      .filter((item): item is { value: string; content: string } => Boolean(item));
  }, [artifacts]);

  const blockIdKey = (blockId: BlockId) =>
    `${blockId.workchain}:${blockId.shard}:${blockId.seqno}`;

  const blockHashById = useMemo(() => {
    const map = new Map<string, string>();
    artifacts.forEach((item) => {
      if (item.kind !== 'block' || !item.boc || !item.blockId) return;
      const key = formatBlockId(item.blockId);
      if (!key) return;
      try {
        const { cells } = parseBoc(item.boc, 'auto');
        map.set(key, cells[0].hash(0).toString('hex'));
      } catch {
        // ignore invalid block BOCs
      }
    });
    return map;
  }, [artifacts]);

  const globalExpectedHashes = useMemo(() => {
    const candidates: ExpectedHash[] = [];
    const pushRaw = (label: string, value?: string | null) => {
      const normalized = normalizeHashInput(value ?? '');
      if (normalized) {
        candidates.push({ label, hash: normalized });
      }
    };
    const pushHex = (label: string, value?: string | null) => {
      if (value) {
        candidates.push({ label, hash: value });
      }
    };
    artifacts.forEach((item) => {
      if (item.blockId) {
        pushRaw('block root hash', item.blockId.rootHash);
        pushRaw('block file hash', item.blockId.fileHash);
      }
      if (item.kind === 'block' && item.boc) {
        try {
          const { cells } = parseBoc(item.boc, 'auto');
          pushHex('block BOC hash', cells[0].hash(0).toString('hex'));
        } catch {
          // ignore invalid block BOCs
        }
      }
      if (item.kind === 'state' && item.boc) {
        try {
          const { cells } = parseBoc(item.boc, 'auto');
          pushHex('state BOC hash', cells[0].hash(0).toString('hex'));
        } catch {
          // ignore invalid state BOCs
        }
      }
    });
    return normalizeExpectedList(candidates);
  }, [artifacts]);

  const stateExpectedHashes = useMemo(() => {
    const candidates: ExpectedHash[] = [];
    const pushHex = (label: string, value?: string | null) => {
      if (value) {
        candidates.push({ label, hash: value });
      }
    };
    stateHashHints.forEach((hash) => pushHex('state root hash', hash));
    artifacts.forEach((item) => {
      if (!item.boc) return;
      if (item.kind === 'state') {
        try {
          const { cells } = parseBoc(item.boc, 'auto');
          pushHex('state BOC hash', cells[0].hash(0).toString('hex'));
        } catch {
          // ignore invalid state BOCs
        }
        return;
      }
      if (item.kind === 'headerProof' || item.kind === 'block') {
        try {
          const stateRoot = extractStateRootFromBlockLikeBoc(item.boc);
          pushHex(
            item.kind === 'headerProof'
              ? 'state root hash (header)'
              : 'state root hash (block)',
            stateRoot,
          );
        } catch {
          // ignore malformed header/block BOCs
        }
      }
    });
    return normalizeExpectedList(candidates);
  }, [artifacts, stateHashHints]);

  const proofChecks = useMemo(() => {
    const checks = new Map<number, ProofCheck>();
    artifacts.forEach((item, index) => {
      if (!item.boc || !PROOF_KINDS.has(item.kind)) return;
      const candidates: ExpectedHash[] = [];
      const pushRaw = (label: string, value?: string | null) => {
        const normalized = normalizeHashInput(value ?? '');
        if (normalized) {
          candidates.push({ label, hash: normalized });
        }
      };
      const pushHex = (label: string, value?: string | null) => {
        if (value) {
          candidates.push({ label, hash: value });
        }
      };
      pushRaw('block root hash', item.blockId?.rootHash);
      pushRaw('block file hash', item.blockId?.fileHash);
      const blockHash = item.blockId ? blockHashById.get(formatBlockId(item.blockId) ?? '') : null;
      pushHex('block BOC hash', blockHash);
      const combined =
        item.kind === 'stateProof'
          ? [...stateExpectedHashes]
          : [...candidates, ...globalExpectedHashes];
      checks.set(index, validateProof(item.boc, combined));
    });
    return checks;
  }, [
    artifacts,
    blockHashById,
    globalExpectedHashes,
    stateExpectedHashes,
  ]);

  useEffect(() => {
    autoFetchedBlockIdsRef.current.clear();
  }, [network, configText]);

  useEffect(() => {
    if (!artifactOptions.length) {
      setDecodeIndex('');
      return;
    }
    if (!decodeIndex) {
      setDecodeIndex(artifactOptions[0].value);
      const first = artifacts[0];
      if (first?.kind && DEFAULT_ROOT_FOR_KIND[first.kind]) {
        setDecodeState((prev) => ({
          ...prev,
          rootType: DEFAULT_ROOT_FOR_KIND[first.kind] ?? prev.rootType,
        }));
      }
    }
  }, [artifactOptions, decodeIndex, artifacts]);

  const highlightedDecode = useMemo(() => {
    if (!decodeState.output) return { html: '', bocs: [] };
    return highlightJson(decodeState.output);
  }, [decodeState.output]);
  const decodeHumanRows = useMemo(
    () => (decodeState.value ? buildHumanRows(decodeState.value, { maxRows: 140 }) : []),
    [decodeState.value],
  );

  const fetchLite = async (method: string, params: Record<string, unknown>) => {
    let config: Record<string, unknown> | undefined;
    if (network === 'custom') {
      try {
        config = JSON.parse(configText) as Record<string, unknown>;
      } catch {
        throw new Error('Custom config must be valid JSON.');
      }
    }
    const timeoutValue = queryTimeout.trim();
    const queryArgs = timeoutValue ? { timeout: Number(timeoutValue) } : undefined;
    if (queryArgs && (!Number.isFinite(queryArgs.timeout) || queryArgs.timeout <= 0)) {
      throw new Error('Lite timeout must be a positive number.');
    }

    const res = await fetch('/api/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        network,
        method,
        params,
        config,
        queryArgs,
      }),
    });

    const json = await res.json();
    if (!res.ok || !json.ok) {
      throw new Error(json.error || 'Lite node request failed.');
    }
    return json.data as Record<string, unknown>;
  };

  useEffect(() => {
    if (!artifacts.length) return;
    const pending: BlockId[] = [];
    const selectorBlockId = (() => {
      const trimmedShard = shard.trim();
      const trimmedSeqno = seqno.trim();
      if (!trimmedShard || !trimmedSeqno) return null;
      const workchainId = Number(workchain.trim());
      const seqnoValue = Number(trimmedSeqno);
      if (!Number.isInteger(workchainId) || !Number.isInteger(seqnoValue)) return null;
      return { workchain: workchainId, shard: trimmedShard, seqno: seqnoValue };
    })();

    const consider = (blockId?: BlockId | null) => {
      if (!blockId) return;
      if (blockId.rootHash || blockId.fileHash) return;
      const key = blockIdKey(blockId);
      if (autoFetchedBlockIdsRef.current.has(key)) return;
      pending.push(blockId);
    };

    artifacts.forEach((item) => {
      if (!PROOF_KINDS.has(item.kind)) return;
      consider(item.blockId ?? null);
    });

    if (!pending.length && selectorBlockId && globalExpectedHashes.length === 0) {
      consider(selectorBlockId);
    }

    if (!pending.length) return;

    let cancelled = false;
    const run = async () => {
      for (const blockId of pending) {
        if (cancelled) return;
        const key = blockIdKey(blockId);
        autoFetchedBlockIdsRef.current.add(key);
        try {
          const data = await fetchLite('getBlock', {
            block: {
              workchain: blockId.workchain,
              shard: blockId.shard,
              seqno: blockId.seqno,
            },
          });
          if (cancelled) return;
          mergeArtifacts(findBlockArtifactsInValue(data));
        } catch {
          // ignore auto-verify fetch errors
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [artifacts, workchain, shard, seqno, network, configText, globalExpectedHashes.length]);

  const openBocInspector = (boc: string) => {
    if (typeof window === 'undefined' || !boc) return;
    let source: 'session' | 'local' | 'window' | 'param' = 'session';
    try {
      window.sessionStorage.setItem('tonaxe-boc', boc);
    } catch {
      try {
        window.localStorage.setItem('tonaxe-boc', boc);
        source = 'local';
      } catch {
        try {
          window.name = JSON.stringify({ boc, type: 'tonaxe-boc' });
          source = 'window';
        } catch {
          source = 'param';
        }
      }
    }
    const params = source === 'param' ? { boc } : { bocSource: source };
    window.location.assign(buildToolUrl('boc-inspector', params));
  };

  const mergeArtifacts = (incoming: DetectedBlockArtifact[]) => {
    if (!incoming.length) return;
    setArtifacts((prev) => {
      const next = [...prev];
      const seen = new Set(
        prev.map((item) => `${item.kind}:${item.boc ?? ''}:${item.path}`),
      );
      incoming.forEach((item) => {
        const key = `${item.kind}:${item.boc ?? ''}:${item.path}`;
        if (seen.has(key)) return;
        seen.add(key);
        next.push({
          ...item,
          label: item.label || item.kind,
        });
      });
      return next;
    });
  };

  const buildBlockSelector = (allowEmpty = false) => {
    const trimmedShard = shard.trim();
    const trimmedSeqno = seqno.trim();
    if (!trimmedShard || !trimmedSeqno) {
      if (allowEmpty) return undefined;
      throw new Error('Shard and seqno are required.');
    }
    const workchainId = Number(workchain.trim());
    if (!Number.isInteger(workchainId)) {
      throw new Error('Workchain must be an integer.');
    }
    const seqnoValue = Number(trimmedSeqno);
    if (!Number.isInteger(seqnoValue)) {
      throw new Error('Seqno must be an integer.');
    }
    const selector: Record<string, unknown> = {
      workchain: workchainId,
      shard: trimmedShard,
      seqno: seqnoValue,
    };
    return selector;
  };

  const handleCopy = async (key: string, value?: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleLoadBlock = async () => {
    try {
      setLoadingKey('block');
      const block = buildBlockSelector();
      const data = await fetchLite('getBlock', { block });
      mergeArtifacts(findBlockArtifactsInValue(data));
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load block.';
      setError(message);
    } finally {
      setLoadingKey(null);
    }
  };

  const handleLoadLatestBlock = async () => {
    try {
      setLoadingKey('latest');
      const info = await fetchLite('getMasterchainInfo', {});
      const last = (info as { last?: Record<string, unknown> }).last;
      if (!last) {
        throw new Error('Failed to resolve latest masterchain block.');
      }
      const nextBlock = {
        workchain: Number(last.workchain ?? 0),
        shard: String(last.shard ?? ''),
        seqno: Number(last.seqno ?? 0),
        rootHash: last.rootHash ? String(last.rootHash) : '',
        fileHash: last.fileHash ? String(last.fileHash) : '',
      };
      if (!Number.isFinite(nextBlock.workchain) || !Number.isFinite(nextBlock.seqno)) {
        throw new Error('Latest block id is malformed.');
      }
      setWorkchain(String(nextBlock.workchain));
      setShard(nextBlock.shard);
      setSeqno(String(nextBlock.seqno));

      const selector: Record<string, unknown> = {
        workchain: nextBlock.workchain,
        shard: nextBlock.shard,
        seqno: nextBlock.seqno,
      };
      if (nextBlock.rootHash && nextBlock.fileHash) {
        selector.rootHash = nextBlock.rootHash;
        selector.fileHash = nextBlock.fileHash;
      }
      const data = await fetchLite('getBlock', { block: selector });
      mergeArtifacts(findBlockArtifactsInValue(data));
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load latest block.';
      setError(message);
    } finally {
      setLoadingKey(null);
    }
  };

  const handleLoadState = async () => {
    try {
      setLoadingKey('state');
      const block = buildBlockSelector();
      const data = await fetchLite('getState', { block });
      const stateRoot = normalizeHashInput((data as { rootHash?: string }).rootHash);
      if (stateRoot) {
        setStateHashHints((prev) => (prev.includes(stateRoot) ? prev : [...prev, stateRoot]));
      }
      mergeArtifacts(findBlockArtifactsInValue(data));
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load state.';
      setError(message);
    } finally {
      setLoadingKey(null);
    }
  };

  const handleLoadBlockProof = async () => {
    try {
      setLoadingKey('proof');
      const block = buildBlockSelector();
      const data = await fetchLite('getBlockProof', { block });
      mergeArtifacts(findBlockArtifactsInValue(data));
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load block proof.';
      setError(message);
    } finally {
      setLoadingKey(null);
    }
  };

  const handleLoadShardProof = async () => {
    try {
      setLoadingKey('shard');
      const block = buildBlockSelector();
      const data = await fetchLite('getShardBlockProof', { block });
      mergeArtifacts(findBlockArtifactsInValue(data));
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load shard proof.';
      setError(message);
    } finally {
      setLoadingKey(null);
    }
  };

  const handleLoadHeader = async () => {
    try {
      setLoadingKey('header');
      const block = buildBlockSelector();
      const data = await fetchLite('getBlockHeader', { block });
      mergeArtifacts(findBlockArtifactsInValue(data));
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load block header.';
      setError(message);
    } finally {
      setLoadingKey(null);
    }
  };

  const handleLoadAccountState = async () => {
    const trimmed = accountAddress.trim();
    if (!trimmed) {
      setError('Account address is required.');
      return;
    }
    try {
      setLoadingKey('account');
      const block = buildBlockSelector(true);
      const data = await fetchLite('getAccountStateRaw', {
        address: trimmed,
        ...(block ? { block } : {}),
      });
      mergeArtifacts(findBlockArtifactsInValue(data));
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load account state.';
      setError(message);
    } finally {
      setLoadingKey(null);
    }
  };

  const handleFindTransaction = async () => {
    const address = accountAddress.trim();
    if (!address) {
      setError('Account address is required.');
      return;
    }
    if (!txLt.trim() || !txHash.trim()) {
      setError('Transaction lt and hash are required.');
      return;
    }
    try {
      setLoadingKey('tx');
      const block = buildBlockSelector(true);
      const data = await fetchLite('getAccountTransactions', {
        address,
        lt: txLt.trim(),
        hash: txHash.trim(),
        count: 1,
        ...(block ? { block } : {}),
      });
      mergeArtifacts(findBlockArtifactsInValue(data));
      const txBoc = typeof data.transactions === 'string' ? data.transactions : null;
      if (txBoc) {
        const parsed = parseTransactionList(txBoc);
        setParsedTxCount(parsed.length);
      } else {
        setParsedTxCount(0);
      }
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch transaction.';
      setError(message);
    } finally {
      setLoadingKey(null);
    }
  };

  const handleDecode = async () => {
    if (!decodeIndex) {
      setDecodeState((prev) => ({
        ...prev,
        error: 'Select an artifact with BOC payload.',
        value: undefined,
      }));
      return;
    }
    const artifact = artifacts[Number(decodeIndex)];
    if (!artifact?.boc) {
      setDecodeState((prev) => ({
        ...prev,
        error: 'Selected artifact has no BOC payload.',
        value: undefined,
      }));
      return;
    }
    const rootType = decodeState.rootType.trim();
    if (!rootType) {
      setDecodeState((prev) => ({
        ...prev,
        error: 'Root type is required.',
        value: undefined,
      }));
      return;
    }
    try {
      setLoadingKey('decode');
      const res = await fetch('/api/tlb/decode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          boc: artifact.boc,
          tlb: blockTlbSchema,
          root: rootType,
          format: 'auto',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'TL-B decode failed.');
      }
      setDecodeState({
        rootType,
        output: JSON.stringify(json.value, null, 2),
        error: null,
        info: {
          remainingBits: json.remainingBits ?? 0,
          remainingRefs: json.remainingRefs ?? 0,
        },
        value: json.value ?? null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'TL-B decode failed.';
      setDecodeState((prev) => ({
        ...prev,
        error: message,
        output: '',
        info: null,
        value: undefined,
      }));
    } finally {
      setLoadingKey(null);
    }
  };

  const settings = (
    <>
      <div className="control-row">
        <div className="control-group">
          <div className="control-label">Network</div>
          <Select
            options={NETWORK_OPTIONS}
            value={[network]}
            onUpdate={(value) => setNetwork((value[0] as Network) || 'mainnet')}
            width="max"
          />
        </div>
        <div className="control-group">
          <div className="control-label">Lite timeout (ms)</div>
          <TextInput
            value={queryTimeout}
            size="m"
            onUpdate={setQueryTimeout}
            placeholder="e.g. 30000"
          />
          <div className="control-hint">Used for long lite requests (state/proofs).</div>
        </div>
      </div>
      {network === 'custom' ? (
        <div className="control-group">
          <div className="control-label">Lite client config</div>
          <TextArea
            value={configText}
            minRows={6}
            className="code-area"
            controlProps={{ spellCheck: false }}
            onUpdate={setConfigText}
          />
          <div className="control-hint">liteclient JSON with liteservers</div>
        </div>
      ) : null}
    </>
  );

  return (
    <ToolLayout
      title="Block / Proofs"
      description="Fetch block data, proofs, and decode TL-B for block.tlb."
      settings={settings}
      settingsTitle="Connection settings"
    >
      <div className="panel-grid wide-output">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Block selector</div>
              <div className="panel-hint">workchain / shard / seqno</div>
            </div>
          </div>
          <div className="control-row triple">
            <div className="control-group">
              <div className="control-label">Workchain</div>
              <TextInput value={workchain} size="m" onUpdate={setWorkchain} />
            </div>
            <div className="control-group">
              <div className="control-label">Shard</div>
              <TextInput
                value={shard}
                size="m"
                placeholder="-9223372036854775808"
                onUpdate={setShard}
              />
            </div>
            <div className="control-group">
              <div className="control-label">Seqno</div>
              <TextInput value={seqno} size="m" onUpdate={setSeqno} />
            </div>
          </div>
          <div className="control-row">
            <Button view="action" size="m" onClick={handleLoadBlock} loading={loadingKey === 'block'}>
              <Icon data={Play} size={16} />
              Load block
            </Button>
            <Button
              view="outlined"
              size="m"
              onClick={handleLoadLatestBlock}
              loading={loadingKey === 'latest'}
            >
              Load latest block
            </Button>
            <Button view="outlined" size="m" onClick={handleLoadState} loading={loadingKey === 'state'}>
              Load state
            </Button>
            <Button view="outlined" size="m" onClick={handleLoadHeader} loading={loadingKey === 'header'}>
              Load header
            </Button>
            <Button view="outlined" size="m" onClick={handleLoadBlockProof} loading={loadingKey === 'proof'}>
              Load block proof
            </Button>
            <Button view="outlined" size="m" onClick={handleLoadShardProof} loading={loadingKey === 'shard'}>
              Load shard proof
            </Button>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Account & transaction proofs</div>
              <div className="panel-hint">Use lite account proofs + tx lookup</div>
            </div>
          </div>
          <div className="control-group">
            <div className="control-label">Account address</div>
            <TextInput
              value={accountAddress}
              size="m"
              placeholder="EQ..."
              onUpdate={setAccountAddress}
            />
          </div>
          <div className="control-row">
            <Button
              view="outlined"
              size="m"
              onClick={handleLoadAccountState}
              loading={loadingKey === 'account'}
            >
              Load account state
            </Button>
          </div>
          <div className="control-row triple">
            <div className="control-group">
              <div className="control-label">Transaction lt</div>
              <TextInput value={txLt} size="m" onUpdate={setTxLt} />
            </div>
            <div className="control-group">
              <div className="control-label">Transaction hash</div>
              <TextInput
                value={txHash}
                size="m"
                placeholder="base64 or hex"
                onUpdate={setTxHash}
              />
            </div>
          </div>
          <div className="control-row">
            <Button view="action" size="m" onClick={handleFindTransaction} loading={loadingKey === 'tx'}>
              <Icon data={Play} size={16} />
              Find transaction
            </Button>
            {parsedTxCount ? (
              <div className="control-hint">Parsed {parsedTxCount} tx from response.</div>
            ) : null}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
            <div className="panel-title">Artifacts</div>
            <div className="panel-hint">Detected block IDs, proofs, and BOCs</div>
          </div>
      <div className="tx-detected-actions">
              <Button
                view="flat"
                size="s"
                onClick={() => {
                  setArtifacts([]);
                  setDecodeIndex('');
                  setDecodeState((prev) => ({
                    ...prev,
                    output: '',
                    error: null,
                    info: null,
                  }));
                  setStateHashHints([]);
                }}
              >
                Clear
              </Button>
            </div>
          </div>
          {error ? (
            <Alert
              theme="danger"
              view="outlined"
              corners="square"
              title="Request error"
              message={error}
            />
          ) : null}
          {artifacts.length === 0 ? (
            <div className="panel-hint">No artifacts yet.</div>
          ) : (
            <div className="output-stack">
              {artifacts.map((item, index) => {
                const proofCheck = proofChecks.get(index);
                return (
                  <div key={`${item.kind}-${index}`} className="output-item">
                    <div className="panel-header compact">
                      <div>
                        <div className="panel-title">{item.label}</div>
                        <div className="panel-hint">{item.path}</div>
                      </div>
                      {item.boc ? (
                        <InlineLinks
                          items={[
                            buildBocAction(() => openBocInspector(item.boc || '')),
                          ]}
                        />
                      ) : null}
                    </div>
                    {proofCheck ? (
                      <div className="proof-check">
                        <div className="proof-check-header">
                          <span
                            className="proof-status"
                            data-status={proofCheck.status}
                          >
                            {PROOF_STATUS_LABELS[proofCheck.status]}
                          </span>
                          <div className="proof-message">{proofCheck.message}</div>
                        </div>
                        <div className="summary-grid">
                          <div className="summary-item">
                            <div className="summary-label">Cell type</div>
                            <div className="summary-value">
                              {proofCheck.cellType ?? '—'}
                            </div>
                          </div>
                          <div className="summary-item">
                          <div className="summary-label">Expected hash</div>
                            <div className="summary-value">
                              <TruncateValue
                                value={proofCheck.expectedHash ?? undefined}
                                label="expected root hash"
                                mono
                                withCopy
                                placeholder="—"
                              />
                            </div>
                          </div>
                          <div className="summary-item">
                            <div className="summary-label">Proof ref hash</div>
                            <div className="summary-value">
                              <TruncateValue
                                value={proofCheck.refHash ?? undefined}
                                label="proof ref hash"
                                mono
                                withCopy
                                placeholder="—"
                              />
                            </div>
                          </div>
                        </div>
                        {item.kind === 'stateProof' &&
                        proofCheck.status === 'unknown' &&
                        !proofCheck.expectedHash ? (
                          <div className="panel-hint">
                            Load state to resolve the state root hash. If it times out,
                            increase Lite timeout in settings.
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {item.blockId ? (
                      <div className="summary-grid">
                        <div className="summary-item">
                          <div className="summary-label">Block</div>
                          <div className="summary-value mono">
                            {formatBlockId(item.blockId)}
                          </div>
                        </div>
                        <div className="summary-item">
                          <div className="summary-label">Root hash</div>
                          <div className="summary-value">
                            <TruncateValue
                              value={item.blockId.rootHash}
                              label="root hash"
                              mono
                              withCopy
                              placeholder="—"
                            />
                          </div>
                        </div>
                        <div className="summary-item">
                          <div className="summary-label">File hash</div>
                          <div className="summary-value">
                            <TruncateValue
                              value={item.blockId.fileHash}
                              label="file hash"
                              mono
                              withCopy
                              placeholder="—"
                            />
                          </div>
                        </div>
                        <div className="summary-item">
                          <div className="summary-label">Selector</div>
                          <div className="summary-value">
                            <Button
                              view="outlined"
                              size="s"
                              onClick={() => {
                                setWorkchain(String(item.blockId?.workchain ?? '0'));
                                setShard(item.blockId?.shard ?? '');
                                setSeqno(String(item.blockId?.seqno ?? ''));
                              }}
                            >
                              Use block id
                            </Button>
                          </div>
                        </div>
                      </div>
                    ) : null}
                    {item.boc ? (
                      <div className="field-row">
                        <TextArea
                          value={item.boc}
                          minRows={3}
                          className="code-area"
                          controlProps={{ spellCheck: false }}
                          readOnly
                        />
                        <CopyButton
                          copied={copiedKey === `${item.kind}-${index}`}
                          onClick={() => handleCopy(`${item.kind}-${index}`, item.boc)}
                          label={item.kind}
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">TL-B decode</div>
              <div className="panel-hint">block.tlb schema</div>
            </div>
            <SegmentedRadioGroup value={decodeView} onUpdate={setDecodeView} size="s">
              <SegmentedRadioGroup.Option value="json">JSON</SegmentedRadioGroup.Option>
              <SegmentedRadioGroup.Option value="human">Human</SegmentedRadioGroup.Option>
            </SegmentedRadioGroup>
          </div>
          <div className="control-row">
            <div className="control-group">
              <div className="control-label">Source</div>
              <Select
                options={artifactOptions}
                value={decodeIndex ? [decodeIndex] : []}
                onUpdate={(value) => setDecodeIndex(value[0] ?? '')}
                width="max"
              />
            </div>
            <div className="control-group">
              <div className="control-label">Root type</div>
              <TextInput
                value={decodeState.rootType}
                size="m"
                placeholder="Block"
                onUpdate={(value) =>
                  setDecodeState((prev) => ({
                    ...prev,
                    rootType: value,
                  }))
                }
              />
              <InlineLinks
                items={ROOT_SUGGESTIONS.map((item) => ({
                  label: item.label,
                  onClick: () =>
                    setDecodeState((prev) => ({
                      ...prev,
                      rootType: item.value,
                    })),
                }))}
              />
            </div>
          </div>
          <div className="control-row">
            <Button view="action" size="m" onClick={handleDecode} loading={loadingKey === 'decode'}>
              <Icon data={Play} size={16} />
              Decode
            </Button>
            {decodeState.info ? (
              <div className="control-hint">
                Remaining: {decodeState.info.remainingBits} bits / {decodeState.info.remainingRefs} refs
              </div>
            ) : null}
          </div>
          {decodeState.error ? (
            <Alert
              theme="danger"
              view="outlined"
              corners="square"
              title="Decode error"
              message={decodeState.error}
            />
          ) : null}
          {decodeState.output ? (
            decodeView === 'human' ? (
              <div className="human-output">
                <HumanRows rows={decodeHumanRows} />
              </div>
            ) : (
              <div className="json-output">
                <pre
                  className="json-view"
                  // eslint-disable-next-line react/no-danger
                  dangerouslySetInnerHTML={{ __html: highlightedDecode.html }}
                />
              </div>
            )
          ) : (
            <div className="panel-hint">No decoded output yet.</div>
          )}
        </section>
      </div>
    </ToolLayout>
  );
}
