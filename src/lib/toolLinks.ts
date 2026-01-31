import { encodeToolState } from './urlState';

type ToolParams = Record<string, string | undefined>;

export function buildToolUrl(tool: string, params: ToolParams = {}) {
  const packedParams: Record<string, string> = {};
  Object.entries(params).forEach(([key, value]) => {
    if (!value) return;
    packedParams[key] = value;
  });
  const state = encodeToolState(tool, packedParams);
  if (typeof window === 'undefined') {
    return `?state=${state}`;
  }
  const url = new URL(window.location.href);
  url.search = '';
  url.searchParams.set('state', state);
  return url.toString();
}
