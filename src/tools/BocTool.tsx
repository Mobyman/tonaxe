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
import YAML from 'yaml';
import { Buffer } from 'buffer';

import { BocInlinePopover } from '../components/BocInlinePopover';
import { CopyButton } from '../components/CopyButton';
import { HumanRows } from '../components/HumanRows';
import { OpcodeChip } from '../components/OpcodeChip';
import { TransactionPreview } from '../components/TransactionPreview';
import { ToolLayout } from '../components/ToolLayout';
import {
  autoDecode,
  buildCellTree,
  decodeAs,
  formatCellTreeText,
  getDecoders,
  parseBoc,
  serializeValue,
  type BocFormat,
  type BocFormatPreference,
  type DecodeId,
} from '../lib/boc';
import { getCellSemantics } from '../lib/bocSemantics';
import { tokenizeBocBuffer, type BocTokenLayout } from '../lib/bocTokens';
import { buildHumanRows } from '../lib/humanize';
import { highlightJson } from '../lib/jsonHighlight';
import { findBlockArtifactsInValue, type ArtifactKind, type BlockId } from '../lib/blockArtifacts';
import { parseTransactionList } from '../lib/txParser';
import { getTransactionViewFromCandidates, isLikelyBoc, type TxView } from '../lib/tx';
import { sampleBocBase64 } from '../lib/samples';
import { blockTlbRoot, blockTlbSchema } from '../lib/tlbSamples';
import { readToolParam } from '../lib/urlState';

type DecodeChoice = 'auto' | DecodeId;
type CopyField = 'input' | 'decoded' | 'tree' | 'candidates' | 'tlb';
type Network = 'mainnet' | 'testnet' | 'custom';
type ChainKind =
  | 'block'
  | 'state'
  | 'header'
  | 'accountState'
  | 'transaction'
  | 'transactions';

const DECODER_OPTIONS = [
  { value: 'auto', content: 'Auto (strict match)' },
  ...getDecoders().map((decoder) => ({
    value: decoder.id,
    content: decoder.label,
  })),
];

const TLB_ROOT_FOR_DECODER: Partial<Record<DecodeId, string>> = {
  message: 'MessageAny',
  messageRelaxed: 'MessageRelaxed',
  transaction: 'Transaction',
  account: 'Account',
  accountState: 'AccountState',
  stateInit: 'StateInit',
  shardState: 'ShardState',
  configParams: 'ConfigParams',
  validatorInfo: 'ValidatorInfo',
  validatorSet: 'ValidatorSet',
  blockInfo: 'BlockInfo',
  block: 'Block',
};

const BOC_STORAGE_KEY = 'tonaxe-boc';

function formatCandidatesText(candidates: ReturnType<typeof autoDecode>['candidates']) {
  return candidates
    .map((candidate) => {
      if (!candidate.ok) {
        return `${candidate.label}: fail${candidate.error ? ` (${candidate.error})` : ''}`;
      }
      const strict = candidate.strict ? 'strict' : 'non-strict';
      return `${candidate.label}: ok (${strict}) bits=${candidate.remainingBits} refs=${candidate.remainingRefs}`;
    })
    .join('\n');
}

function getBestCandidate(candidates: ReturnType<typeof autoDecode>['candidates']) {
  const strict = candidates.find((item) => item.ok && item.strict);
  if (strict) return strict;
  return candidates.find((item) => item.ok) ?? null;
}

function getAutoStatus(candidates: ReturnType<typeof autoDecode>['candidates']) {
  const strictMatches = candidates.filter((candidate) => candidate.ok && candidate.strict);
  if (strictMatches.length === 1) {
    return `Auto: ${strictMatches[0].label} (strict)`;
  }
  if (strictMatches.length > 1) {
    return `Auto: ambiguous (${strictMatches.map((item) => item.label).join(', ')})`;
  }
  const nonStrict = candidates.filter((candidate) => candidate.ok);
  if (nonStrict.length > 0) {
    return `Auto: best-effort (${nonStrict.map((item) => item.label).join(', ')})`;
  }
  return 'Auto: no matching decoder';
}

function readWindowNameBoc() {
  if (typeof window === 'undefined') return null;
  const raw = window.name;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { boc?: unknown };
    if (parsed && typeof parsed.boc === 'string' && parsed.boc.trim()) {
      return parsed.boc;
    }
  } catch {
    // ignore
  }
  if (isLikelyBoc(raw)) return raw;
  return null;
}

function normalizeHash(value?: string | null) {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (/^[0-9]+$/.test(raw)) {
    return BigInt(raw).toString(16).padStart(64, '0');
  }
  if (/^0x[0-9a-fA-F]+$/.test(raw)) {
    return raw.slice(2).toLowerCase();
  }
  if (/^[0-9a-fA-F]+$/.test(raw)) {
    return raw.toLowerCase();
  }
  try {
    return Buffer.from(raw, 'base64').toString('hex');
  } catch {
    return raw;
  }
}

function parseBlockId(value: string | null, fallback?: { workchain?: string | null; shard?: string | null; seqno?: string | null }) {
  if (value) {
    try {
      const parsed = JSON.parse(value) as BlockId;
      if (
        parsed &&
        typeof parsed.workchain === 'number' &&
        typeof parsed.seqno === 'number' &&
        typeof parsed.shard === 'string'
      ) {
        return parsed;
      }
    } catch {
      // ignore
    }
  }
  const workchainRaw = fallback?.workchain?.trim();
  const shardRaw = fallback?.shard?.trim();
  const seqnoRaw = fallback?.seqno?.trim();
  if (!workchainRaw || !shardRaw || !seqnoRaw) return null;
  const workchain = Number(workchainRaw);
  const seqno = Number(seqnoRaw);
  if (!Number.isInteger(workchain) || !Number.isInteger(seqno)) return null;
  return { workchain, shard: shardRaw, seqno };
}

function normalizeChainKind(raw?: string | null): ChainKind | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (['block', 'blockdata', 'block_boc'].includes(value)) return 'block';
  if (['state', 'blockstate'].includes(value)) return 'state';
  if (['header', 'blockheader', 'headerproof', 'header_proof'].includes(value)) return 'header';
  if (['account', 'accountstate', 'account_state'].includes(value)) return 'accountState';
  if (['tx', 'transaction'].includes(value)) return 'transaction';
  if (['transactions', 'txlist', 'transactionlist'].includes(value)) return 'transactions';
  return null;
}

function artifactKindForChainKind(kind?: ChainKind | null): ArtifactKind | null {
  if (!kind) return null;
  if (kind === 'block') return 'block';
  if (kind === 'state') return 'state';
  if (kind === 'header') return 'headerProof';
  if (kind === 'transaction') return 'transaction';
  if (kind === 'transactions') return 'transactions';
  if (kind === 'accountState') return 'state';
  return null;
}

function findFirstBoc(
  value: unknown,
  depth = 0,
  maxDepth = 4,
  budget = { count: 0 },
): string | null {
  if (budget.count > 200) return null;
  if (depth > maxDepth) return null;
  if (typeof value === 'string') {
    budget.count += 1;
    return isLikelyBoc(value) ? value : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findFirstBoc(item, depth + 1, maxDepth, budget);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) {
      const found = findFirstBoc(item, depth + 1, maxDepth, budget);
      if (found) return found;
    }
  }
  return null;
}

export function BocTool() {
  const [inputText, setInputText] = useState(sampleBocBase64);
  const [formatPreference, setFormatPreference] = useState<BocFormatPreference>('auto');
  const [depthLimitText, setDepthLimitText] = useState('8');
  const [decodeChoice, setDecodeChoice] = useState<DecodeChoice>('auto');
  const [rootIndex, setRootIndex] = useState(0);
  const [parsedCells, setParsedCells] = useState<ReturnType<typeof parseBoc>['cells']>([]);
  const [parsedFormat, setParsedFormat] = useState<BocFormat | null>(null);
  const [decodedValue, setDecodedValue] = useState<unknown | null>(null);
  const [decodedFormat, setDecodedFormat] = useState<'json' | 'yaml' | 'human'>('json');
  const [treeText, setTreeText] = useState('');
  const [candidatesText, setCandidatesText] = useState('');
  const [inlineBoc, setInlineBoc] = useState<string | null>(null);
  const [inlineAnchor, setInlineAnchor] = useState<DOMRect | null>(null);
  const [summary, setSummary] = useState<Record<string, string>>({});
  const [txView, setTxView] = useState<TxView | null>(null);
  const [bocTokens, setBocTokens] = useState<BocTokenLayout | null>(null);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [bocTokenError, setBocTokenError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);
  const [isLayoutExpanded, setIsLayoutExpanded] = useState(false);
  const [tlbText, setTlbText] = useState('');
  const [tlbRoot, setTlbRoot] = useState('');
  const [tlbDecodedValue, setTlbDecodedValue] = useState<unknown | null>(null);
  const [tlbFormat, setTlbFormat] = useState<'json' | 'yaml' | 'human'>('json');
  const [tlbError, setTlbError] = useState<string | null>(null);
  const [tlbInfo, setTlbInfo] = useState<{ remainingBits: number; remainingRefs: number } | null>(null);
  const [isTlbLoading, setIsTlbLoading] = useState(false);
  const [isBlockSampleLoading, setIsBlockSampleLoading] = useState(false);
  const [tlbSuggestion, setTlbSuggestion] = useState<{ root: string; source: string } | null>(null);
  const [tlbSchemaTouched, setTlbSchemaTouched] = useState(false);
  const [tlbRootTouched, setTlbRootTouched] = useState(false);
  const pendingDecodeRef = useRef<string | null>(null);
  const autoTlbDecodeRef = useRef(false);
  const autoFetchRef = useRef<{
    network: Network;
    configText?: string;
    kind: ChainKind;
    blockId?: BlockId | null;
    address?: string;
    txLt?: string;
    txHash?: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bocParam = readToolParam('boc-inspector', 'boc');
    const bocSource = readToolParam('boc-inspector', 'bocSource');
    const tlbParam = readToolParam('boc-inspector', 'tlb');
    const tlbRootParam =
      readToolParam('boc-inspector', 'tlbRoot') || readToolParam('boc-inspector', 'tlbType');
    const chainKindParam =
      readToolParam('boc-inspector', 'bocKind') ||
      readToolParam('boc-inspector', 'kind');
    const networkParam = readToolParam('boc-inspector', 'network');
    const configParam =
      readToolParam('boc-inspector', 'config') ||
      readToolParam('boc-inspector', 'liteConfig');
    const blockIdParam = readToolParam('boc-inspector', 'blockId');
    const workchainParam =
      readToolParam('boc-inspector', 'workchain') ||
      readToolParam('boc-inspector', 'wc');
    const shardParam = readToolParam('boc-inspector', 'shard');
    const seqnoParam = readToolParam('boc-inspector', 'seqno');
    const addressParam = readToolParam('boc-inspector', 'address');
    const txLtParam = readToolParam('boc-inspector', 'txLt');
    const txHashParam =
      readToolParam('boc-inspector', 'txHash') ||
      readToolParam('boc-inspector', 'hash');

    if (bocParam) {
      setInputText(bocParam);
      pendingDecodeRef.current = bocParam;
    }
    if (bocSource === 'session') {
      const saved = window.sessionStorage.getItem(BOC_STORAGE_KEY);
      if (saved) {
        setInputText(saved);
        pendingDecodeRef.current = saved;
      }
    }
    if (bocSource === 'local') {
      const saved = window.localStorage.getItem(BOC_STORAGE_KEY);
      if (saved) {
        setInputText(saved);
        pendingDecodeRef.current = saved;
      }
    }
    if (bocSource === 'window') {
      const saved = readWindowNameBoc();
      if (saved) {
        setInputText(saved);
        pendingDecodeRef.current = saved;
      }
    }
    if (tlbParam) {
      setTlbText(tlbParam);
    }
    if (tlbRootParam) {
      setTlbRoot(tlbRootParam);
    }
    if ((tlbParam || tlbRootParam) && (bocParam || bocSource === 'session')) {
      autoTlbDecodeRef.current = true;
    }

    if (!bocParam && bocSource !== 'session') {
      const normalizedKind = normalizeChainKind(chainKindParam);
      const blockId = parseBlockId(blockIdParam, {
        workchain: workchainParam,
        shard: shardParam,
        seqno: seqnoParam,
      });
      const networkValue =
        networkParam === 'mainnet' || networkParam === 'testnet' || networkParam === 'custom'
          ? (networkParam as Network)
          : 'mainnet';
      if (addressParam || blockId || normalizedKind) {
        const wantsTx = Boolean(addressParam && txLtParam && txHashParam);
        const resolvedKind: ChainKind =
          (wantsTx ? 'transaction' : null) ??
          normalizedKind ??
          (addressParam ? 'accountState' : 'block');
        autoFetchRef.current = {
          network: networkValue,
          configText: configParam ?? undefined,
          kind: resolvedKind,
          blockId,
          address: addressParam ?? undefined,
          txLt: txLtParam ?? undefined,
          txHash: txHashParam ?? undefined,
        };
      }
    }
  }, []);

  useEffect(() => {
    if (!autoFetchRef.current) return;
    const request = autoFetchRef.current;
    autoFetchRef.current = null;
    const run = async () => {
      try {
        const config =
          request.network === 'custom'
            ? (() => {
                if (!request.configText) {
                  throw new Error('Custom network requires config JSON.');
                }
                return JSON.parse(request.configText) as Record<string, unknown>;
              })()
            : undefined;

        const fetchLite = async (method: string, params: Record<string, unknown>) => {
          const res = await fetch('/api/query', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              network: request.network,
              method,
              params,
              config,
            }),
          });
          const json = await res.json();
          if (!res.ok || !json.ok) {
            throw new Error(json.error || 'Lite node request failed.');
          }
          return json.data as Record<string, unknown>;
        };

        let bocValue: string | null = null;

        if (request.kind === 'transaction' || request.kind === 'transactions') {
          if (!request.address || !request.txLt || !request.txHash) {
            throw new Error('Transaction address, lt, and hash are required.');
          }
          const data = await fetchLite('getAccountTransactions', {
            address: request.address,
            lt: request.txLt,
            hash: request.txHash,
            count: 1,
          });
          const txBoc = typeof data.transactions === 'string' ? data.transactions : null;
          if (txBoc && request.kind === 'transaction') {
            const normalizedHash = normalizeHash(request.txHash);
            const list = parseTransactionList(txBoc);
            const match = list.find((item) =>
              normalizedHash ? item.txView.hashHex.toLowerCase() === normalizedHash : false,
            );
            bocValue = match?.boc ?? txBoc;
          } else {
            bocValue = txBoc;
          }
        } else if (request.kind === 'accountState') {
          if (!request.address) {
            throw new Error('Account address is required.');
          }
          const data = await fetchLite('getAccountStateRaw', { address: request.address });
          const artifacts = findBlockArtifactsInValue(data);
          bocValue =
            artifacts.find((item) => item.boc)?.boc ??
            findFirstBoc(data);
        } else {
          if (!request.blockId) {
            throw new Error('Block selector is required.');
          }
          const method =
            request.kind === 'state'
              ? 'getState'
              : request.kind === 'header'
                ? 'getBlockHeader'
                : 'getBlock';
          const data = await fetchLite(method, { block: request.blockId });
          const kindHint = artifactKindForChainKind(request.kind);
          const artifacts = findBlockArtifactsInValue(data);
          bocValue =
            artifacts.find((item) => item.kind === kindHint && item.boc)?.boc ??
            artifacts.find((item) => item.boc)?.boc ??
            findFirstBoc(data);
        }

        if (!bocValue || !bocValue.trim()) {
          throw new Error('BOC not found in response.');
        }
        setInputText(bocValue);
        handleDecode(bocValue);
        if (tlbText.trim() || tlbRoot.trim()) {
          autoTlbDecodeRef.current = true;
        }
        setError(null);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load BOC.';
        setError(message);
      }
    };
    void run();
  }, [tlbText, tlbRoot]);

  const decodedOutputText = useMemo(() => {
    if (decodedValue === null || decodedValue === undefined) {
      return '';
    }
    if (decodedFormat === 'yaml') {
      return YAML.stringify(decodedValue);
    }
    return JSON.stringify(decodedValue, null, 2);
  }, [decodedFormat, decodedValue]);
  const decodedHighlight = useMemo(() => {
    if (decodedFormat !== 'json') {
      return { html: '', bocs: [] };
    }
    return highlightJson(decodedOutputText);
  }, [decodedFormat, decodedOutputText]);
  const decodedHumanRows = useMemo(
    () => (decodedValue ? buildHumanRows(decodedValue, { maxRows: 140 }) : []),
    [decodedValue],
  );
  const tlbOutputText = useMemo(() => {
    if (tlbDecodedValue === null || tlbDecodedValue === undefined) {
      return '';
    }
    if (tlbFormat === 'yaml') {
      return YAML.stringify(tlbDecodedValue);
    }
    return JSON.stringify(tlbDecodedValue, null, 2);
  }, [tlbDecodedValue, tlbFormat]);
  const tlbHighlight = useMemo(() => {
    if (tlbFormat !== 'json') {
      return { html: '', bocs: [] };
    }
    return highlightJson(tlbOutputText);
  }, [tlbFormat, tlbOutputText]);
  const tlbHumanRows = useMemo(
    () => (tlbDecodedValue ? buildHumanRows(tlbDecodedValue, { maxRows: 140 }) : []),
    [tlbDecodedValue],
  );
  const hasOutput = useMemo(() => decodedOutputText.trim().length > 0, [decodedOutputText]);
  const hasTree = useMemo(() => treeText.trim().length > 0, [treeText]);
  const hasCandidates = useMemo(
    () => candidatesText.trim().length > 0,
    [candidatesText],
  );
  const hasTlbOutput = useMemo(
    () => tlbOutputText.trim().length > 0,
    [tlbOutputText],
  );
  const rootOptions = useMemo(
    () =>
      parsedCells.map((cell, index) => ({
        value: index.toString(),
        content: `#${index} ${cell.hash().toString('hex').slice(0, 12)}… bits=${cell.bits.length} refs=${cell.refs.length}`,
      })),
    [parsedCells],
  );
  const selectedToken = useMemo(() => {
    if (!bocTokens) return null;
    if (selectedTokenId) {
      return bocTokens.tokens.find((token) => token.id === selectedTokenId) ?? bocTokens.tokens[0] ?? null;
    }
    return bocTokens.tokens[0] ?? null;
  }, [bocTokens, selectedTokenId]);
  const selectedCell = useMemo(() => {
    if (!selectedToken || selectedToken.cell === undefined) return null;
    return parsedCells[selectedToken.cell] ?? null;
  }, [parsedCells, selectedToken]);
  const selectedSemantic = useMemo(() => {
    if (!selectedCell) return null;
    return getCellSemantics(selectedCell);
  }, [selectedCell]);

  const handleCopy = async (field: CopyField) => {
    const textMap: Record<CopyField, string> = {
      input: inputText,
      decoded: decodedOutputText,
      tree: treeText,
      candidates: candidatesText,
      tlb: tlbOutputText,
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

  const handleJsonClick = (
    event: React.MouseEvent<HTMLPreElement>,
    bocs: string[],
  ) => {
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
    const boc = bocs[index];
    if (!boc) return;
    const rect = bocMatch.getBoundingClientRect();
    setInlineAnchor(rect);
    setInlineBoc(boc);
  };

  const runDecode = (root: ReturnType<typeof parseBoc>['cells'][number], format: BocFormat, rootCount: number, index: number) => {
    const depth = Number(depthLimitText);
    if (!Number.isFinite(depth) || depth < 0 || depth > 64) {
      throw new Error('Depth limit must be between 0 and 64.');
    }

    const tree = buildCellTree(root, depth);
    const treeOutput = formatCellTreeText(tree);
    const auto = autoDecode(root);
    const selected =
      decodeChoice === 'auto'
        ? auto.selected ?? getBestCandidate(auto.candidates)
        : decodeAs(root, decodeChoice);
    const suggestedRoot =
      selected && selected.ok ? TLB_ROOT_FOR_DECODER[selected.id] ?? null : null;

    const decodedOutput =
      selected && selected.ok ? serializeValue(selected.data) : null;

    const decodeStatus =
      decodeChoice === 'auto'
        ? getAutoStatus(auto.candidates)
        : `Manual: ${selected?.label ?? decodeChoice}`;

    const selectedStatus = selected
      ? `${selected.label}: ${selected.ok ? 'ok' : 'fail'}${
          selected.ok ? (selected.strict ? ' (strict)' : ' (non-strict)') : ''
        }`
      : 'Auto: no match';

    const remaining = selected?.ok
      ? `${selected.remainingBits} bits / ${selected.remainingRefs} refs`
      : '-';

    setSummary({
      'Detected format': format,
      'Root count': rootCount.toString(),
      'Root index': index.toString(),
      'Root hash (hex)': root.hash().toString('hex'),
      'Root hash (base64)': root.hash().toString('base64'),
      Bits: root.bits.length.toString(),
      Refs: root.refs.length.toString(),
      Level: root.level().toString(),
      Depth: root.depth().toString(),
      Exotic: root.isExotic ? 'yes' : 'no',
      'Decode status': decodeStatus,
      'Selected decoder': selectedStatus,
      'Remaining bits/refs': remaining,
    });

    setTreeText(treeOutput);
    setCandidatesText(formatCandidatesText(auto.candidates));
    setDecodedValue(decodedOutput);
    setTxView(getTransactionViewFromCandidates(auto.candidates));
    if (suggestedRoot) {
      setTlbSuggestion({
        root: suggestedRoot,
        source: selected?.label ?? suggestedRoot,
      });
      if (!tlbSchemaTouched) {
        setTlbText(blockTlbSchema);
      }
      if (!tlbRootTouched) {
        setTlbRoot(suggestedRoot);
      }
    } else {
      setTlbSuggestion(null);
    }
    setError(
      selected && !selected.ok
        ? selected.error || 'Decode failed.'
        : decodeChoice === 'auto' && selected && !selected.strict
          ? 'Auto decode used a non-strict match. Output shown, but data may be partial.'
          : null,
    );
  };

  const handleDecode = (overrideText?: string) => {
    try {
      const source = overrideText ?? inputText;
      const { format, cells, buffer } = parseBoc(source, formatPreference);
      setParsedCells(cells);
      setParsedFormat(format);
      try {
        const layout = tokenizeBocBuffer(buffer);
        setBocTokens(layout);
        setBocTokenError(null);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to parse BOC layout.';
        setBocTokens(null);
        setBocTokenError(message);
      }
      const nextRootIndex = rootIndex < cells.length ? rootIndex : 0;
      if (nextRootIndex !== rootIndex) {
        setRootIndex(nextRootIndex);
      }
      const root = cells[nextRootIndex];
      runDecode(root, format, cells.length, nextRootIndex);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid BOC.';
      setError(message);
      setTreeText('');
      setDecodedValue(null);
      setCandidatesText('');
      setSummary({});
      setTxView(null);
      setParsedCells([]);
      setParsedFormat(null);
      setBocTokens(null);
      setBocTokenError(null);
    }
  };

  const handleDecodeTlb = async () => {
    const bocValue = inputText.trim();
    if (!bocValue) {
      setTlbError('Paste a BOC to decode.');
      return;
    }
    if (!tlbText.trim()) {
      setTlbError('Paste TL-B schema.');
      return;
    }
    if (!tlbRoot.trim()) {
      setTlbError('Specify root type name.');
      return;
    }
    setIsTlbLoading(true);
    setTlbError(null);
    try {
      const res = await fetch('/api/tlb/decode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          boc: bocValue,
          format: formatPreference,
          tlb: tlbText,
          root: tlbRoot,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        const hint =
          data?.available?.length > 0
            ? `Available: ${data.available.join(', ')}`
            : null;
        throw new Error([data?.error || 'TL-B decode failed.', hint].filter(Boolean).join(' '));
      }
      setTlbDecodedValue(data.value ?? {});
      setTlbInfo({
        remainingBits: Number(data.remainingBits ?? 0),
        remainingRefs: Number(data.remainingRefs ?? 0),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'TL-B decode failed.';
      setTlbError(message);
      setTlbDecodedValue(null);
      setTlbInfo(null);
    } finally {
      setIsTlbLoading(false);
    }
  };

  useEffect(() => {
    if (!pendingDecodeRef.current) return;
    const next = pendingDecodeRef.current;
    if (!next.trim()) return;
    pendingDecodeRef.current = null;
    handleDecode(next);
  }, [inputText, formatPreference]);

  useEffect(() => {
    if (!autoTlbDecodeRef.current) return;
    if (!inputText.trim() || !tlbText.trim() || !tlbRoot.trim()) return;
    autoTlbDecodeRef.current = false;
    handleDecodeTlb();
  }, [inputText, tlbText, tlbRoot, formatPreference]);

  const loadSample = () => {
    setInputText(sampleBocBase64);
    setFormatPreference('auto');
    setDepthLimitText('8');
    setDecodeChoice('auto');
    setRootIndex(0);
    setError(null);
    setBocTokens(null);
    setBocTokenError(null);
    setSelectedTokenId(null);
    setTlbDecodedValue(null);
    setTlbError(null);
    setTlbInfo(null);
  };

  const loadBlockSchemaSample = () => {
    setTlbText(blockTlbSchema);
    setTlbRoot(blockTlbRoot);
    setTlbSchemaTouched(true);
    setTlbRootTouched(true);
    setTlbDecodedValue(null);
    setTlbError(null);
    setTlbInfo(null);
  };

  const loadBlockSample = async () => {
    setIsBlockSampleLoading(true);
    setTlbError(null);
    setError(null);
    try {
      const masterRes = await fetch('/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ network: 'mainnet', method: 'getMasterchainInfo' }),
      });
      const masterData = await masterRes.json();
      if (!masterRes.ok) {
        throw new Error(masterData?.error || 'Failed to fetch masterchain info.');
      }
      const blockId = masterData?.data?.last;
      if (!blockId) {
        throw new Error('Masterchain info did not include last block id.');
      }

      const blockRes = await fetch('/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          network: 'mainnet',
          method: 'getBlock',
          params: { block: blockId },
        }),
      });
      const blockData = await blockRes.json();
      if (!blockRes.ok) {
        throw new Error(blockData?.error || 'Failed to fetch block BOC.');
      }

      const bocValue =
        blockData?.data?.data ||
        blockData?.data?.block?.data ||
        blockData?.data?.block ||
        null;
      if (typeof bocValue !== 'string') {
        throw new Error('Block BOC not found in response.');
      }

      setInputText(bocValue);
      setFormatPreference('base64');
      setDepthLimitText('10');
      setDecodeChoice('auto');
      setRootIndex(0);
      setBocTokens(null);
      setBocTokenError(null);
      setSelectedTokenId(null);
      setTlbText(blockTlbSchema);
      setTlbRoot(blockTlbRoot);
      setTlbSchemaTouched(true);
      setTlbRootTouched(true);
      setTlbDecodedValue(null);
      setTlbInfo(null);
      pendingDecodeRef.current = bocValue;
      autoTlbDecodeRef.current = true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load block sample.';
      setTlbError(message);
    } finally {
      setIsBlockSampleLoading(false);
    }
  };

  useEffect(() => {
    if (!parsedCells.length || parsedFormat === null) return;
    const safeIndex = rootIndex < parsedCells.length ? rootIndex : 0;
    if (safeIndex !== rootIndex) {
      setRootIndex(safeIndex);
      return;
    }
    try {
      runDecode(parsedCells[safeIndex], parsedFormat, parsedCells.length, safeIndex);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid BOC.';
      setError(message);
    }
  }, [rootIndex, parsedCells, parsedFormat, depthLimitText, decodeChoice]);

  useEffect(() => {
    if (!bocTokens || bocTokens.tokens.length === 0) {
      setSelectedTokenId(null);
      return;
    }
    if (selectedTokenId && bocTokens.tokens.some((token) => token.id === selectedTokenId)) {
      return;
    }
    setSelectedTokenId(bocTokens.tokens[0].id);
  }, [bocTokens, selectedTokenId]);

  const settings = (
    <>
      <div className="control-row triple">
        <div className="control-group">
          <div className="control-label">Input format</div>
          <SegmentedRadioGroup
            value={formatPreference}
            onUpdate={setFormatPreference}
            size="m"
          >
            <SegmentedRadioGroup.Option value="auto">Auto</SegmentedRadioGroup.Option>
            <SegmentedRadioGroup.Option value="base64">Base64</SegmentedRadioGroup.Option>
            <SegmentedRadioGroup.Option value="hex">Hex</SegmentedRadioGroup.Option>
          </SegmentedRadioGroup>
        </div>
        <div className="control-group">
          <div className="control-label">Tree depth limit</div>
          <TextInput
            type="number"
            value={depthLimitText}
            onUpdate={setDepthLimitText}
            size="m"
          />
          <div className="control-hint">0 = root only, 64 = full depth.</div>
        </div>
        <div className="control-group">
          <div className="control-label">Decode as</div>
          <Select
            options={DECODER_OPTIONS}
            value={[decodeChoice]}
            onUpdate={(value) => setDecodeChoice(value[0] as DecodeChoice)}
            width="max"
          />
          <div className="control-hint">Auto uses strict matches only.</div>
        </div>
      </div>

      <div className="control-row">
        <div className="control-group">
          <div className="control-label">Root cell</div>
          <Select
            options={rootOptions}
            value={[rootIndex.toString()]}
            onUpdate={(value) => setRootIndex(Number(value[0]))}
            width="max"
            disabled={parsedCells.length <= 1}
          />
          <div className="control-hint">
            {parsedCells.length > 1
              ? `${parsedCells.length} roots detected`
              : 'Single root cell'}
          </div>
        </div>
      </div>
    </>
  );

  return (
    <ToolLayout
      title="BOC inspector"
      description="Decode BOC payloads, inspect cell trees, and auto-detect common TL-B types."
      actions={
        <>
          <Button view="outlined" size="m" onClick={loadSample}>
            Load sample
          </Button>
          <Button view="action" size="m" onClick={() => handleDecode()}>
            <Icon data={Play} size={16} />
            Decode
          </Button>
        </>
      }
      settings={settings}
      settingsTitle="Decode settings"
    >
      <div className="panel-grid wide-output boc-grid">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Input</div>
              <div className="panel-hint">Base64 or hex BOC</div>
            </div>
          </div>
          <div className="field-row">
            <TextArea
              value={inputText}
              minRows={12}
              className="code-area"
              controlProps={{ spellCheck: false }}
              onUpdate={setInputText}
            />
            <CopyButton
              copied={copiedField === 'input'}
              onClick={() => handleCopy('input')}
              disabled={!inputText}
              label="input"
            />
          </div>
          <div className="panel-subsection">
            <div className="panel-title">TL-B schema</div>
            <div className="panel-hint">Used by the TL-B decode output.</div>
            <div className="control-row">
              <div className="control-group">
                <div className="control-label">Root type</div>
                <TextInput
                  value={tlbRoot}
                  size="m"
                  placeholder="Type name (e.g. MsgBody)"
                  onUpdate={(value) => {
                    setTlbRoot(value);
                    setTlbRootTouched(true);
                  }}
                />
              </div>
            </div>
            <TextArea
              value={tlbText}
              minRows={6}
              className="code-area"
              controlProps={{ spellCheck: false }}
              onUpdate={(value) => {
                setTlbText(value);
                setTlbSchemaTouched(true);
              }}
              placeholder="Paste TL-B schema here"
            />
          </div>
        </section>

        <div className="output-stack boc-output">
          <section className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Summary</div>
                <div className="panel-hint">Root cell overview</div>
              </div>
            </div>
            {Object.keys(summary).length ? (
              <div className="summary-grid">
                {Object.entries(summary).map(([label, value]) => (
                  <div key={label} className="summary-item">
                    <div className="summary-label">{label}</div>
                    <div className="summary-value mono">{value}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="panel-hint">Decode a BOC to see the summary.</div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">BOC layout</div>
                <div className="panel-hint">Byte-level segmentation of the container</div>
              </div>
              <div className="panel-actions">
                <Button
                  view="outlined"
                  size="s"
                  onClick={() => setIsLayoutExpanded((prev) => !prev)}
                  disabled={!bocTokens}
                >
                  {isLayoutExpanded ? 'Collapse layout' : 'Expand layout'}
                </Button>
              </div>
            </div>
            {bocTokens ? (
              <div className={`boc-layout${isLayoutExpanded ? ' is-expanded' : ''}`}>
                <div className="boc-meta">
                  <span className="boc-meta-chip">Format: {bocTokens.format}</span>
                  <span className="boc-meta-chip">Cells: {bocTokens.cellCount}</span>
                  <span className="boc-meta-chip">Roots: {bocTokens.rootCount}</span>
                  <span className="boc-meta-chip">Bytes: {bocTokens.totalBytes}</span>
                  <span className="boc-meta-chip">Index: {bocTokens.hasIndex ? 'yes' : 'no'}</span>
                  <span className="boc-meta-chip">CRC32C: {bocTokens.hasCrc32 ? 'yes' : 'no'}</span>
                </div>
                <div className="boc-token-grid" role="list">
                  {bocTokens.items.map((item) =>
                    item.type === 'label' ? (
                      <div key={item.id} className="boc-token-section">
                        {item.text}
                      </div>
                    ) : (
                      <button
                        key={item.token.id}
                        type="button"
                        className={`boc-token boc-token--${item.token.kind}${selectedToken?.id === item.token.id ? ' is-selected' : ''}`}
                        onClick={() => setSelectedTokenId(item.token.id)}
                        title={item.token.hint ?? item.token.label}
                      >
                        <span className="boc-token-label">{item.token.label}</span>
                        <span className="boc-token-hex mono">{item.token.hex}</span>
                      </button>
                    ),
                  )}
                </div>
                {selectedToken ? (
                  <div className="boc-token-details">
                    <div className="boc-token-title">{selectedToken.label}</div>
                    <div className="boc-token-meta">
                      <span>Offset: {selectedToken.offset}</span>
                      <span>Length: {selectedToken.length}</span>
                      {selectedToken.cell !== undefined ? <span>Cell: {selectedToken.cell}</span> : null}
                      <span>Kind: {selectedToken.kind}</span>
                    </div>
                    <div className="boc-token-hex mono">{selectedToken.hex}</div>
                    {selectedToken.details.length ? (
                      <div className="boc-token-kv">
                        {selectedToken.details.map((detail) => (
                          <div key={`${selectedToken.id}-${detail.label}`} className="boc-token-kv-item">
                            <div className="boc-token-kv-label">{detail.label}</div>
                            <div className="boc-token-kv-value mono">{detail.value}</div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {selectedSemantic ? (
                      <div className="boc-semantic">
                        <div className="boc-semantic-title">
                          Semantic: {selectedSemantic.title}
                        </div>
                        {selectedSemantic.details.length ? (
                          <div className="boc-semantic-kv">
                            {selectedSemantic.details.map((detail) => (
                              <div key={`${selectedToken.id}-${detail.label}`} className="boc-semantic-kv-item">
                                <div className="boc-semantic-kv-label">{detail.label}</div>
                                <div className="boc-semantic-kv-value mono">{detail.value}</div>
                              </div>
                            ))}
                          </div>
                        ) : null}
                        {selectedSemantic.kind === 'transaction' ? (
                          <div className="boc-semantic-hint">
                            In opcode:{' '}
                            <OpcodeChip opcodeHex={selectedSemantic.txView.inMessage?.opcodeHex ?? null} />
                          </div>
                        ) : null}
                        {selectedSemantic.kind === 'message' ? (
                          <div className="boc-semantic-hint">
                            Opcode:{' '}
                            <OpcodeChip opcodeHex={selectedSemantic.message.opcodeHex ?? null} />
                          </div>
                        ) : null}
                        {selectedSemantic.kind === 'other' || selectedSemantic.kind === 'exotic' ? (
                          <TextArea
                            value={selectedSemantic.payload}
                            minRows={6}
                            className="code-area"
                            controlProps={{ spellCheck: false }}
                            readOnly
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="panel-hint">Click a token to inspect its meaning.</div>
                )}
              </div>
            ) : bocTokenError ? (
              <div className="panel-hint">{bocTokenError}</div>
            ) : (
              <div className="panel-hint">Decode a BOC to see the layout.</div>
            )}
          </section>

          {txView ? <TransactionPreview txView={txView} /> : null}

          <section className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Decoded output</div>
                <div className="panel-hint">Humanized TL-B payload</div>
              </div>
              <SegmentedRadioGroup
                value={decodedFormat}
                onUpdate={setDecodedFormat}
                size="s"
              >
                <SegmentedRadioGroup.Option value="json">JSON</SegmentedRadioGroup.Option>
                <SegmentedRadioGroup.Option value="yaml">YAML</SegmentedRadioGroup.Option>
                <SegmentedRadioGroup.Option value="human">Human</SegmentedRadioGroup.Option>
              </SegmentedRadioGroup>
            </div>
            {error ? (
              <Alert
                theme="danger"
                view="outlined"
                corners="square"
                title="Decode error"
                message={error}
              />
            ) : null}
            <div className="field-row">
              {decodedFormat === 'human' ? (
                <div className="human-output">
                  <HumanRows rows={decodedHumanRows} />
                </div>
              ) : (
                <div className="json-output">
                  {decodedFormat === 'json' ? (
                    <pre
                      className="json-view"
                      onClick={(event) => handleJsonClick(event, decodedHighlight.bocs)}
                      dangerouslySetInnerHTML={{ __html: decodedHighlight.html }}
                    />
                  ) : (
                    <pre className="json-view">{decodedOutputText}</pre>
                  )}
                </div>
              )}
              <CopyButton
                copied={copiedField === 'decoded'}
                onClick={() => handleCopy('decoded')}
                disabled={!hasOutput}
                label="decoded"
              />
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">TL-B decode</div>
              <div className="panel-hint">
                Paste schema and root type name, or load the latest block example.
              </div>
            </div>
            <div className="panel-actions">
              <Button view="outlined" size="s" onClick={loadBlockSchemaSample}>
                Use Block schema
              </Button>
              <Button
                view="outlined"
                size="s"
                onClick={loadBlockSample}
                loading={isBlockSampleLoading}
              >
                  Load chain block
                </Button>
                <Button
                  view="outlined"
                  size="s"
                  onClick={handleDecodeTlb}
                  loading={isTlbLoading}
                >
                  Decode TL-B
                </Button>
            </div>
          </div>
          <div className="panel-header compact">
            <div className="panel-hint">
              Uses schema from the Input column.
              {tlbSuggestion ? ` Suggested: ${tlbSuggestion.root} (${tlbSuggestion.source})` : ''}
            </div>
            <SegmentedRadioGroup
              value={tlbFormat}
              onUpdate={setTlbFormat}
              size="s"
            >
                <SegmentedRadioGroup.Option value="json">JSON</SegmentedRadioGroup.Option>
                <SegmentedRadioGroup.Option value="yaml">YAML</SegmentedRadioGroup.Option>
                <SegmentedRadioGroup.Option value="human">Human</SegmentedRadioGroup.Option>
              </SegmentedRadioGroup>
            </div>
            {tlbError ? <div className="panel-hint">{tlbError}</div> : null}
            {tlbInfo ? (
              <div className="panel-hint">
                Remaining: {tlbInfo.remainingBits} bits / {tlbInfo.remainingRefs} refs
              </div>
            ) : null}
            <div className="field-row">
              {tlbFormat === 'human' ? (
                <div className="human-output">
                  <HumanRows rows={tlbHumanRows} />
                </div>
              ) : (
                <div className="json-output">
                  {tlbFormat === 'json' ? (
                    <pre
                      className="json-view"
                      onClick={(event) => handleJsonClick(event, tlbHighlight.bocs)}
                      dangerouslySetInnerHTML={{ __html: tlbHighlight.html }}
                    />
                  ) : (
                    <pre className="json-view">{tlbOutputText}</pre>
                  )}
                </div>
              )}
              <CopyButton
                copied={copiedField === 'tlb'}
                onClick={() => handleCopy('tlb')}
                disabled={!hasTlbOutput}
                label="tlb decoded"
              />
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Cell tree</div>
                <div className="panel-hint">Hash, bits, refs, depth</div>
              </div>
            </div>
            <div className="field-row">
              <TextArea
                value={treeText}
                minRows={8}
                className="code-area"
                controlProps={{ spellCheck: false }}
                readOnly
              />
              <CopyButton
                copied={copiedField === 'tree'}
                onClick={() => handleCopy('tree')}
                disabled={!hasTree}
                label="tree"
              />
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Decoder candidates</div>
                <div className="panel-hint">Strict matches are used for auto.</div>
              </div>
            </div>
            <div className="field-row">
              <TextArea
                value={candidatesText}
                minRows={6}
                className="code-area"
                controlProps={{ spellCheck: false }}
                readOnly
              />
              <CopyButton
                copied={copiedField === 'candidates'}
                onClick={() => handleCopy('candidates')}
                disabled={!hasCandidates}
                label="candidates"
              />
            </div>
          </section>
        </div>
      </div>

      {inlineBoc && inlineAnchor ? (
        <BocInlinePopover
          boc={inlineBoc}
          anchorRect={inlineAnchor}
          onClose={() => {
            setInlineBoc(null);
            setInlineAnchor(null);
          }}
        />
      ) : null}

      <footer className="tool-footer">
        Auto decode accepts only strict TL-B matches. Use manual decode for relaxed payloads.
      </footer>
    </ToolLayout>
  );
}
