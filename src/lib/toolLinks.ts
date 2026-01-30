type ToolParams = Record<string, string | undefined>;

export function buildToolUrl(tool: string, params: ToolParams = {}) {
  const searchParams = new URLSearchParams();
  searchParams.set('tool', tool);
  Object.entries(params).forEach(([key, value]) => {
    if (!value) return;
    searchParams.set(key, value);
  });
  if (typeof window === 'undefined') {
    return `?${searchParams.toString()}`;
  }
  const url = new URL(window.location.href);
  url.searchParams.forEach((_, key) => {
    if (key !== 'tool') url.searchParams.delete(key);
  });
  url.searchParams.set('tool', tool);
  Object.entries(params).forEach(([key, value]) => {
    if (!value) return;
    url.searchParams.set(key, value);
  });
  return url.toString();
}
