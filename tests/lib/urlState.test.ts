import { describe, expect, it } from 'vitest';

import { decodeToolState, encodeToolState, readToolParam, setToolStateUrl } from '../../src/lib/urlState';

describe('urlState', () => {
  it('encodes and decodes tool state', () => {
    const encoded = encodeToolState('demo', { foo: 'bar' });
    const decoded = decodeToolState(encoded);
    expect(decoded?.tool).toBe('demo');
    expect(decoded?.params.foo).toBe('bar');
  });

  it('reads params from packed state in URL', () => {
    setToolStateUrl('demo', { alpha: '1', beta: '2' });
    expect(readToolParam('demo', 'alpha')).toBe('1');
    expect(readToolParam('demo', 'beta')).toBe('2');
  });
});
