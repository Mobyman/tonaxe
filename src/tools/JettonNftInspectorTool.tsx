import { useEffect, useMemo, useState } from 'react';

import { Alert, Button, Select, TextArea, TextInput } from '@gravity-ui/uikit';
import { Cell, Dictionary, TupleReader, parseTuple, serializeTuple } from '@ton/core';
import { sha256_sync } from '@ton/crypto';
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

type DnsStep = {
  resolver?: string;
  recordType?: string | null;
  recordTag?: string | null;
  recordAddress?: string | null;
  recordFlags?: number | null;
  recordBoc?: string | null;
  resolvedBits?: string | null;
  remainingBytes?: number | null;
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

type MetadataContent = {
  type: 'offchain' | 'onchain' | 'unknown';
  uri?: string;
  data?: Record<string, string>;
  tag?: number;
};

type JettonMasterInfo = {
  type: 'jetton-master';
  totalSupply: string;
  mintable: boolean;
  admin?: string | null;
  content?: MetadataContent;
  contentBoc?: string;
  walletCodeBoc?: string;
};

type JettonWalletInfo = {
  type: 'jetton-wallet';
  balance: string;
  owner: string;
  jettonMaster: string;
  walletCodeBoc?: string;
};

type NftCollectionInfo = {
  type: 'nft-collection';
  nextItemIndex: string;
  owner?: string | null;
  content?: MetadataContent;
  contentBoc?: string;
};

type NftItemInfo = {
  type: 'nft-item';
  initialized: boolean;
  index: string;
  collection?: string | null;
  owner?: string | null;
  content?: MetadataContent;
  contentBoc?: string;
};

type AssetInfo =
  | JettonMasterInfo
  | JettonWalletInfo
  | NftCollectionInfo
  | NftItemInfo
  | { type: 'unknown' };

const NETWORK_OPTIONS = [
  { value: 'mainnet', content: 'Mainnet' },
  { value: 'testnet', content: 'Testnet' },
  { value: 'custom', content: 'Custom' },
];

const METADATA_KEYS = [
  'name',
  'symbol',
  'description',
  'image',
  'image_data',
  'image_preview',
  'image_url',
  'decimals',
  'amount_style',
  'render_type',
  'content_url',
  'external_url',
  'animation_url',
  'attributes',
  'uri',
  'metadata',
  'title',
  'subtitle',
  'background_color',
];

const METADATA_HASH_MAP = new Map(
  METADATA_KEYS.map((key) => [sha256_sync(key).toString('hex'), key]),
);
const EMPTY_TUPLE_BOC = serializeTuple([])
  .toBoc({ idx: false, crc32: true })
  .toString('base64');

function collectOpcodeNames(txView: TxView) {
  const names: string[] = [];
  if (txView.inMessage?.opcodeName) names.push(txView.inMessage.opcodeName);
  txView.outMessages.forEach((msg) => {
    if (msg.opcodeName) names.push(msg.opcodeName);
  });
  return names;
}

function detectEventBadges(txView: TxView) {
  const names = collectOpcodeNames(txView);
  const badges: string[] = [];
  const add = (label: string) => {
    if (!badges.includes(label)) badges.push(label);
  };

  names.forEach((name) => {
    if (name.includes('JettonTransfer') || name.includes('JettonInternalTransfer')) {
      add('Jetton transfer');
    }
    if (name.includes('JettonNotify')) {
      add('Jetton notify');
    }
    if (name.includes('JettonBurn')) {
      add('Jetton burn');
    }
    if (name.includes('JettonMint')) {
      add('Jetton mint');
    }
    if (name.includes('Jetton')) {
      add('Jetton');
    }
    if (name.includes('NftTransfer')) {
      add('NFT transfer');
    }
    if (name.includes('NftOwnershipAssigned')) {
      add('NFT ownership');
    }
    if (name.includes('Nft')) {
      add('NFT');
    }
    if (name.includes('Sbt')) {
      add('SBT');
    }
  });

  return badges;
}

function looksLikeDns(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes(':')) return false;
  const lower = trimmed.toLowerCase();
  return lower.endsWith('.ton') || lower.endsWith('.t.me');
}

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


function decodeRunMethod(resultBase64: string) {
  const root = Cell.fromBoc(Buffer.from(resultBase64, 'base64'))[0];
  const items = parseTuple(root);
  return new TupleReader(items);
}

function readSnakeFromSlice(slice: ReturnType<Cell['beginParse']>) {
  const chunks: Buffer[] = [];
  let current = slice;
  let guard = 0;
  while (guard < 16) {
    const bytes = Math.floor(current.remainingBits / 8);
    if (bytes > 0) {
      chunks.push(current.loadBuffer(bytes));
    }
    if (current.remainingRefs === 0) {
      break;
    }
    current = current.loadRef().beginParse();
    guard += 1;
  }
  return Buffer.concat(chunks);
}

function readSnake(cell: Cell) {
  return readSnakeFromSlice(cell.beginParse());
}

function parseContentCell(cell: Cell): MetadataContent {
  try {
    const slice = cell.beginParse();
    if (slice.remainingBits < 8) {
      return { type: 'unknown' };
    }
    const tag = slice.loadUint(8);
    if (tag === 0x01) {
      const uri = readSnakeFromSlice(slice).toString('utf8');
      return { type: 'offchain', uri };
    }
    if (tag === 0x00) {
      let dictSource = slice;
      if (slice.remainingBits === 0 && slice.remainingRefs > 0) {
        dictSource = slice.loadRef().beginParse();
      }
      const dict = Dictionary.loadDirect(
        Dictionary.Keys.Buffer(32),
        Dictionary.Values.Cell(),
        dictSource,
      );
      const data: Record<string, string> = {};
      for (const [key, value] of dict) {
        const keyHex = Buffer.from(key).toString('hex');
        const name = METADATA_HASH_MAP.get(keyHex) ?? keyHex;
        const text = readSnake(value).toString('utf8');
        data[name] = text;
      }
      return { type: 'onchain', data };
    }
    return { type: 'unknown', tag };
  } catch {
    return { type: 'unknown' };
  }
}

function summarizeMetadata(content?: MetadataContent) {
  if (!content) return [];
  if (content.type === 'offchain') {
    return [{ label: 'Content URI', value: content.uri ?? '—' }];
  }
  if (content.type === 'onchain') {
    return Object.entries(content.data || {}).map(([label, value]) => ({
      label,
      value,
    }));
  }
  if (content.type === 'unknown') {
    return [{ label: 'Content', value: content.tag ? `Tag 0x${content.tag}` : '—' }];
  }
  return [];
}

function filterMetadataItems(
  items: Array<{ label: string; value: string }>,
  filter: string,
) {
  if (!filter || filter === 'all') return items;
  const key = filter.toLowerCase();
  return items.filter((item) => {
    const label = item.label.toLowerCase();
    if (key === 'name') return label === 'name' || label === 'title';
    if (key === 'symbol') return label === 'symbol';
    if (key === 'image') return label.includes('image') || label.includes('animation');
    if (key === 'links')
      return label.includes('url') || label.includes('uri') || label.includes('link');
    return label.includes(key);
  });
}

export function JettonNftInspectorTool() {
  const [network, setNetwork] = useState<Network>('mainnet');
  const [configText, setConfigText] = useState(sampleLiteClientText);
  const [address, setAddress] = useState(sampleAddress.bounceable);
  const [countText, setCountText] = useState('10');
  const [dnsCategory, setDnsCategory] = useState('wallet');
  const [metadataFilter, setMetadataFilter] = useState('all');
  const [accountState, setAccountState] = useState<AccountStateResponse | null>(null);
  const [assetInfo, setAssetInfo] = useState<AssetInfo>({ type: 'unknown' });
  const [transactions, setTransactions] = useState<TxItem[]>([]);
  const [activeTxIndex, setActiveTxIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolvedAddress, setResolvedAddress] = useState<string | null>(null);
  const [resolvedRaw, setResolvedRaw] = useState<string | null>(null);
  const [resolvedName, setResolvedName] = useState<string | null>(null);
  const [resolvedSteps, setResolvedSteps] = useState<DnsStep[]>([]);
  const [copiedField, setCopiedField] = useState<CopyField | null>(null);

  useEffect(() => {
    setActiveTxIndex(0);
  }, [transactions.length]);

  useEffect(() => {
    setResolvedAddress(null);
    setResolvedRaw(null);
    setResolvedName(null);
    setResolvedSteps([]);
  }, [address]);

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

  const metadataItems = useMemo(
    () => summarizeMetadata('content' in assetInfo ? assetInfo.content : undefined),
    [assetInfo],
  );
  const filteredMetadataItems = useMemo(
    () => filterMetadataItems(metadataItems, metadataFilter),
    [metadataItems, metadataFilter],
  );
  const standardHints = useMemo(() => {
    switch (assetInfo.type) {
      case 'jetton-master':
        return ['Jetton master (get_jetton_data)'];
      case 'jetton-wallet':
        return ['Jetton wallet (get_wallet_data)'];
      case 'nft-collection':
        return ['NFT collection (get_collection_data)'];
      case 'nft-item':
        return ['NFT item (get_nft_data)'];
      default:
        return [];
    }
  }, [assetInfo.type]);

  const bocActions = useMemo(() => {
    const actions: Array<{ label: string; boc: string }> = [];
    if (assetInfo.type === 'jetton-master' || assetInfo.type === 'jetton-wallet') {
      if (assetInfo.walletCodeBoc) {
        actions.push({ label: 'Wallet code BOC', boc: assetInfo.walletCodeBoc });
      }
    }
    if (
      assetInfo.type === 'jetton-master' ||
      assetInfo.type === 'nft-item' ||
      assetInfo.type === 'nft-collection'
    ) {
      if (assetInfo.contentBoc) {
        actions.push({ label: 'Content BOC', boc: assetInfo.contentBoc });
      }
    }
    return actions;
  }, [assetInfo]);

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

  const openAddressTool = () => {
    if (typeof window === 'undefined' || !addressForLinks) return;
    const url = new URL(window.location.href);
    url.searchParams.set('tool', 'address');
    url.searchParams.set('address', addressForLinks);
    window.location.assign(url.toString());
  };

  const openAccountExplorer = () => {
    if (typeof window === 'undefined' || !addressForLinks) return;
    const url = new URL(window.location.href);
    url.searchParams.set('tool', 'account-explorer');
    url.searchParams.set('address', addressForLinks);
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

  const openBocInspector = (boc: string) => {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem('tonaxe-boc', boc);
    const url = new URL(window.location.href);
    url.searchParams.set('tool', 'boc-inspector');
    url.searchParams.set('bocSource', 'session');
    window.location.assign(url.toString());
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

    const json = await res.json();
    if (!res.ok || !json.ok) {
      throw new Error(json.error || 'Lite node request failed.');
    }
    return json.data as Record<string, unknown>;
  };

  const callMethod = async (addressValue: string, methodName: string) => {
    const data = await fetchLite('runMethod', {
      address: addressValue,
      method: methodName,
      params: EMPTY_TUPLE_BOC,
    });
    return data as { exitCode?: number; result?: string | null };
  };

  const decodeJettonMaster = (result: string): JettonMasterInfo => {
    const reader = decodeRunMethod(result);
    const totalSupply = reader.readBigNumber().toString();
    const mintable = reader.readBoolean();
    const admin = reader.readAddressOpt();
    const contentCell = reader.readCell();
    const walletCode = reader.readCell();
    return {
      type: 'jetton-master',
      totalSupply,
      mintable,
      admin: admin ? admin.toString() : null,
      content: parseContentCell(contentCell),
      contentBoc: contentCell.toBoc({ idx: false, crc32: true }).toString('base64'),
      walletCodeBoc: walletCode.toBoc({ idx: false, crc32: true }).toString('base64'),
    };
  };

  const decodeJettonWallet = (result: string): JettonWalletInfo => {
    const reader = decodeRunMethod(result);
    const balance = reader.readBigNumber().toString();
    const owner = reader.readAddress();
    const jetton = reader.readAddress();
    const walletCode = reader.readCell();
    return {
      type: 'jetton-wallet',
      balance,
      owner: owner.toString(),
      jettonMaster: jetton.toString(),
      walletCodeBoc: walletCode.toBoc({ idx: false, crc32: true }).toString('base64'),
    };
  };

  const decodeNftData = (result: string): NftItemInfo => {
    const reader = decodeRunMethod(result);
    const initialized = reader.readBoolean();
    const index = reader.readBigNumber().toString();
    const collection = reader.readAddressOpt();
    const owner = reader.readAddressOpt();
    const contentCell = reader.readCell();
    return {
      type: 'nft-item',
      initialized,
      index,
      collection: collection ? collection.toString() : null,
      owner: owner ? owner.toString() : null,
      content: parseContentCell(contentCell),
      contentBoc: contentCell.toBoc({ idx: false, crc32: true }).toString('base64'),
    };
  };

  const decodeNftCollection = (result: string): NftCollectionInfo => {
    const reader = decodeRunMethod(result);
    const nextItemIndex = reader.readBigNumber().toString();
    const contentCell = reader.readCell();
    const owner = reader.readAddressOpt();
    return {
      type: 'nft-collection',
      nextItemIndex,
      owner: owner ? owner.toString() : null,
      content: parseContentCell(contentCell),
      contentBoc: contentCell.toBoc({ idx: false, crc32: true }).toString('base64'),
    };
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
    setAssetInfo({ type: 'unknown' });
    try {
      let effectiveAddress = trimmed;
      if (useDns) {
        const dnsData = await fetchLite('resolveDns', {
          name: trimmed,
          category: dnsCategory || 'wallet',
        });
        const resolved = typeof dnsData.address === 'string' ? dnsData.address : '';
        if (!resolved) {
          throw new Error(
            `DNS record not found for ${trimmed} (${dnsCategory || 'wallet'}).`,
          );
        }
        effectiveAddress = resolved;
        setResolvedAddress(resolved);
        setResolvedRaw(
          typeof dnsData.rawAddress === 'string' ? dnsData.rawAddress : null,
        );
        setResolvedName(typeof dnsData.name === 'string' ? dnsData.name : trimmed);
        setResolvedSteps(
          Array.isArray(dnsData.steps) ? (dnsData.steps as DnsStep[]) : [],
        );
      } else {
        setResolvedAddress(null);
        setResolvedRaw(null);
        setResolvedName(null);
        setResolvedSteps([]);
      }

      const stateData = (await fetchLite('getAccountStateRaw', {
        address: effectiveAddress,
      })) as AccountStateResponse;
      setAccountState(stateData);

      const methodChecks = [
        {
          name: 'get_jetton_data',
          decode: decodeJettonMaster,
        },
        {
          name: 'get_wallet_data',
          decode: decodeJettonWallet,
        },
        {
          name: 'get_nft_data',
          decode: decodeNftData,
        },
        {
          name: 'get_collection_data',
          decode: decodeNftCollection,
        },
      ];

      let detected: AssetInfo | null = null;
      for (const method of methodChecks) {
        try {
          const res = await callMethod(effectiveAddress, method.name);
          if (res.exitCode === 0 && typeof res.result === 'string') {
            detected = method.decode(res.result);
            break;
          }
        } catch {
          // ignore and keep trying
        }
      }
      setAssetInfo(detected ?? { type: 'unknown' });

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
      const message = err instanceof Error ? err.message : 'Failed to load inspector.';
      setError(message);
      setTransactions([]);
      setAccountState(null);
      setAssetInfo({ type: 'unknown' });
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
      <div className="control-group">
        <div className="control-label">DNS category</div>
        <TextInput
          value={dnsCategory}
          size="m"
          placeholder="wallet"
          onUpdate={setDnsCategory}
        />
        <div className="control-hint">Hashed name used for dnsresolve.</div>
        <InlineLinks
          items={[
            {
              label: 'wallet',
              onClick: () => setDnsCategory('wallet'),
              disabled: dnsCategory === 'wallet',
            },
            {
              label: 'site',
              onClick: () => setDnsCategory('site'),
              disabled: dnsCategory === 'site',
            },
            {
              label: 'resolver',
              onClick: () => setDnsCategory('resolver'),
              disabled: dnsCategory === 'resolver',
            },
            {
              label: 'dns',
              onClick: () => setDnsCategory('dns'),
              disabled: dnsCategory === 'dns',
            },
          ]}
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
      title="Jetton / NFT inspector"
      description="Detect Jetton/NFT contracts, decode metadata, owners, and recent events."
      actions={
        <Button view="action" size="m" onClick={handleLoad} loading={isLoading}>
          Load asset
        </Button>
      }
      settings={settings}
      settingsTitle="Connection settings"
    >
      <div className="panel-grid wide-output">
        <section className="panel account-panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Asset</div>
              <div className="panel-hint">Address + contract type</div>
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
              placeholder="EQ... or anton.ton"
              onUpdate={setAddress}
            />
            {resolvedAddress ? (
              <div className="control-hint">
                <div className="value-stack">
                  <span>
                    Resolved {resolvedName ?? trimmedAddress} →{' '}
                    <TruncateValue
                      value={resolvedAddress}
                      label="Resolved address"
                      mono
                      withCopy
                    />
                    {resolvedRaw ? (
                      <span className="mono"> ({resolvedRaw})</span>
                    ) : null}
                  </span>
                  {resolvedSteps.length ? (
                    <div className="value-stack">
                      {resolvedSteps.map((step, index) => (
                        <div key={`${step.resolver}-${index}`} className="dns-step">
                          <span className="mono">
                            #{index + 1} {step.recordType ?? 'unknown'}
                            {step.recordTag ? ` ${step.recordTag}` : ''}{' '}
                            {step.recordAddress ? `→ ${step.recordAddress}` : ''}{' '}
                            {step.recordFlags !== null && step.recordFlags !== undefined
                              ? `(flags ${step.recordFlags})`
                              : ''}
                          </span>
                          {step.recordBoc ? (
                            <InlineLinks
                              items={[
                                {
                                  label: 'Record BOC',
                                  onClick: () => openBocInspector(step.recordBoc || ''),
                                },
                              ]}
                            />
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : isDnsInput ? (
              <div className="control-hint">
                TON DNS name. Resolve on load (category {dnsCategory || 'wallet'}).
              </div>
            ) : null}
            {addressForLinks ? (
              <InlineLinks
                items={[
                  {
                    label: 'Address tool',
                    href: buildToolUrl('address', { address: addressForLinks }),
                  },
                  {
                    label: 'Account explorer',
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
            <div className="control-hint">Events pulled from lite server.</div>
          </div>

          <div className="summary-grid">
            <div className="summary-item">
              <div className="summary-label">Detected type</div>
              <div className="summary-value">
                {assetInfo.type === 'unknown'
                  ? 'Unknown'
                  : assetInfo.type.replace('-', ' ')}
              </div>
            </div>
            {standardHints.length ? (
              <div className="summary-item">
                <div className="summary-label">Standard</div>
                <div className="summary-value">
                  <div className="value-stack">
                    {standardHints.map((hint) => (
                      <span key={hint}>{hint}</span>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
            {bocActions.length ? (
              <div className="summary-item">
                <div className="summary-label">BOC</div>
                <div className="summary-value">
                  <InlineLinks
                    items={bocActions.map((action) => ({
                      label: action.label.replace(' BOC', ''),
                      onClick: () => openBocInspector(action.boc),
                    }))}
                  />
                </div>
              </div>
            ) : null}
            {assetInfo.type === 'jetton-master' ? (
              <>
                <div className="summary-item">
                  <div className="summary-label">Total supply</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={assetInfo.totalSupply}
                      label="Total supply"
                      mono
                      withCopy
                    />
                  </div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Mintable</div>
                  <div className="summary-value">{assetInfo.mintable ? 'Yes' : 'No'}</div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Admin</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={assetInfo.admin ?? '—'}
                      label="Admin address"
                      mono
                      withCopy
                    />
                  </div>
                </div>
              </>
            ) : null}
            {assetInfo.type === 'jetton-wallet' ? (
              <>
                <div className="summary-item">
                  <div className="summary-label">Balance</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={assetInfo.balance}
                      label="Jetton balance"
                      mono
                      withCopy
                    />
                  </div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Owner</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={assetInfo.owner}
                      label="Owner address"
                      mono
                      withCopy
                    />
                  </div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Jetton master</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={assetInfo.jettonMaster}
                      label="Jetton master"
                      mono
                      withCopy
                    />
                  </div>
                </div>
              </>
            ) : null}
            {assetInfo.type === 'nft-collection' ? (
              <>
                <div className="summary-item">
                  <div className="summary-label">Next item index</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={assetInfo.nextItemIndex}
                      label="Next item index"
                      mono
                      withCopy
                    />
                  </div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Owner</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={assetInfo.owner ?? '—'}
                      label="Owner address"
                      mono
                      withCopy
                    />
                  </div>
                </div>
              </>
            ) : null}
            {assetInfo.type === 'nft-item' ? (
              <>
                <div className="summary-item">
                  <div className="summary-label">Initialized</div>
                  <div className="summary-value">
                    {assetInfo.initialized ? 'Yes' : 'No'}
                  </div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Index</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={assetInfo.index}
                      label="NFT index"
                      mono
                      withCopy
                    />
                  </div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Collection</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={assetInfo.collection ?? '—'}
                      label="Collection address"
                      mono
                      withCopy
                    />
                  </div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Owner</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={assetInfo.owner ?? '—'}
                      label="Owner address"
                      mono
                      withCopy
                    />
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </section>

        <section className="panel account-transactions">
          <div className="panel-header">
            <div>
              <div className="panel-title">Metadata</div>
              <div className="panel-hint">Jetton/NFT content and keys</div>
            </div>
            <div className="account-actions">
              {bocActions.map((action) => (
                <Button
                  key={action.label}
                  view="outlined"
                  size="s"
                  onClick={() => openBocInspector(action.boc)}
                >
                  {action.label}
                </Button>
              ))}
              <Button
                view="outlined"
                size="s"
                onClick={openAccountExplorer}
                disabled={!addressForLinks}
              >
                Open in Account explorer
              </Button>
            </div>
          </div>

          {metadataItems.length ? (
            <>
              <InlineLinks
                className="meta-filters"
                items={[
                  {
                    label: 'All',
                    onClick: () => setMetadataFilter('all'),
                    disabled: metadataFilter === 'all',
                  },
                  {
                    label: 'Name',
                    onClick: () => setMetadataFilter('name'),
                    disabled: metadataFilter === 'name',
                  },
                  {
                    label: 'Symbol',
                    onClick: () => setMetadataFilter('symbol'),
                    disabled: metadataFilter === 'symbol',
                  },
                  {
                    label: 'Image',
                    onClick: () => setMetadataFilter('image'),
                    disabled: metadataFilter === 'image',
                  },
                  {
                    label: 'Links',
                    onClick: () => setMetadataFilter('links'),
                    disabled: metadataFilter === 'links',
                  },
                ]}
              />
              {filteredMetadataItems.length ? (
                <div className="summary-grid">
                  {filteredMetadataItems.map((item) => (
                    <div key={item.label} className="summary-item">
                      <div className="summary-label">{item.label}</div>
                      <div className="summary-value">
                        <TruncateValue
                          value={item.value}
                          label={item.label}
                          mono
                          withCopy
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="panel-hint">No metadata for this filter.</div>
              )}
            </>
          ) : (
            <div className="panel-hint">No metadata decoded yet.</div>
          )}

          {summary.length ? (
            <div className="summary-grid" style={{ marginTop: 12 }}>
              {summary.map((item) => (
                <div key={item.label} className="summary-item">
                  <div className="summary-label">{item.label}</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={item.value}
                      label={item.label}
                      mono
                      withCopy={Boolean(item.copy)}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      </div>

      <section className="panel trace-panel" style={{ marginTop: 16 }}>
        <div className="panel-header">
          <div>
            <div className="panel-title">Recent transactions</div>
            <div className="panel-hint">Lite server getAccountTransactions</div>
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
                {transactions.map((item, index) => {
                  const badges = detectEventBadges(item.txView);
                  return (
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
                      {badges.length ? (
                        <span className="tx-event-badges">
                          {badges.map((badge) => (
                            <span key={badge} className="tx-event-badge">
                              {badge}
                            </span>
                          ))}
                        </span>
                      ) : null}
                    </Button>
                  );
                })}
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

      {error ? (
        <Alert
          theme="danger"
          view="outlined"
          corners="square"
          title="Inspector error"
          message={error}
        />
      ) : null}
    </ToolLayout>
  );
}
