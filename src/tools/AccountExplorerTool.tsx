import { useEffect, useMemo, useRef, useState } from 'react';

import { Alert, Button, Select, TextArea, TextInput } from '@gravity-ui/uikit';
import { Buffer } from 'buffer';

import { CopyButton } from '../components/CopyButton';
import { InlineLinks } from '../components/InlineLinks';
import { ToolLayout } from '../components/ToolLayout';
import { TransactionPreview } from '../components/TransactionPreview';
import { TruncateValue } from '../components/TruncateValue';
import { sampleAddress, sampleLiteClientText } from '../lib/samples';
import { buildToolUrl } from '../lib/toolLinks';
import { type TxView } from '../lib/tx';
import { parseTransactionList as parseTransactionListFromBoc } from '../lib/txParser';

type Network = 'mainnet' | 'testnet' | 'custom';

type TxItem = {
  index: number;
  boc: string;
  txView: TxView;
};

type CopyField = 'address' | 'tx-boc';

type AccountStateResponse = {
  balance?: { coins?: string };
  lastTx?: { lt?: string; hash?: string } | null;
  state?: {
    storage?: {
      lastTransLt?: string;
      balance?: { coins?: string };
      state?: { type?: string };
    };
  };
  block?: { seqno?: number; workchain?: number; shard?: string };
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

function looksLikeDns(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes(':')) return false;
  const lower = trimmed.toLowerCase();
  return lower.endsWith('.ton') || lower.endsWith('.t.me');
}


export function AccountExplorerTool() {
  const [network, setNetwork] = useState<Network>('mainnet');
  const [configText, setConfigText] = useState(sampleLiteClientText);
  const [address, setAddress] = useState(sampleAddress.bounceable);
  const [countText, setCountText] = useState('10');
  const [accountState, setAccountState] = useState<AccountStateResponse | null>(null);
  const [transactions, setTransactions] = useState<TxItem[]>([]);
  const [activeTxIndex, setActiveTxIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolvedAddress, setResolvedAddress] = useState<string | null>(null);
  const [resolvedRaw, setResolvedRaw] = useState<string | null>(null);
  const [resolvedName, setResolvedName] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);
  const [highlightHash, setHighlightHash] = useState<string | null>(null);
  const [highlightLt, setHighlightLt] = useState<string | null>(null);
  const autoLoadRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlAddress = params.get('address');
    if (urlAddress) setAddress(urlAddress);
    const txHash = normalizeHash(params.get('txHash'));
    if (txHash) setHighlightHash(txHash.toLowerCase());
    const txLt = params.get('txLt');
    if (txLt) setHighlightLt(txLt);
    if (urlAddress) autoLoadRef.current = true;
  }, []);

  useEffect(() => {
    setActiveTxIndex(0);
  }, [transactions.length]);

  useEffect(() => {
    if (!transactions.length) return;
    if (!highlightHash && !highlightLt) return;
    const index = transactions.findIndex((item) => {
      if (highlightHash && item.txView.hashHex.toLowerCase() === highlightHash) {
        return true;
      }
      if (highlightLt && item.txView.lt === highlightLt) {
        return true;
      }
      return false;
    });
    if (index >= 0) {
      setActiveTxIndex(index);
    }
  }, [transactions, highlightHash, highlightLt]);

  useEffect(() => {
    setResolvedAddress(null);
    setResolvedRaw(null);
    setResolvedName(null);
  }, [address]);

  useEffect(() => {
    if (!autoLoadRef.current) return;
    if (!address.trim()) return;
    if (isLoading) return;
    autoLoadRef.current = false;
    handleLoad();
  }, [address, network, countText, isLoading]);

  const activeTx = transactions[activeTxIndex];
  const trimmedAddress = address.trim();
  const isDnsInput = looksLikeDns(trimmedAddress);
  const addressForLinks = resolvedAddress ?? (isDnsInput ? '' : trimmedAddress);
  const copyAddressValue = resolvedAddress ?? trimmedAddress;

  const summary = useMemo(() => {
    if (!accountState) return [];
    const balance =
      accountState.balance?.coins ?? accountState.state?.storage?.balance?.coins;
    const lastTx = accountState.lastTx;
    return [
      { label: 'Balance', value: balance ?? '—' },
      { label: 'Status', value: accountState.state?.storage?.state?.type ?? '—' },
      { label: 'Last tx lt', value: lastTx?.lt ?? '—' },
      { label: 'Last tx hash', value: lastTx?.hash ?? '—', copy: true },
      {
        label: 'Block',
        value: accountState.block
          ? `${accountState.block.workchain ?? '—'}:${accountState.block.shard ?? '—'} #${accountState.block.seqno ?? '—'}`
          : '—',
      },
    ];
  }, [accountState]);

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
    const url = new URL(window.location.href);
    url.searchParams.set('tool', 'boc-inspector');
    url.searchParams.set('bocSource', 'session');
    window.location.assign(url.toString());
  };

  const openTxTrace = (boc: string) => {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem('tonaxe-trace', boc);
    const url = new URL(window.location.href);
    url.searchParams.set('tool', 'tx-trace');
    url.searchParams.set('traceSource', 'session');
    window.location.assign(url.toString());
  };

  const openAddressTool = () => {
    if (typeof window === 'undefined' || !addressForLinks) return;
    const url = new URL(window.location.href);
    url.searchParams.set('tool', 'address');
    url.searchParams.set('address', addressForLinks);
    window.location.assign(url.toString());
  };

  const lastTxBoc = useMemo(() => {
    const lastTx = accountState?.lastTx;
    if (!lastTx?.hash) return null;
    const normalized = normalizeHash(lastTx.hash);
    if (!normalized) return null;
    const match = transactions.find(
      (item) => item.txView.hashHex.toLowerCase() === normalized.toLowerCase(),
    );
    return match?.boc ?? null;
  }, [accountState, transactions]);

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

    const json = await res.json();
    if (!res.ok || !json.ok) {
      throw new Error(json.error || 'Lite node request failed.');
    }
    return json.data as Record<string, unknown>;
  };

  const handleLoad = async () => {
    const trimmed = address.trim();
    if (!trimmed) {
      setError('Enter an address.');
      return;
    }

    const useDns = looksLikeDns(trimmed);
    let count = Number.parseInt(countText, 10);
    if (!Number.isFinite(count) || count <= 0) {
      count = 10;
    }

    setIsLoading(true);
    setError(null);
    try {
      let effectiveAddress = trimmed;
      if (useDns) {
        const dnsData = await fetchLite('resolveDns', { name: trimmed });
        const resolved = typeof dnsData.address === 'string' ? dnsData.address : '';
        if (!resolved) {
          throw new Error(`DNS record not found for ${trimmed}.`);
        }
        effectiveAddress = resolved;
        setResolvedAddress(resolved);
        setResolvedRaw(
          typeof dnsData.rawAddress === 'string' ? dnsData.rawAddress : null,
        );
        setResolvedName(typeof dnsData.name === 'string' ? dnsData.name : trimmed);
      } else {
        setResolvedAddress(null);
        setResolvedRaw(null);
        setResolvedName(null);
      }

      const stateData = (await fetchLite('getAccountStateRaw', {
        address: effectiveAddress,
      })) as AccountStateResponse;
      setAccountState(stateData);

      const lastTx = stateData.lastTx;
      if (!lastTx?.lt || !lastTx?.hash) {
        setTransactions([]);
        setIsLoading(false);
        return;
      }

      const hash = normalizeHash(lastTx.hash);
      if (!hash) {
        throw new Error('Unable to parse last transaction hash.');
      }

      const seen = new Set<string>();
      const all: TxItem[] = [];
      let nextLt = lastTx.lt;
      let nextHash = hash;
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

        const batch = parseTransactionListFromBoc(txBoc);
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
      const message = err instanceof Error ? err.message : 'Failed to load account.';
      setError(message);
      setTransactions([]);
    } finally {
      setIsLoading(false);
    }
  };

  const settings = (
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
    </div>
  );

  return (
    <ToolLayout
      title="Account explorer"
      description="Inspect account state and recent transactions via lite server."
      actions={
        <Button view="action" size="m" onClick={handleLoad} loading={isLoading}>
          Load account
        </Button>
      }
      settings={settings}
      settingsTitle="Connection settings"
    >
      <div className="panel-grid wide-output">
        <section className="panel account-panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Account</div>
              <div className="panel-hint">Lite server account state</div>
            </div>
            <div className="account-actions">
              <CopyButton
                copied={copiedField === 'address'}
                onClick={() => handleCopy('address', copyAddressValue)}
                disabled={!copyAddressValue}
                label="address"
              />
              <Button
                view="outlined"
                size="s"
                onClick={openAddressTool}
                disabled={!addressForLinks}
              >
                Open in Address tools
              </Button>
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
              <InlineLinks
                items={[
                  {
                    label: 'Address tool',
                    href: buildToolUrl('address', { address: addressForLinks }),
                  },
                  {
                    label: 'Account link',
                    href: buildToolUrl('account-explorer', {
                      address: addressForLinks,
                    }),
                  },
                ]}
              />
            ) : null}
          </div>
          <div className="control-group">
            <div className="control-label">Transaction count</div>
            <TextInput
              value={countText}
              size="m"
              placeholder="10"
              onUpdate={setCountText}
            />
            <div className="control-hint">Starting from last transaction.</div>
          </div>
          {summary.length ? (
            <div className="summary-grid">
              {summary.map((item) => (
                <div key={item.label} className="summary-item">
                  <div className="summary-label">{item.label}</div>
                  <div className="summary-value">
                    <div className="value-stack">
                      <TruncateValue
                        value={item.value}
                        label={item.label}
                        mono
                        withCopy={Boolean(item.copy)}
                      />
                      {item.label === 'Last tx lt' || item.label === 'Last tx hash' ? (
                        <InlineLinks
                          items={[
                            {
                              label: 'Trace',
                              onClick: () => {
                                if (lastTxBoc) openTxTrace(lastTxBoc);
                              },
                              disabled: !lastTxBoc,
                            },
                            {
                              label: 'BOC',
                              onClick: () => {
                                if (lastTxBoc) openBocInspector(lastTxBoc);
                              },
                              disabled: !lastTxBoc,
                            },
                          ]}
                        />
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="panel-hint">Load an account to see summary.</div>
          )}
        </section>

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
                <Button view="outlined" size="s" onClick={() => openTxTrace(activeTx.boc)}>
                  Open in Tx trace
                </Button>
                <Button
                  view="outlined"
                  size="s"
                  onClick={() => openBocInspector(activeTx.boc)}
                >
                  Open in BOC inspector
                </Button>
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
                {activeTx ? <TransactionPreview txView={activeTx.txView} /> : null}
              </div>
            </div>
          ) : (
            <div className="panel-hint">No transactions loaded.</div>
          )}
        </section>
      </div>

      {error ? (
        <Alert
          theme="danger"
          view="outlined"
          corners="square"
          title="Account explorer error"
          message={error}
        />
      ) : null}
    </ToolLayout>
  );
}
