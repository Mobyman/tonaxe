import { useEffect, useMemo, useRef, useState } from 'react';

import { Alert, Button, Checkbox, Icon, TextArea, TextInput } from '@gravity-ui/uikit';
import { Play } from '@gravity-ui/icons';
import { Buffer } from 'buffer';

import { CopyButton } from '../components/CopyButton';
import { InlineLinks } from '../components/InlineLinks';
import { ToolLayout } from '../components/ToolLayout';
import { sampleStorageBagId } from '../lib/samples';
import { buildToolUrl } from '../lib/toolLinks';
import { readToolParam, setToolStateUrl } from '../lib/urlState';
import { buildStorageAction } from '../components/inlineActions';

const DEFAULT_TEMPLATE = '{origin}/tonstorage/{bagHex}/{path}';
const DEFAULT_PATH = 'duck.png';

type BagInfo = {
  hex: string;
  base64: string;
  base64Url: string;
};

type ParsedInput = {
  bagCandidate: string;
  detectedPath: string;
  directUrl?: string;
  hint?: string;
};

type FetchResult = {
  url: string;
  responseUrl?: string;
  redirected?: boolean;
  status: number;
  statusText: string;
  contentType: string;
  size: number;
  contentLengthHeader?: string;
  etag?: string;
  lastModified?: string;
  cacheControl?: string;
  contentDisposition?: string;
  server?: string;
  headers?: Record<string, string>;
  headersText?: string;
  sha256?: string;
  elapsedMs?: number;
  text?: string;
  json?: string;
  blobUrl?: string;
  links?: string[];
};

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string) {
  if (hex.length % 2 !== 0) {
    throw new Error('Invalid hex length');
  }
  const normalized = hex.toLowerCase();
  const bytes = new Uint8Array(normalized.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    const offset = i * 2;
    bytes[i] = Number.parseInt(normalized.slice(offset, offset + 2), 16);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array) {
  if (typeof window !== 'undefined' && typeof window.btoa === 'function') {
    let binary = '';
    bytes.forEach((b) => {
      binary += String.fromCharCode(b);
    });
    return window.btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

async function digestSha256(buffer: ArrayBuffer) {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const hash = await crypto.subtle.digest('SHA-256', buffer);
  return bytesToHex(new Uint8Array(hash));
}

function base64ToBytes(input: string) {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  if (typeof window !== 'undefined' && typeof window.atob === 'function') {
    const binary = window.atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

function parseBagInput(raw: string): ParsedInput {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { bagCandidate: '', detectedPath: '' };
  }

  if (trimmed.startsWith('tonstorage://')) {
    const withoutScheme = trimmed.slice('tonstorage://'.length);
    const [bagCandidate, ...pathParts] = withoutScheme.split('/');
    return {
      bagCandidate,
      detectedPath: pathParts.join('/'),
      hint: 'Detected tonstorage:// URL.',
    };
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const url = new URL(trimmed);
      const host = url.hostname;
      if (host.endsWith('.bag')) {
        return {
          bagCandidate: host.slice(0, -4),
          detectedPath: url.pathname.replace(/^\/+/, ''),
          hint: 'Detected .bag URL.',
        };
      }
      return {
        bagCandidate: '',
        detectedPath: '',
        directUrl: trimmed,
        hint: 'Detected direct URL.',
      };
    } catch {
      return { bagCandidate: trimmed, detectedPath: '' };
    }
  }

  if (trimmed.endsWith('.bag')) {
    return {
      bagCandidate: trimmed.slice(0, -4),
      detectedPath: '',
      hint: 'Detected .bag host.',
    };
  }

  return { bagCandidate: trimmed, detectedPath: '' };
}

function normalizeBagId(candidate: string): BagInfo | null {
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const hex = trimmed.toLowerCase();
    const bytes = hexToBytes(hex);
    const base64 = bytesToBase64(bytes);
    const base64Url = base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    return { hex, base64, base64Url };
  }

  if (/^[A-Za-z0-9+/_-]{43,44}={0,2}$/.test(trimmed)) {
    const bytes = base64ToBytes(trimmed);
    if (bytes.length !== 32) return null;
    const hex = bytesToHex(bytes);
    const base64 = bytesToBase64(bytes);
    const base64Url = base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    return { hex, base64, base64Url };
  }

  return null;
}

function buildGatewayUrl(template: string, bag: BagInfo, path: string) {
  if (!template.trim()) return '';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const sanitizedPath = path.trim().replace(/^\/+/, '');
  return template
    .replace(/{origin}/g, origin)
    .replace(/{bagHex}/g, bag.hex)
    .replace(/{bagBase64}/g, bag.base64)
    .replace(/{bagBase64Url}/g, bag.base64Url)
    .replace(/{bag}/g, bag.hex)
    .replace(/{path}/g, sanitizedPath)
    .replace(/\/{2,}/g, '/')
    .replace(':/', '://');
}

function buildDirectUrl(base: string, path: string) {
  if (!base.trim()) return '';
  const trimmedPath = path.trim();
  if (!trimmedPath) return base;
  try {
    return new URL(trimmedPath, base).toString();
  } catch {
    return base;
  }
}

function extractLinks(html: string, baseUrl: string) {
  try {
    const base = new URL(baseUrl);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const links = new Set<string>();
    doc.querySelectorAll('a').forEach((anchor) => {
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#')) return;
      const linkUrl = new URL(href, base);
      if (linkUrl.origin !== base.origin) return;
      const path = linkUrl.pathname.replace(/^\/+/, '');
      if (path) {
        links.add(path + linkUrl.search + linkUrl.hash);
      }
    });
    return Array.from(links.values());
  } catch {
    return [];
  }
}

export function TonStorageTool() {
  const [bagInput, setBagInput] = useState(
    () => readToolParam('ton-storage', 'bag') ?? sampleStorageBagId,
  );
  const [pathInput, setPathInput] = useState(
    () => readToolParam('ton-storage', 'path') ?? DEFAULT_PATH,
  );
  const [templateInput, setTemplateInput] = useState(
    () => readToolParam('ton-storage', 'template') ?? DEFAULT_TEMPLATE,
  );
  const [fallbackIndex, setFallbackIndex] = useState(true);
  const [result, setResult] = useState<FetchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const parsedInput = useMemo(() => parseBagInput(bagInput), [bagInput]);
  const bagInfo = useMemo(
    () => normalizeBagId(parsedInput.bagCandidate),
    [parsedInput.bagCandidate],
  );
  const effectivePath = useMemo(() => {
    const manual = pathInput.trim();
    if (manual) return manual;
    return parsedInput.detectedPath;
  }, [pathInput, parsedInput.detectedPath]);

  const gatewayUrl = useMemo(() => {
    if (parsedInput.directUrl) {
      return buildDirectUrl(parsedInput.directUrl, effectivePath);
    }
    if (!bagInfo) return '';
    return buildGatewayUrl(templateInput, bagInfo, effectivePath);
  }, [bagInfo, templateInput, effectivePath, parsedInput.directUrl]);

  const skipUrlSyncRef = useRef(
    Boolean(
      readToolParam('ton-storage', 'bag') ||
        readToolParam('ton-storage', 'path') ||
        readToolParam('ton-storage', 'template'),
    ),
  );
  const autoLoadRef = useRef(skipUrlSyncRef.current);

  useEffect(() => {
    if (skipUrlSyncRef.current) {
      skipUrlSyncRef.current = false;
      return;
    }
    setToolStateUrl('ton-storage', {
      bag: bagInput.trim(),
      path: pathInput.trim(),
      template: templateInput.trim(),
    });
  }, [bagInput, pathInput, templateInput]);

  useEffect(() => {
    if (!copiedField) return;
    const timer = window.setTimeout(() => setCopiedField(null), 1200);
    return () => window.clearTimeout(timer);
  }, [copiedField]);

  useEffect(() => {
    if (!autoLoadRef.current) return;
    if (isLoading) return;
    if (!bagInput.trim() && !parsedInput.directUrl) return;
    autoLoadRef.current = false;
    handleLoad();
  }, [bagInput, parsedInput.directUrl, isLoading]);

  useEffect(() => {
    return () => {
      if (result?.blobUrl) {
        URL.revokeObjectURL(result.blobUrl);
      }
    };
  }, [result?.blobUrl]);

  const handleCopy = (label: string, value: string | null | undefined) => {
    if (!value) return;
    navigator.clipboard.writeText(value).catch(() => undefined);
    setCopiedField(label);
  };

  const handleLoad = async (overridePath?: string) => {
    if (!bagInfo && !parsedInput.directUrl) {
      setError('Provide a valid TON Storage bag id or direct URL.');
      return;
    }
    if (typeof overridePath === 'string' && overridePath !== pathInput) {
      setPathInput(overridePath);
    }
    const nextPath = (overridePath ?? effectivePath).trim();
    const nextUrl = parsedInput.directUrl
      ? buildDirectUrl(parsedInput.directUrl, nextPath)
      : buildGatewayUrl(templateInput, bagInfo as BagInfo, nextPath);
    if (!nextUrl) {
      setError('Gateway URL template is empty.');
      return;
    }

    setError(null);
    setIsLoading(true);
    try {
      const fetchPayload = async (url: string) => {
        const startedAt =
          typeof performance !== 'undefined' && typeof performance.now === 'function'
            ? performance.now()
            : Date.now();
        const response = await fetch(url);
        const headers: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          headers[key] = value;
        });
        const contentType = response.headers.get('content-type') || '';
        const buffer = await response.arrayBuffer();
        const size = buffer.byteLength;
        const endAt =
          typeof performance !== 'undefined' && typeof performance.now === 'function'
            ? performance.now()
            : Date.now();
        const elapsedMs = Math.round(endAt - startedAt);
        const sha256 = await digestSha256(buffer);
        const isText =
          contentType.startsWith('text/') ||
          contentType.includes('json') ||
          contentType.includes('xml') ||
          contentType.includes('javascript') ||
          contentType.includes('svg');
        let text: string | undefined;
        let json: string | undefined;
        let blobUrl: string | undefined;
        let links: string[] | undefined;

        if (isText) {
          text = new TextDecoder().decode(buffer);
          if (contentType.includes('json')) {
            try {
              json = JSON.stringify(JSON.parse(text), null, 2);
            } catch {
              json = text;
            }
          }
          if (contentType.includes('text/html') || text.trim().startsWith('<!DOCTYPE')) {
            links = extractLinks(text, url);
          }
        } else if (contentType.startsWith('image/')) {
          const blob = new Blob([buffer], { type: contentType });
          blobUrl = URL.createObjectURL(blob);
        }

        return {
          response,
          contentType,
          size,
          text,
          json,
          blobUrl,
          links,
          headers,
          headersText: Object.entries(headers)
            .map(([key, value]) => `${key}: ${value}`)
            .join('\n'),
          sha256: sha256 ?? undefined,
          elapsedMs,
          contentLengthHeader: headers['content-length'],
          etag: headers.etag,
          lastModified: headers['last-modified'],
          cacheControl: headers['cache-control'],
          contentDisposition: headers['content-disposition'],
          server: headers.server,
        };
      };

      let payload = await fetchPayload(nextUrl);
      let finalUrl = nextUrl;

      if (fallbackIndex && payload.response.status >= 400) {
        const shouldFallback = parsedInput.directUrl
          ? (!nextPath && parsedInput.directUrl.endsWith('/'))
          : (!nextPath || nextPath.endsWith('/') || nextPath === '.');
        if (shouldFallback) {
          const fallbackPath = nextPath
            ? `${nextPath.replace(/\/+$/, '')}/index.html`
            : 'index.html';
          const fallbackUrl = parsedInput.directUrl
            ? buildDirectUrl(parsedInput.directUrl, fallbackPath)
            : buildGatewayUrl(templateInput, bagInfo as BagInfo, fallbackPath);
          if (fallbackUrl && fallbackUrl !== nextUrl) {
            const fallbackPayload = await fetchPayload(fallbackUrl);
            if (fallbackPayload.response.status < 400) {
              payload = fallbackPayload;
              finalUrl = fallbackUrl;
              setPathInput(fallbackPath);
            }
          }
        }
      }

      if (result?.blobUrl) {
        URL.revokeObjectURL(result.blobUrl);
      }

      setResult({
        url: finalUrl,
        responseUrl: payload.response.url,
        redirected: payload.response.redirected,
        status: payload.response.status,
        statusText: payload.response.statusText,
        contentType: payload.contentType,
        size: payload.size,
        contentLengthHeader: payload.contentLengthHeader,
        etag: payload.etag,
        lastModified: payload.lastModified,
        cacheControl: payload.cacheControl,
        contentDisposition: payload.contentDisposition,
        server: payload.server,
        headers: payload.headers,
        headersText: payload.headersText,
        sha256: payload.sha256,
        elapsedMs: payload.elapsedMs,
        text: payload.text,
        json: payload.json,
        blobUrl: payload.blobUrl,
        links: payload.links,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch.';
      setError(message);
      setResult(null);
    } finally {
      setIsLoading(false);
    }
  };

  const tonstorageUrl = bagInfo
    ? `tonstorage://${bagInfo.hex}/${effectivePath || ''}`.replace(/\/+$/, '/')
    : '';
  const tonMetaHeaders = result?.headers
    ? Object.entries(result.headers).filter(([key]) =>
        /(ton|bag|storage|torrent|piece|hash|etag)/i.test(key),
      )
    : [];

  const responseMeta = result ? (
    <div className="value-stack">
      <div className="storage-meta-row">
        <span className="control-label">Status</span>
        <span className="mono">
          {result.status} {result.statusText}
        </span>
      </div>
      {result.responseUrl ? (
        <div className="storage-meta-row">
          <span className="control-label">Response URL</span>
          <span className="mono">{result.responseUrl}</span>
        </div>
      ) : null}
      {result.redirected !== undefined ? (
        <div className="storage-meta-row">
          <span className="control-label">Redirected</span>
          <span className="mono">{result.redirected ? 'yes' : 'no'}</span>
        </div>
      ) : null}
      <div className="storage-meta-row">
        <span className="control-label">Content-Type</span>
        <span className="mono">{result.contentType || '—'}</span>
      </div>
      <div className="storage-meta-row">
        <span className="control-label">Size</span>
        <span className="mono">{result.size.toLocaleString()} bytes</span>
      </div>
      {result.contentLengthHeader ? (
        <div className="storage-meta-row">
          <span className="control-label">Content-Length</span>
          <span className="mono">{result.contentLengthHeader}</span>
        </div>
      ) : null}
      {result.sha256 ? (
        <div className="storage-meta-row">
          <span className="control-label">SHA-256</span>
          <span className="mono">{result.sha256}</span>
        </div>
      ) : null}
      {result.etag ? (
        <div className="storage-meta-row">
          <span className="control-label">ETag</span>
          <span className="mono">{result.etag}</span>
        </div>
      ) : null}
      {result.lastModified ? (
        <div className="storage-meta-row">
          <span className="control-label">Last-Modified</span>
          <span className="mono">{result.lastModified}</span>
        </div>
      ) : null}
      {result.contentDisposition ? (
        <div className="storage-meta-row">
          <span className="control-label">Content-Disposition</span>
          <span className="mono">{result.contentDisposition}</span>
        </div>
      ) : null}
      {result.cacheControl ? (
        <div className="storage-meta-row">
          <span className="control-label">Cache-Control</span>
          <span className="mono">{result.cacheControl}</span>
        </div>
      ) : null}
      {result.server ? (
        <div className="storage-meta-row">
          <span className="control-label">Server</span>
          <span className="mono">{result.server}</span>
        </div>
      ) : null}
      {result.elapsedMs !== undefined ? (
        <div className="storage-meta-row">
          <span className="control-label">Elapsed</span>
          <span className="mono">{result.elapsedMs} ms</span>
        </div>
      ) : null}
    </div>
  ) : (
    <div className="panel-hint">No response yet.</div>
  );

  const preview = (() => {
    if (!result) return null;
    if (result.blobUrl) {
      return <img src={result.blobUrl} alt="storage preview" className="storage-preview-media" />;
    }
    const text = result.json ?? result.text;
    if (typeof text === 'string') {
      return (
        <TextArea
          value={text}
          minRows={8}
          className="code-area storage-textarea"
          controlProps={{ spellCheck: false }}
          readOnly
        />
      );
    }
    return (
      <div className="panel-hint">
        Binary response. Use the request link to download.
      </div>
    );
  })();

  const settings = (
    <div className="control-row">
      <div className="control-group">
        <div className="control-label">Gateway URL template</div>
        <TextInput
          value={templateInput}
          onUpdate={setTemplateInput}
          placeholder={DEFAULT_TEMPLATE}
        />
        <div className="control-hint">
          Use &#123;origin&#125;, &#123;bagHex&#125;, &#123;bagBase64Url&#125;, and &#123;path&#125; placeholders.
          <span className="mono"> {DEFAULT_TEMPLATE}</span>
        </div>
        <InlineLinks
          items={[
            {
              label: 'Use tonaxe gateway',
              onClick: () => setTemplateInput('{origin}/tonstorage/{bagHex}/{path}'),
            },
            {
              label: 'Use .bag (base64url)',
              onClick: () => setTemplateInput('http://{bagBase64Url}.bag/{path}'),
            },
            {
              label: 'Use .bag (hex)',
              onClick: () => setTemplateInput('http://{bagHex}.bag/{path}'),
            },
          ]}
        />
      </div>
      <div className="control-group">
        <Checkbox
          checked={fallbackIndex}
          onUpdate={setFallbackIndex}
          content="Fallback to index.html"
          size="m"
        />
        <div className="control-hint">
          If the path is empty and the response is 404, try loading index.html.
        </div>
      </div>
    </div>
  );

  return (
    <ToolLayout
      title="TON Storage debug"
      description="Fetch a file from a TON Storage bag and inspect the response."
      actions={
        <Button view="action" size="m" onClick={() => handleLoad()} loading={isLoading}>
          <Icon data={Play} size={16} />
          Load file
        </Button>
      }
      settings={settings}
      settingsTitle="Gateway settings"
    >
      <div className="panel-grid wide-output">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Bag request</div>
              <div className="panel-hint">Resolve bag id and build request URL.</div>
            </div>
          </div>
          <div className="control-group">
            <div className="control-label">Bag id / tonstorage URL</div>
            <TextInput
              value={bagInput}
              onUpdate={setBagInput}
              placeholder="tonstorage://<bag_id>/path or hex/base64"
            />
            {parsedInput.hint ? <div className="control-hint">{parsedInput.hint}</div> : null}
          </div>
          <div className="control-group">
            <div className="control-label">Path inside bag</div>
            <TextInput
              value={pathInput}
              onUpdate={setPathInput}
              placeholder={parsedInput.detectedPath || DEFAULT_PATH}
            />
            {parsedInput.detectedPath && !pathInput.trim() ? (
              <div className="control-hint">Using detected path from input.</div>
            ) : null}
          </div>
          {parsedInput.directUrl ? (
            <div className="panel-hint">
              Direct URL mode. The tool will fetch the URL as-is without any gateway template.
            </div>
          ) : bagInfo ? (
            <div className="output-stack">
              <div className="output-item">
                <div className="control-label">Bag id (hex)</div>
                <div className="field-row">
                  <TextInput value={bagInfo.hex} readOnly />
                  <CopyButton
                    copied={copiedField === 'hex'}
                    onClick={() => handleCopy('hex', bagInfo.hex)}
                    label="hex"
                  />
                </div>
              </div>
              <div className="output-item">
                <div className="control-label">Bag id (base64)</div>
                <div className="field-row">
                  <TextInput value={bagInfo.base64} readOnly />
                  <CopyButton
                    copied={copiedField === 'base64'}
                    onClick={() => handleCopy('base64', bagInfo.base64)}
                    label="base64"
                  />
                </div>
              </div>
              <div className="output-item">
                <div className="control-label">Bag id (base64url)</div>
                <div className="field-row">
                  <TextInput value={bagInfo.base64Url} readOnly />
                  <CopyButton
                    copied={copiedField === 'base64url'}
                    onClick={() => handleCopy('base64url', bagInfo.base64Url)}
                    label="base64url"
                  />
                </div>
              </div>
              <div className="output-item">
                <div className="control-label">tonstorage:// URL</div>
                <div className="field-row">
                  <TextInput value={tonstorageUrl} readOnly />
                  <CopyButton
                    copied={copiedField === 'tonstorage'}
                    onClick={() => handleCopy('tonstorage', tonstorageUrl)}
                    label="tonstorage url"
                  />
                </div>
              </div>
              <InlineLinks
                items={[
                  buildStorageAction(
                    tonstorageUrl || '',
                    false,
                    'Open tonstorage',
                    !tonstorageUrl,
                  ),
                  buildStorageAction(
                    bagInfo
                      ? buildToolUrl('ton-storage', {
                          bag: bagInfo.hex,
                          path: effectivePath,
                          template: templateInput,
                        })
                      : '',
                    false,
                    'Open in tool',
                    !bagInfo,
                  ),
                ]}
              />
            </div>
          ) : (
            <div className="panel-hint">Enter a valid bag id to continue.</div>
          )}
          <div className="output-item">
            <div className="control-label">Request URL</div>
            <div className="field-row">
              <TextInput value={gatewayUrl || '—'} readOnly />
              <CopyButton
                copied={copiedField === 'request'}
                onClick={() => handleCopy('request', gatewayUrl)}
                label="request url"
                disabled={!gatewayUrl}
              />
            </div>
          </div>
          {error ? (
            <Alert
              theme="danger"
              view="outlined"
              corners="square"
              title="Request failed"
              message={error}
            />
          ) : null}
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Response</div>
              <div className="panel-hint">Headers, preview and links.</div>
            </div>
          </div>
          <div className="output-stack">
            {responseMeta}
            <div className="output-item storage-preview">{preview}</div>
            {tonMetaHeaders.length ? (
              <div className="output-item">
                <div className="control-label">TON metadata (from headers)</div>
                <div className="value-stack">
                  {tonMetaHeaders.map(([key, value]) => (
                    <div key={key} className="storage-meta-row">
                      <span className="control-label">{key}</span>
                      <span className="mono">{value}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {result?.headersText ? (
              <div className="output-item">
                <div className="control-label">Response headers</div>
                <TextArea
                  value={result.headersText}
                  minRows={6}
                  className="code-area storage-textarea"
                  controlProps={{ spellCheck: false }}
                  readOnly
                />
              </div>
            ) : null}
            {result?.links?.length ? (
              <div className="output-item">
                <div className="control-label">Discovered links</div>
                <div className="storage-link-list">
                  {result.links.map((link) => (
                    <button
                      key={link}
                      type="button"
                      className="storage-link-item"
                      onClick={() => handleLoad(link)}
                    >
                      {link}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </ToolLayout>
  );
}
