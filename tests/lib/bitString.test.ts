import { describe, expect, it } from 'vitest';

import { formatBitString, parseBitString } from '../../src/lib/bitString';

describe('bitString', () => {
  it('parses and formats binary input', () => {
    const bits = parseBitString('1010', 'binary');
    expect(formatBitString(bits, 'binary')).toBe('1010');
  });

  it('parses hex input with bit length', () => {
    const bits = parseBitString('0f', 'hex', 4);
    expect(formatBitString(bits, 'binary')).toBe('0000');
  });

  it('throws on invalid hex', () => {
    expect(() => parseBitString('zz', 'hex')).toThrow(/invalid/i);
  });
});
