import { describe, expect, it } from 'vitest';

import { highlightJson } from '../../src/lib/jsonHighlight';
import { sampleAddress, sampleBocBase64 } from '../../src/lib/samples';

describe('jsonHighlight', () => {
  it('highlights URLs, addresses, and BOC strings', () => {
    const raw = JSON.stringify({
      url: 'https://example.com',
      address: sampleAddress.bounceable,
      boc: sampleBocBase64,
    });

    const result = highlightJson(raw);

    expect(result.html).toContain('json-link');
    expect(result.html).toContain('json-address');
    expect(result.html).toContain('json-boc');
    expect(result.bocs.length).toBe(1);
    expect(result.bocs[0]).toBe(sampleBocBase64);
  });
});
