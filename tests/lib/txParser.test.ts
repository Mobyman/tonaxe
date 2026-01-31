import { describe, expect, it } from 'vitest';

import { parseTransactionList } from '../../src/lib/txParser';
import { sampleTxBocBase64 } from '../../src/lib/samples';

describe('txParser', () => {
  it('parses transactions from BOC list', () => {
    const results = parseTransactionList(sampleTxBocBase64);
    expect(Array.isArray(results)).toBe(true);
    expect(results.length).toBeGreaterThan(0);
    results.forEach((item) => {
      expect(typeof item.boc).toBe('string');
      expect(item.txView).toBeTruthy();
      expect(typeof item.txView.hashHex).toBe('string');
    });
  });
});
