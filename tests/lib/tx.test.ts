import { describe, expect, it } from 'vitest';

import { findTransactionsInText, isLikelyBoc } from '../../src/lib/tx';
import { sampleBocHex, sampleTxBocBase64 } from '../../src/lib/samples';

describe('tx', () => {
  it('detects likely BOC payloads', () => {
    expect(isLikelyBoc(sampleTxBocBase64)).toBe(true);
    expect(isLikelyBoc(sampleBocHex)).toBe(true);
  });

  it('finds transaction BOCs inside json text', () => {
    const payload = JSON.stringify({ tx: sampleTxBocBase64 });
    const results = findTransactionsInText(payload);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].txView.hashHex).toBeTruthy();
  });
});
