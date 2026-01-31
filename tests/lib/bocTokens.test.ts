import { describe, expect, it } from 'vitest';

import { tokenizeBoc } from '../../src/lib/bocTokens';
import { sampleBocBase64 } from '../../src/lib/samples';

describe('bocTokens', () => {
  it('tokenizes a BOC into header and cell tokens', () => {
    const layout = tokenizeBoc(sampleBocBase64, 'auto');
    expect(layout.tokens.length).toBeGreaterThan(0);
    const magic = layout.tokens.find((token) => token.kind === 'magic');
    expect(magic).toBeTruthy();
    expect(layout.sizeBytes).toBeGreaterThan(0);
    expect(layout.totalBytes).toBeGreaterThan(0);
  });
});
