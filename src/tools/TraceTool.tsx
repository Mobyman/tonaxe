import { useEffect, useRef, useState } from 'react';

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
import { InlineLinks } from '../components/InlineLinks';
import { TracePanels } from '../components/TracePanels';
import { ToolLayout } from '../components/ToolLayout';
import { TruncateValue } from '../components/TruncateValue';
import { buildAddressLinks, buildBocAction } from '../components/inlineActions';
import { type BocFormatPreference } from '../lib/boc';
import { buildTraceFromBoc, type TraceView } from '../lib/trace';
import { sampleAddress, sampleLiteClientText, sampleTxBocBase64 } from '../lib/samples';
import { buildToolUrl } from '../lib/toolLinks';
import { parseTransactionList, type ParsedTxItem } from '../lib/txParser';
import { readToolParam } from '../lib/urlState';

type Mode = 'boc' | 'account';

type Network = 'mainnet' | 'testnet' | 'custom';

type TxItem = ParsedTxItem;

type CopyField = 'tx-boc';

type AccountStateResponse = {
  balance?: { coins?: string };
  lastTx?: { lt?: string; hash?: string } | null;
  lastTransaction?: { lt?: string; hash?: string } | null;
  last_tx?: { lt?: string; hash?: string } | null;
  lastTransLt?: string;
  lastTransHash?: string;
  lastTxLt?: string;
  lastTxHash?: string;
  lastTransactionLt?: string;
  lastTransactionHash?: string;
  state?: {
    storage?: {
      lastTransLt?: string;
      lastTransHash?: string;
      last_trans_lt?: string;
      last_trans_hash?: string;
    };
    lastTransLt?: string;
    lastTransHash?: string;
    last_trans_lt?: string;
    last_trans_hash?: string;
  };
};

const NETWORK_OPTIONS = [
  { value: 'mainnet', content: 'Mainnet' },
  { value: 'testnet', content: 'Testnet' },
  { value: 'custom', content: 'Custom' },
];

function toBase64(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    (value as { type?: string }).type === 'Buffer' &&
    'data' in value &&
    Array.isArray((value as { data?: unknown }).data)
  ) {
    const data = (value as { data: number[] }).data;
    return Buffer.from(data).toString('base64');
  }
  return null;
}

function normalizeHash(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (/^[0-9]+$/.test(raw)) {
    return BigInt(raw).toString(16).padStart(64, '0');
  }
  if (/^0x[0-9a-fA-F]+$/.test(raw)) {
    return raw.slice(2);
  }
  if (/^[0-9a-fA-F]+$/.test(raw)) {
    return raw;
  }
  return raw;
}

function extractLastTx(
  data: AccountStateResponse | Record<string, unknown> | null | undefined,
) {
  if (!data || typeof data !== 'object') return null;
  const state = (data as AccountStateResponse).state;

  const fromPair = (ltValue: unknown, hashValue: unknown) => {
    const ltString = ltValue ? String(ltValue).trim() : '';
    const hashString = normalizeHash(hashValue);
    if (!ltString || !hashString) return null;
    return { lt: ltString, hash: hashString };
  };

  const fromObj = (value: unknown) => {
    if (!value || typeof value !== 'object') return null;
    const obj = value as { lt?: unknown; hash?: unknown };
    return fromPair(obj.lt, obj.hash);
  };

  return (
    fromObj((data as AccountStateResponse).lastTx) ||
    fromObj((data as AccountStateResponse).lastTransaction) ||
    fromObj((data as AccountStateResponse).last_tx) ||
    fromPair((data as AccountStateResponse).lastTransLt, (data as AccountStateResponse).lastTransHash) ||
    fromPair((data as AccountStateResponse).lastTxLt, (data as AccountStateResponse).lastTxHash) ||
    fromPair(
      (data as AccountStateResponse).lastTransactionLt,
      (data as AccountStateResponse).lastTransactionHash,
    ) ||
    fromPair(state?.storage?.lastTransLt, state?.storage?.lastTransHash) ||
    fromPair(state?.storage?.last_trans_lt, state?.storage?.last_trans_hash) ||
    fromPair(state?.lastTransLt, state?.lastTransHash) ||
    fromPair(state?.last_trans_lt, state?.last_trans_hash)
  );
}

function looksLikeDns(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes(':')) return false;
  const lower = trimmed.toLowerCase();
  return lower.endsWith('.ton') || lower.endsWith('.t.me');
}

export function TraceTool() {
  const [mode, setMode] = useState<Mode>('boc');
  const [network, setNetwork] = useState<Network>('mainnet');
  const [configText, setConfigText] = useState(sampleLiteClientText);
  const [address, setAddress] = useState(sampleAddress.bounceable);
  const [lt, setLt] = useState('');
  const [hash, setHash] = useState('');
  const [countText, setCountText] = useState('10');
  const [inputText, setInputText] = useState('');
  const [formatPreference, setFormatPreference] = useState<BocFormatPreference>('auto');
  const [traceView, setTraceView] = useState<TraceView | null>(null);
  const [transactions, setTransactions] = useState<TxItem[]>([]);
  const [activeTxIndex, setActiveTxIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [resolvedAddress, setResolvedAddress] = useState<string | null>(null);
  const [resolvedName, setResolvedName] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);
  const autoTraceRef = useRef(false);
  const autoLoadRef = useRef(false);
  const trimmedAddress = address.trim();
  const isDnsInput = looksLikeDns(trimmedAddress);
  const addressForLinks = resolvedAddress ?? (isDnsInput ? '' : trimmedAddress);
  const activeTx = transactions[activeTxIndex];

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bocParam = readToolParam('tx-trace', 'boc');
    const traceSource = readToolParam('tx-trace', 'traceSource');
    const urlAddress = readToolParam('tx-trace', 'address');
    const txLt = readToolParam('tx-trace', 'txLt');
    const txHash =
      normalizeHash(readToolParam('tx-trace', 'txHash')) ??
      normalizeHash(readToolParam('tx-trace', 'hash'));

    if (bocParam) {
      setInputText(bocParam);
      setMode('boc');
      autoTraceRef.current = true;
      return;
    }
    if (traceSource === 'session') {
      const saved = window.sessionStorage.getItem('tonaxe-trace');
      if (saved) {
        setInputText(saved);
        setMode('boc');
        autoTraceRef.current = true;
        return;
      }
    }

    if (urlAddress) {
      setAddress(urlAddress);
      setMode('account');
      autoLoadRef.current = true;
    }
    if (txLt) {
      setLt(txLt);
      setMode('account');
    }
    if (txHash) {
      setHash(txHash);
      setMode('account');
    }
  }, []);

  useEffect(() => {
    if (!autoTraceRef.current) return;
    if (mode !== 'boc') return;
    if (!inputText.trim()) return;
    autoTraceRef.current = false;
    handleTrace();
  }, [mode, inputText, formatPreference]);

  useEffect(() => {
    if (!autoLoadRef.current) return;
    if (mode !== 'account') return;
    if (!trimmedAddress) return;
    if (isLoading) return;
    autoLoadRef.current = false;
    handleLoad();
  }, [mode, trimmedAddress, network, lt, hash, countText, isLoading]);

  useEffect(() => {
    if (mode !== 'account') return;
    if (!transactions.length) {
      setTraceView(null);
      return;
    }
    const active = transactions[activeTxIndex];
    if (!active?.boc) {
      setTraceView(null);
      return;
    }
    try {
      const view = buildTraceFromBoc(active.boc, 'base64');
      setTraceView(view);
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to parse transaction.';
      setError(message);
      setTraceView(null);
    }
  }, [mode, transactions, activeTxIndex]);

  useEffect(() => {
    if (mode !== 'account') return;
    setActiveTxIndex(0);
  }, [mode, transactions.length]);


  const handleCopy = async (field: CopyField, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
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

  const handleTrace = () => {
    try {
      const view = buildTraceFromBoc(inputText, formatPreference);
      setTraceView(view);
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to trace transaction.';
      setError(message);
      setTraceView(null);
    }
  };

  const loadSample = () => {
    setInputText(sampleTxBocBase64);
    setFormatPreference('auto');
    setTraceView(null);
    setError(null);
  };

  const fetchLite = async (method: string, params: Record<string, unknown>) => {
    let config: Record<string, unknown> | undefined;
    if (network === 'custom') {
      try {
        config = JSON.parse(configText) as Record<string, unknown>;
      } catch {
        throw new Error('Custom config must be valid JSON.');
      }
    }

    const res = await fetch('/api/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        network,
        method,
        params,
        config,
      }),
    });

    if (!res.ok) {
      const message = await res.text();
      throw new Error(message || 'Lite request failed.');
    }

    return (await res.json()) as Record<string, unknown>;
  };

  const handleLoad = async () => {
    setIsLoading(true);
    setError(null);
    setTransactions([]);
    setTraceView(null);
    setResolvedAddress(null);
    setResolvedName(null);

    try {
      let effectiveAddress = trimmedAddress;
      if (!effectiveAddress) {
        throw new Error('Address is required.');
      }
      if (isDnsInput) {
        const dnsData = await fetchLite('resolveDns', { name: trimmedAddress });
        const resolved = typeof dnsData.address === 'string' ? dnsData.address : null;
        if (!resolved) {
          throw new Error(`DNS record not found for ${trimmedAddress}.`);
        }
        effectiveAddress = resolved;
        setResolvedAddress(resolved);
        setResolvedName(typeof dnsData.name === 'string' ? dnsData.name : trimmedAddress);
      }

      const count = Math.max(1, Number.parseInt(countText, 10) || 10);
      let startLt = lt.trim();
      let startHash = normalizeHash(hash);

      if (!startLt || !startHash) {
        const stateData = (await fetchLite('getAccountStateRaw', {
          address: effectiveAddress,
        })) as AccountStateResponse;
        const lastTx =
          extractLastTx(stateData) ||
          extractLastTx(
            (await fetchLite('getAccountState', {
              address: effectiveAddress,
            })) as AccountStateResponse,
          );
        if (!lastTx?.lt || !lastTx?.hash) {
          throw new Error('Account has no last transaction yet.');
        }
        startLt = lastTx.lt;
        startHash = lastTx.hash;
      }

      if (!startLt || !startHash) {
        throw new Error('Both lt and hash are required to fetch transactions.');
      }

      const seen = new Set<string>();
      const all: TxItem[] = [];
      let nextLt = startLt;
      let nextHash = startHash;
      let loops = 0;

      while (all.length < count && loops < 10) {
        const txListData = await fetchLite('getAccountTransactions', {
          address: effectiveAddress,
          lt: nextLt,
          hash: nextHash,
          count: Math.max(1, count - all.length),
        });

        const txBoc = toBase64(txListData.transactions);
        if (!txBoc) {
          break;
        }

        const batch = parseTransactionList(txBoc);
        if (!batch.length) break;

        const before = all.length;
        batch.forEach((item) => {
          if (seen.has(item.txView.hashHex)) return;
          seen.add(item.txView.hashHex);
          all.push(item);
        });

        const oldest = batch[batch.length - 1];
        nextLt = oldest.txView.lt;
        nextHash = oldest.txView.hashHex;

        if (all.length === before) break;
        loops += 1;
      }

      all.sort((a, b) => {
        const aLt = BigInt(a.txView.lt);
        const bLt = BigInt(b.txView.lt);
        if (aLt === bLt) return 0;
        return aLt > bLt ? -1 : 1;
      });

      setTransactions(all.map((item, index) => ({ ...item, index })));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load transactions.';
      setError(message);
      setTransactions([]);
    } finally {
      setIsLoading(false);
    }
  };

  const actions =
    mode === 'account' ? (
      <Button view="action" size="m" onClick={handleLoad} loading={isLoading}>
        <Icon data={Play} size={16} />
        Load transactions
      </Button>
    ) : (
      <>
        <Button view="outlined" size="m" onClick={loadSample}>
          Load sample
        </Button>
        <Button view="action" size="m" onClick={handleTrace}>
          <Icon data={Play} size={16} />
          Trace
        </Button>
      </>
    );

  const settings = (
    <div className="control-row">
      <div className="control-group">
        <div className="control-label">Mode</div>
        <SegmentedRadioGroup value={mode} onUpdate={(value) => setMode(value as Mode)} size="m">
          <SegmentedRadioGroup.Option value="boc">BOC</SegmentedRadioGroup.Option>
          <SegmentedRadioGroup.Option value="account">Account</SegmentedRadioGroup.Option>
        </SegmentedRadioGroup>
      </div>
      {mode === 'boc' ? (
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
      ) : null}
      {mode === 'account' ? (
        <div className="control-group">
          <div className="control-label">Network</div>
          <Select
            options={NETWORK_OPTIONS}
            value={[network]}
            onUpdate={(value) => setNetwork((value[0] as Network) || 'mainnet')}
            width="max"
          />
        </div>
      ) : null}
      {mode === 'account' && network === 'custom' ? (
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
    </div>
  );

  return (
    <ToolLayout
      title="Transaction trace"
      description="Decode transaction or message BOC and inspect phases, fees, and opcode flow."
      actions={actions}
      settings={settings}
      settingsTitle="Trace settings"
    >
      <div className="panel-grid wide-output boc-grid">
        <section className="panel">
          {mode === 'boc' ? (
            <>
              <div className="panel-header">
                <div>
                  <div className="panel-title">BOC input</div>
                  <div className="panel-hint">Transaction or message (base64 or hex)</div>
                </div>
              </div>
              <TextArea
                value={inputText}
                minRows={10}
                className="code-area"
                controlProps={{ spellCheck: false }}
                onUpdate={setInputText}
                placeholder="Paste transaction or message BOC here"
              />
            </>
          ) : (
            <>
              <div className="panel-header">
                <div>
                  <div className="panel-title">Account query</div>
                  <div className="panel-hint">Load transactions by address + lt/hash</div>
                </div>
              </div>
              <div className="control-group">
                <div className="control-label">Address</div>
                <TextInput
                  value={address}
                  size="m"
                  placeholder="EQ..."
                  onUpdate={setAddress}
                />
                {resolvedAddress ? (
                  <div className="control-hint">
                    Resolved {resolvedName ?? trimmedAddress} →{' '}
                    <TruncateValue value={resolvedAddress} label="Resolved address" mono withCopy />
                  </div>
                ) : isDnsInput ? (
                  <div className="control-hint">TON DNS name. Resolve on load.</div>
                ) : null}
                {addressForLinks ? (
                  <InlineLinks items={buildAddressLinks(addressForLinks)} />
                ) : null}
              </div>
              <div className="control-row">
                <div className="control-group">
                  <div className="control-label">LT (optional)</div>
                  <TextInput
                    value={lt}
                    size="m"
                    placeholder="Leave empty to use last tx"
                    onUpdate={setLt}
                  />
                </div>
                <div className="control-group">
                  <div className="control-label">Hash (optional)</div>
                  <TextInput
                    value={hash}
                    size="m"
                    placeholder="Leave empty to use last tx"
                    onUpdate={setHash}
                  />
                </div>
              </div>
              <div className="control-group">
                <div className="control-label">Transaction count</div>
                <TextInput
                  value={countText}
                  size="m"
                  placeholder="10"
                  onUpdate={setCountText}
                />
                <div className="control-hint">Fetch up to this many transactions.</div>
              </div>
            </>
          )}
        </section>

        <div className="output-stack boc-output">
          {mode === 'account' ? (
            <section className="panel account-transactions">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Transactions</div>
                  <div className="panel-hint">
                    BOC from lite server getAccountTransactions
                  </div>
                </div>
                {activeTx ? (
                  <div className="account-actions">
                    <CopyButton
                      copied={copiedField === 'tx-boc'}
                      onClick={() => handleCopy('tx-boc', activeTx.boc)}
                      disabled={!activeTx.boc}
                      label="transaction boc"
                    />
                    <InlineLinks
                      items={[
                        buildBocAction(
                          () => openBocInspector(activeTx.boc),
                          true,
                          'BOC inspector',
                        ),
                      ]}
                    />
                  </div>
                ) : null}
              </div>

              {transactions.length ? (
                <div className="tx-split">
                  <div className="tx-split-list">
                    <div className="account-tx-list">
                      {transactions.map((item, index) => (
                        <Button
                          key={`${item.txView.hashHex}-${index}`}
                          view="flat"
                          size="s"
                          selected={index === activeTxIndex}
                          onClick={() => setActiveTxIndex(index)}
                          className="tx-detected-item"
                        >
                          <span className="tx-detected-title">LT {item.txView.lt}</span>
                          <span
                            className="tx-detected-path mono"
                            title={item.txView.hashHex}
                          >
                            {item.txView.hashHex}
                          </span>
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="tx-split-preview">
                    {traceView ? (
                      <TracePanels traceView={traceView} idPrefix="trace" />
                    ) : (
                      <div className="panel-hint">Select a transaction to inspect.</div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="panel-hint">No transactions loaded.</div>
              )}
            </section>
          ) : (
            <TracePanels traceView={traceView} idPrefix="trace" />
          )}
        </div>
      </div>

      {error ? (
        <Alert
          theme="danger"
          view="outlined"
          corners="square"
          title="Trace error"
          message={error}
        />
      ) : null}
    </ToolLayout>
  );
}
