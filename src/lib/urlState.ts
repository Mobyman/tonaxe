export type PackedToolState = {
  tool: string;
  params: Record<string, string>;
};

function toBase64Url(value: string) {
  const encoded =
    typeof window !== 'undefined' && typeof window.btoa === 'function'
      ? window.btoa(unescape(encodeURIComponent(value)))
      : Buffer.from(value, 'utf-8').toString('base64');
  return encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value: string) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const decoded =
    typeof window !== 'undefined' && typeof window.atob === 'function'
      ? decodeURIComponent(escape(window.atob(padded)))
      : Buffer.from(padded, 'base64').toString('utf-8');
  return decoded;
}

export function encodeToolState(tool: string, params: Record<string, string>) {
  return toBase64Url(JSON.stringify({ tool, params }));
}

export function decodeToolState(raw: string | null): PackedToolState | null {
  if (!raw) return null;
  try {
    const decoded = fromBase64Url(raw);
    const parsed = JSON.parse(decoded) as PackedToolState;
    if (!parsed || typeof parsed.tool !== 'string' || typeof parsed.params !== 'object') {
      return null;
    }
    return {
      tool: parsed.tool,
      params: parsed.params ?? {},
    };
  } catch {
    return null;
  }
}

export function getPackedState(search = typeof window === 'undefined' ? '' : window.location.search) {
  if (!search) return null;
  const params = new URLSearchParams(search);
  return decodeToolState(params.get('state'));
}

export function getPackedParams(tool: string, search?: string) {
  const packed = getPackedState(search);
  if (!packed || packed.tool !== tool) return null;
  return packed.params ?? {};
}

export function readToolParam(tool: string, key: string, options?: { prefix?: string }) {
  if (typeof window === 'undefined') return null;
  const packed = getPackedParams(tool);
  if (packed && key in packed) return packed[key] ?? null;
  const params = new URLSearchParams(window.location.search);
  if (options?.prefix) {
    return params.get(`${options.prefix}${key}`);
  }
  return params.get(key);
}

export function readToolParams(tool: string, options?: { prefix?: string }) {
  if (typeof window === 'undefined') return {} as Record<string, string>;
  const packed = getPackedParams(tool);
  if (packed) return packed;
  const params = new URLSearchParams(window.location.search);
  const prefix = options?.prefix;
  if (!prefix) return Object.fromEntries(params.entries());
  const out: Record<string, string> = {};
  params.forEach((value, key) => {
    if (key.startsWith(prefix)) {
      out[key.slice(prefix.length)] = value;
    }
  });
  return out;
}

export function setToolStateUrl(tool: string, params: Record<string, string>, options: { push?: boolean } = {}) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.search = '';
  url.searchParams.set('state', encodeToolState(tool, params));
  if (options.push) {
    window.history.pushState({}, '', url);
  } else {
    window.history.replaceState({}, '', url);
  }
}
