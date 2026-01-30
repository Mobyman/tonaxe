import { Address } from '@ton/core';

import { isLikelyBoc } from './tx';

type HighlightResult = {
  html: string;
  bocs: string[];
};

const TOKEN_REGEX =
  /(\"(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\\"])*\"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g;

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isLikelyUrl(value: string) {
  const trimmed = value.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    // eslint-disable-next-line no-new
    new URL(trimmed);
    return true;
  } catch {
    return false;
  }
}

function isLikelyAddress(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return Address.isFriendly(trimmed) || Address.isRaw(trimmed);
}

export function highlightJson(raw: string): HighlightResult {
  if (!raw.trim()) return { html: '', bocs: [] };

  let formatted = raw;
  try {
    formatted = JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return { html: escapeHtml(raw), bocs: [] };
  }

  const bocs: string[] = [];

  const html = formatted.replace(TOKEN_REGEX, (match) => {
    if (match.startsWith('"')) {
      const isKey = match.endsWith(':');
      const cls = isKey ? 'json-key' : 'json-string';
      if (!isKey) {
        try {
          const value = JSON.parse(match) as string;
          if (typeof value === 'string') {
            const trimmed = value.trim();
            if (isLikelyUrl(trimmed)) {
              const escaped = escapeHtml(match);
              return `<span class="${cls} json-link" data-url="${escapeHtml(trimmed)}" data-hint="URL · open in new tab">${escaped}</span>`;
            }
            if (isLikelyAddress(trimmed)) {
              const escaped = escapeHtml(match);
              return `<span class="${cls} json-address" data-address="${escapeHtml(trimmed)}" data-hint="Address · click to copy">${escaped}</span>`;
            }
            if (isLikelyBoc(trimmed)) {
              const index = bocs.push(trimmed) - 1;
              const escaped = escapeHtml(match);
              return `<span class="${cls} json-boc" data-boc-index="${index}" data-hint="BOC detected · click to inspect">${escaped}</span>`;
            }
          }
        } catch {
          // fall through to regular string rendering
        }
      }
      return `<span class="${cls}">${escapeHtml(match)}</span>`;
    }

    if (match === 'true' || match === 'false') {
      return `<span class="json-boolean">${escapeHtml(match)}</span>`;
    }
    if (match === 'null') {
      return `<span class="json-null">${escapeHtml(match)}</span>`;
    }
    return `<span class="json-number">${escapeHtml(match)}</span>`;
  });

  return { html, bocs };
}
