import { useEffect, useMemo, useRef, useState } from 'react';

import { Alert, Button, Checkbox, Icon, Select, TextArea, TextInput } from '@gravity-ui/uikit';
import { Play } from '@gravity-ui/icons';
import { Cell, parseTuple, serializeTuple, TupleReader, type Address } from '@ton/core';
import { Buffer } from 'buffer';

import { InlineLinks } from '../components/InlineLinks';
import { ToolLayout } from '../components/ToolLayout';
import { TruncateValue } from '../components/TruncateValue';
import { buildAddressLinks, buildBocAction, buildStorageAction } from '../components/inlineActions';
import { sampleLiteClientText } from '../lib/samples';
import { buildToolUrl } from '../lib/toolLinks';
import { readToolParam } from '../lib/urlState';

const EMPTY_TUPLE_BOC = serializeTuple([])
  .toBoc({ idx: false, crc32: true })
  .toString('base64');

type Network = 'mainnet' | 'testnet' | 'custom';

type DnsCategory =
  | 'wallet'
  | 'site'
  | 'storage'
  | 'dns_next_resolver'
  | 'description'
  | 'links'
  | 'picture';

type DnsStep = {
  resolver: string;
  resolvedBits: string;
  remainingBytes: number;
  recordType: string | null;
  recordTag: string | null;
  recordAddress: string | null;
  recordFlags: number | null;
  recordBoc: string | null;
};

type ParsedDnsRecord =
  | {
      kind: 'wallet';
      address: string | null;
      raw: string | null;
      flags: number | null;
    }
  | {
      kind: 'resolver';
      address: string | null;
    }
  | {
      kind: 'site';
      variant: 'adnl' | 'storage';
      valueHex: string;
      valueBase64: string;
      flags?: number;
    }
  | {
      kind: 'storage';
      valueHex: string;
      valueBase64: string;
    }
  | {
      kind: 'text';
      value: string;
    }
  | {
      kind: 'unknown';
      tag: string;
      error?: string;
    };

type CategoryResult = {
  category: DnsCategory;
  name?: string;
  address?: string | null;
  rawAddress?: string | null;
  steps: DnsStep[];
  record?: ParsedDnsRecord | null;
  error?: string;
};

type OwnerInfo = {
  resolver: string;
  initialized: boolean;
  index: string;
  collection: string | null;
  owner: string | null;
  error?: string;
};

const NETWORK_OPTIONS = [
  { value: 'mainnet', content: 'Mainnet' },
  { value: 'testnet', content: 'Testnet' },
  { value: 'custom', content: 'Custom config' },
];

const CATEGORY_DEFS: Array<{ id: DnsCategory; label: string; hint: string }> = [
  { id: 'wallet', label: 'Wallet', hint: 'dns_smc_address record' },
  { id: 'site', label: 'Site', hint: 'dns_adnl_address or dns_storage_address' },
  { id: 'storage', label: 'Storage', hint: 'dns_storage_address record' },
  { id: 'dns_next_resolver', label: 'Resolver', hint: 'dns_next_resolver record' },
  { id: 'description', label: 'Description', hint: 'dns_text record' },
  { id: 'links', label: 'Links', hint: 'dns_text record' },
  { id: 'picture', label: 'Picture', hint: 'dns_text or dns_storage_address' },
];

function decodeRunMethod(resultBase64: string) {
  const root = Cell.fromBoc(Buffer.from(resultBase64, 'base64'))[0];
  const items = parseTuple(root);
  return new TupleReader(items);
}

function formatAddress(value: Address | null) {
  if (!value) return { friendly: null, raw: null };
  return {
    friendly: value.toString({ bounceable: true, urlSafe: true }),
    raw: value.toRawString(),
  };
}

function readTextChunks(slice: ReturnType<Cell['beginParse']>, count: number): string[] {
  if (count <= 0) return [];
  const len = slice.loadUint(8);
  const data = slice.loadBuffer(len);
  const value = data.toString('utf8');
  if (count === 1) {
    return [value];
  }
  const ref = slice.loadRef().beginParse();
  return [value, ...readTextChunks(ref, count - 1)];
}

function parseDnsRecordBoc(bocBase64: string, category?: DnsCategory): ParsedDnsRecord {
  try {
    const cell = Cell.fromBoc(Buffer.from(bocBase64, 'base64'))[0];
    const slice = cell.beginParse();
    if (slice.remainingBits < 16) {
      return { kind: 'unknown', tag: '0x0000', error: 'Record has no tag' };
    }
    const tag = slice.loadUint(16);
    if (tag === 0x9fd3) {
      const address = slice.loadAddress();
      const flags = slice.remainingBits >= 8 ? slice.loadUint(8) : 0;
      const formatted = formatAddress(address);
      return {
        kind: 'wallet',
        address: formatted.friendly,
        raw: formatted.raw,
        flags,
      };
    }
    if (tag === 0xba93) {
      const address = slice.loadAddress();
      const formatted = formatAddress(address);
      return { kind: 'resolver', address: formatted.friendly };
    }
    if (tag === 0xad01) {
      const adnl = slice.loadBuffer(32);
      const flags = slice.remainingBits >= 8 ? slice.loadUint(8) : 0;
      return {
        kind: 'site',
        variant: 'adnl',
        valueHex: adnl.toString('hex'),
        valueBase64: adnl.toString('base64'),
        flags,
      };
    }
    if (tag === 0x7473) {
      const bagId = slice.loadBuffer(32);
      if (category === 'site') {
        return {
          kind: 'site',
          variant: 'storage',
          valueHex: bagId.toString('hex'),
          valueBase64: bagId.toString('base64'),
        };
      }
      return {
        kind: 'storage',
        valueHex: bagId.toString('hex'),
        valueBase64: bagId.toString('base64'),
      };
    }
    if (tag === 0x1eda) {
      const chunks = slice.loadUint(8);
      const parts = readTextChunks(slice, chunks);
      return {
        kind: 'text',
        value: parts.join(''),
      };
    }
    return { kind: 'unknown', tag: `0x${tag.toString(16)}` };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to parse record.';
    return { kind: 'unknown', tag: 'invalid', error: message };
  }
}

function pickRecordBoc(steps: DnsStep[]) {
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    if (steps[i].recordBoc) return steps[i].recordBoc;
  }
  return null;
}

function categoryLabel(category: DnsCategory) {
  return CATEGORY_DEFS.find((item) => item.id === category)?.label ?? category;
}

export function DnsTool() {
  const [domain, setDomain] = useState('');
  const [network, setNetwork] = useState<Network>('mainnet');
  const [configText, setConfigText] = useState(sampleLiteClientText);
  const [categories, setCategories] = useState<DnsCategory[]>([
    'wallet',
    'site',
    'dns_next_resolver',
  ]);
  const [checkOwner, setCheckOwner] = useState(true);
  const [results, setResults] = useState<CategoryResult[]>([]);
  const [ownerInfo, setOwnerInfo] = useState<OwnerInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const autoResolveRef = useRef(false);
  const expectedDomainRef = useRef<string | null>(null);

  const toggleCategory = (id: DnsCategory, checked: boolean) => {
    setCategories((prev) => {
      if (checked) {
        return prev.includes(id) ? prev : [...prev, id];
      }
      return prev.filter((value) => value !== id);
    });
  };

  useEffect(() => {
    const value = readToolParam('ton-dns', 'domain') ?? readToolParam('ton-dns', 'dns');
    if (value) {
      setDomain(value);
      expectedDomainRef.current = value;
      autoResolveRef.current = true;
    }
  }, []);

  const selectedCategories = useMemo(() => {
    const active = new Set(categories);
    return CATEGORY_DEFS.filter((item) => active.has(item.id));
  }, [categories]);

  useEffect(() => {
    if (!autoResolveRef.current) return;
    if (!domain.trim()) return;
    if (isLoading) return;
    if (
      expectedDomainRef.current &&
      domain.trim() !== expectedDomainRef.current.trim()
    ) {
      return;
    }
    autoResolveRef.current = false;
    handleResolve();
  }, [domain, selectedCategories, checkOwner, network, isLoading]);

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

  const openBocInspector = (boc: string) => {
    if (typeof window === 'undefined') return;
    window.sessionStorage.setItem('tonaxe-boc', boc);
    window.location.assign(buildToolUrl('boc-inspector', { bocSource: 'session' }));
  };

  const handleResolve = async () => {
    const trimmed = domain.trim();
    if (!trimmed) {
      setError('Enter a DNS name.');
      return;
    }
    if (selectedCategories.length === 0) {
      setError('Select at least one record category.');
      return;
    }

    setIsLoading(true);
    setError(null);
    setResults([]);
    setOwnerInfo(null);

    const nextResults: CategoryResult[] = [];

    try {
      for (const category of selectedCategories) {
        try {
          const data = await fetchLite('resolveDns', {
            name: trimmed,
            category: category.id,
          });
          const steps = Array.isArray(data.steps) ? (data.steps as DnsStep[]) : [];
          const recordBoc = pickRecordBoc(steps);
          nextResults.push({
            category: category.id,
            name: typeof data.name === 'string' ? data.name : undefined,
            address: typeof data.address === 'string' ? data.address : null,
            rawAddress: typeof data.rawAddress === 'string' ? data.rawAddress : null,
            steps,
            record: recordBoc ? parseDnsRecordBoc(recordBoc, category.id) : null,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : 'DNS resolve failed.';
          nextResults.push({
            category: category.id,
            steps: [],
            error: message,
          });
        }
      }

      setResults(nextResults);

      if (checkOwner) {
        const ownerSource =
          nextResults.find((item) => item.category === 'wallet' && item.steps.length > 0) ||
          nextResults.find((item) => item.steps.length > 0) ||
          null;
        const resolver = ownerSource?.steps.at(-1)?.resolver ?? null;
        if (resolver) {
          try {
            const data = await fetchLite('runMethod', {
              address: resolver,
              method: 'get_nft_data',
              params: EMPTY_TUPLE_BOC,
            });
            const exitCode = typeof data.exitCode === 'number' ? data.exitCode : null;
            const result = typeof data.result === 'string' ? data.result : null;
            if (exitCode !== 0 || !result) {
              throw new Error('get_nft_data failed.');
            }
            const reader = decodeRunMethod(result);
            const initialized = reader.readBoolean();
            const index = reader.readBigNumber().toString();
            const collection = reader.readAddressOpt();
            const owner = reader.readAddressOpt();
            reader.readCell();

            setOwnerInfo({
              resolver,
              initialized,
              index,
              collection: collection ? collection.toString() : null,
              owner: owner ? owner.toString() : null,
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : 'Owner check failed.';
            setOwnerInfo({
              resolver,
              initialized: false,
              index: '0',
              collection: null,
              owner: null,
              error: message,
            });
          }
        } else {
          setOwnerInfo({
            resolver: '',
            initialized: false,
            index: '0',
            collection: null,
            owner: null,
            error: 'Resolver address not found in DNS steps.',
          });
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'DNS resolve failed.';
      setError(message);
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
      title="TON DNS"
      description="Resolve TON DNS records and verify domain ownership."
      actions={
        <Button view="action" size="m" onClick={handleResolve} loading={isLoading}>
          <Icon data={Play} size={16} />
          Resolve
        </Button>
      }
      settings={settings}
      settingsTitle="Connection settings"
    >
      <div className="panel-grid wide-output">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Query</div>
              <div className="panel-hint">Resolve DNS records for a name</div>
            </div>
          </div>
          <div className="control-group">
            <div className="control-label">DNS name</div>
            <TextInput
              value={domain}
              size="m"
              placeholder="example.ton"
              onUpdate={setDomain}
            />
            <div className="control-hint">Use .ton or other TON DNS zones.</div>
          </div>
          <div className="control-row triple">
            {CATEGORY_DEFS.slice(0, 3).map((item) => (
              <div key={item.id} className="control-group">
                <Checkbox
                  checked={categories.includes(item.id)}
                  onUpdate={(checked) => toggleCategory(item.id, checked)}
                  content={item.label}
                  size="m"
                />
                <div className="control-hint">{item.hint}</div>
              </div>
            ))}
          </div>
          <div className="control-row triple">
            {CATEGORY_DEFS.slice(3, 6).map((item) => (
              <div key={item.id} className="control-group">
                <Checkbox
                  checked={categories.includes(item.id)}
                  onUpdate={(checked) => toggleCategory(item.id, checked)}
                  content={item.label}
                  size="m"
                />
                <div className="control-hint">{item.hint}</div>
              </div>
            ))}
          </div>
          <div className="control-row">
            <div className="control-group">
              <Checkbox
                checked={categories.includes(CATEGORY_DEFS[6].id)}
                onUpdate={(checked) => toggleCategory(CATEGORY_DEFS[6].id, checked)}
                content={CATEGORY_DEFS[6].label}
                size="m"
              />
              <div className="control-hint">{CATEGORY_DEFS[6].hint}</div>
            </div>
            <div className="control-group">
              <Checkbox
                checked={checkOwner}
                onUpdate={setCheckOwner}
                content="Check owner (get_nft_data)"
                size="m"
              />
              <div className="control-hint">Uses last resolver from DNS steps.</div>
            </div>
          </div>
          {error ? (
            <Alert
              theme="danger"
              view="outlined"
              corners="square"
              title="Resolve failed"
              message={error}
            />
          ) : null}
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Records</div>
              <div className="panel-hint">Parsed DNS record values by category</div>
            </div>
          </div>
          <div className="output-stack">
            {results.length === 0 ? (
              <div className="panel-hint">No records resolved yet.</div>
            ) : (
              results.map((result) => {
                const steps = result.steps ?? [];
                const recordBoc = pickRecordBoc(steps);
                const label = categoryLabel(result.category);
                const storageBagId =
                  result.record?.kind === 'storage'
                    ? result.record.valueHex
                    : result.record?.kind === 'site' && result.record.variant === 'storage'
                      ? result.record.valueHex
                      : null;
                return (
                  <div key={result.category} className="output-item">
                    <div className="panel-header compact">
                      <div>
                        <div className="panel-title">{label}</div>
                        <div className="panel-hint">{CATEGORY_DEFS.find((item) => item.id === result.category)?.hint}</div>
                      </div>
                      {recordBoc ? (
                        <InlineLinks
                          items={[
                            buildBocAction(() => openBocInspector(recordBoc)),
                          ]}
                        />
                      ) : null}
                    </div>
                    {result.error ? (
                      <Alert
                        theme="danger"
                        view="outlined"
                        corners="square"
                        title="Resolve failed"
                        message={result.error}
                      />
                    ) : result.record ? (
                      <>
                        <div className="summary-grid">
                          {result.record.kind === 'wallet' ? (
                            <>
                              <div className="summary-item">
                                <div className="summary-label">Address</div>
                                <div className="summary-value">
                                  <TruncateValue
                                    value={result.record.address}
                                    label="Wallet address"
                                    mono
                                    withCopy
                                  />
                                  {result.record.raw ? (
                                    <div className="mono">{result.record.raw}</div>
                                  ) : null}
                                </div>
                              </div>
                              <div className="summary-item">
                                <div className="summary-label">Flags</div>
                                <div className="summary-value">
                                  {result.record.flags ?? '—'}
                                </div>
                              </div>
                            </>
                          ) : null}
                          {result.record.kind === 'resolver' ? (
                            <div className="summary-item">
                              <div className="summary-label">Resolver</div>
                              <div className="summary-value">
                                <TruncateValue
                                  value={result.record.address}
                                  label="Resolver address"
                                  mono
                                  withCopy
                                />
                              </div>
                            </div>
                          ) : null}
                          {result.record.kind === 'site' ? (
                            <>
                              <div className="summary-item">
                                <div className="summary-label">Site record</div>
                                <div className="summary-value">
                                  {result.record.variant}
                                </div>
                              </div>
                              <div className="summary-item">
                                <div className="summary-label">Value (hex)</div>
                                <div className="summary-value mono">
                                  {result.record.valueHex}
                                </div>
                              </div>
                              <div className="summary-item">
                                <div className="summary-label">Value (base64)</div>
                                <div className="summary-value mono">
                                  {result.record.valueBase64}
                                </div>
                              </div>
                              {typeof result.record.flags === 'number' ? (
                                <div className="summary-item">
                                  <div className="summary-label">Flags</div>
                                  <div className="summary-value">{result.record.flags}</div>
                                </div>
                              ) : null}
                            </>
                          ) : null}
                          {result.record.kind === 'storage' ? (
                            <>
                              <div className="summary-item">
                                <div className="summary-label">Storage bag id (hex)</div>
                                <div className="summary-value mono">
                                  {result.record.valueHex}
                                </div>
                              </div>
                              <div className="summary-item">
                                <div className="summary-label">Storage bag id (base64)</div>
                                <div className="summary-value mono">
                                  {result.record.valueBase64}
                                </div>
                              </div>
                            </>
                          ) : null}
                          {result.record.kind === 'text' ? (
                            <div className="summary-item">
                              <div className="summary-label">Text</div>
                              <div className="summary-value">
                                <TextArea
                                  value={result.record.value}
                                  minRows={3}
                                  className="code-area"
                                  controlProps={{ spellCheck: false }}
                                  readOnly
                                />
                              </div>
                            </div>
                          ) : null}
                          {result.record.kind === 'unknown' ? (
                            <div className="summary-item">
                              <div className="summary-label">Record tag</div>
                              <div className="summary-value">{result.record.tag}</div>
                              {result.record.error ? (
                                <div className="panel-hint">{result.record.error}</div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                        {result.record.kind === 'wallet' && result.record.address ? (
                          <InlineLinks items={buildAddressLinks(result.record.address)} />
                        ) : null}
                        {storageBagId ? (
                          <InlineLinks
                            items={[
                              buildStorageAction(
                                buildToolUrl('ton-storage', {
                                  bag: storageBagId,
                                  template: '{origin}/tonstorage/{bagHex}/{path}',
                                }),
                                true,
                                'Storage debug',
                              ),
                            ]}
                          />
                        ) : null}
                      </>
                    ) : (
                      <div className="panel-hint">No record returned.</div>
                    )}
                    {steps.length ? (
                      <div className="value-stack">
                        {steps.map((step, index) => (
                          <div key={`${result.category}-${step.resolver}-${index}`} className="dns-step">
                            <div className="dns-step-row mono">
                              #{index + 1} {step.recordType ?? 'unknown'}
                              {step.recordTag ? ` ${step.recordTag}` : ''}
                              {step.recordFlags !== null && step.recordFlags !== undefined
                                ? ` (flags ${step.recordFlags})`
                                : ''}
                            </div>
                            {step.recordAddress ? (
                              <div className="dns-step-row">
                                <span className="mono">→</span>
                                <TruncateValue
                                  value={step.recordAddress}
                                  label="resolver address"
                                  mono
                                  withCopy
                                />
                                <InlineLinks items={buildAddressLinks(step.recordAddress)} />
                              </div>
                            ) : null}
                            {step.recordBoc ? (
                              <InlineLinks
                                items={[
                                  buildBocAction(() => openBocInspector(step.recordBoc || '')),
                                ]}
                              />
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Owner</div>
              <div className="panel-hint">NFT owner info (best effort)</div>
            </div>
          </div>
          {ownerInfo ? (
            ownerInfo.error ? (
              <Alert
                theme="warning"
                view="outlined"
                corners="square"
                title="Owner check unavailable"
                message={ownerInfo.error}
              />
            ) : (
              <div className="summary-grid">
                <div className="summary-item">
                  <div className="summary-label">Resolver address</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={ownerInfo.resolver}
                      label="Resolver address"
                      mono
                      withCopy
                    />
                  </div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Initialized</div>
                  <div className="summary-value">{ownerInfo.initialized ? 'yes' : 'no'}</div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">NFT index</div>
                  <div className="summary-value">{ownerInfo.index}</div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Collection</div>
                  <div className="summary-value">
                    <TruncateValue
                      value={ownerInfo.collection}
                      label="Collection"
                      mono
                      withCopy
                    />
                  </div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Owner</div>
                  <div className="summary-value">
                    <TruncateValue value={ownerInfo.owner} label="Owner" mono withCopy />
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="panel-hint">Owner check not requested.</div>
          )}
        </section>
      </div>
    </ToolLayout>
  );
}
