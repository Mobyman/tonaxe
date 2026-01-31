import { describe, expect, it } from 'vitest';

import { autoDecode, getDecoders, parseBoc } from '../../src/lib/boc';
import { sampleBocBase64, sampleBocHex, sampleTxBocBase64 } from '../../src/lib/samples';

describe('boc parsing', () => {
  it('parses base64 BOC in auto mode', () => {
    const result = parseBoc(sampleBocBase64, 'auto');
    expect(result.format).toBe('base64');
    expect(result.cells.length).toBeGreaterThan(0);
  });

  it('parses hex BOC in auto mode', () => {
    const result = parseBoc(sampleBocHex, 'auto');
    expect(result.format).toBe('hex');
    expect(result.cells.length).toBeGreaterThan(0);
  });

  it('autoDecode returns candidates for each decoder', () => {
    const { cells } = parseBoc(sampleBocBase64, 'auto');
    const candidates = autoDecode(cells[0]).candidates;
    expect(candidates.length).toBe(getDecoders().length);
  });

  it('detects transaction candidate from tx sample', () => {
    const { cells } = parseBoc(sampleTxBocBase64, 'auto');
    const candidates = autoDecode(cells[0]).candidates;
    const txCandidate = candidates.find((candidate) => candidate.id === 'transaction');
    expect(txCandidate).toBeDefined();
    expect(txCandidate?.ok).toBe(true);
  });

  it('throws on empty input', () => {
    expect(() => parseBoc('', 'auto')).toThrow();
  });
});
