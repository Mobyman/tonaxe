import { describe, expect, it } from 'vitest';

import { extractTonStorageTarget, sanitizeProxyHeaders } from '../../server/index.cjs';

function makeUrl(path: string) {
  return new URL(path, 'http://example');
}

describe('server ton-storage helpers', () => {
  it('extracts target from .bag host', () => {
    const url = makeUrl('/file.txt?x=1');
    const target = extractTonStorageTarget(url, '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.bag');
    expect(target).toEqual({
      bagId: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      path: 'file.txt',
      search: '?x=1',
    });
  });

  it('extracts target from path prefix', () => {
    const bagId = 'ab'.repeat(32);
    const url = makeUrl(`/tonstorage/${bagId}/path/to`);
    const target = extractTonStorageTarget(url, 'localhost');
    expect(target?.bagId).toBe(bagId);
    expect(target?.path).toBe('path/to');
  });

  it('sanitizes hop-by-hop headers', () => {
    const headers = sanitizeProxyHeaders({
      connection: 'keep-alive',
      host: 'example.com',
      'x-test': 'ok',
    });
    expect(headers).toEqual({ host: 'example.com', 'x-test': 'ok' });
  });
});
