import { describe, expect, it } from 'vitest';

import { Address } from '@ton/core';
import {
  bigIntToBuffer,
  getDnsCacheKey,
  getDnsCategory,
  intToIP,
  normalizeDnsName,
  normalizeHost,
  parseBigInt,
  parseBlockSelector,
  parseBoolean,
  parseBufferValue,
  parseNumber,
  parseNumberList,
  parseQueryArgs,
  parseAddressValue,
} from '../../server/index.cjs';
import { sampleAddress } from '../../src/lib/samples';

describe('server utils', () => {
  it('converts integer to IPv4 string', () => {
    expect(intToIP(0x7f000001)).toBe('127.0.0.1');
  });

  it('normalizes host values', () => {
    expect(normalizeHost('1.2.3.4')).toBe('1.2.3.4');
    expect(normalizeHost(0x7f000001)).toBe('127.0.0.1');
    expect(() => normalizeHost({})).toThrow(/invalid/i);
  });

  it('parses numbers and booleans', () => {
    expect(parseNumber('42', 'value')).toBe(42);
    expect(parseBigInt('123', 'big')).toBe(123n);
    expect(parseBoolean('true', 'flag')).toBe(true);
    expect(parseBoolean('', 'flag')).toBeUndefined();
    expect(() => parseNumber('nope', 'value')).toThrow(/number/i);
  });

  it('parses buffers and number lists', () => {
    const buffer = parseBufferValue('0x0a0b', 'buf');
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.toString('hex')).toBe('0a0b');

    const base64 = parseBufferValue('aGk=', 'buf');
    expect(base64.toString('utf8')).toBe('hi');

    const list = parseNumberList('1, 2 3', 'list');
    expect(list).toEqual([1, 2, 3]);
  });

  it('parses addresses', () => {
    const addr = parseAddressValue(sampleAddress.bounceable, 'address');
    expect(addr).toBeInstanceOf(Address);
  });

  it('parses query args and block selectors', () => {
    expect(parseQueryArgs({ timeout: '5', awaitSeqno: '2' })).toEqual({
      timeout: 5,
      awaitSeqno: 2,
    });
    expect(parseQueryArgs({})).toBeUndefined();

    expect(parseBlockSelector('{"seqno":1}', 'block')).toEqual({ seqno: 1 });
    expect(() => parseBlockSelector('{', 'block')).toThrow(/json/i);
  });

  it('handles dns helpers and bigint buffers', () => {
    const dns = normalizeDnsName('anton.ton.');
    expect(dns.name).toBe('anton.ton');
    expect(dns.bytes.length).toBeGreaterThan(0);

    const category = getDnsCategory('wallet');
    expect(typeof category).toBe('bigint');

    const buf = bigIntToBuffer(1n, 2);
    expect(buf.length).toBe(2);
    expect(buf.toString('hex')).toBe('0001');
  });

  it('creates dns cache keys', () => {
    expect(getDnsCacheKey('mainnet')).toBe('mainnet');
    const key = getDnsCacheKey('custom', { a: 1 });
    expect(key.startsWith('custom:')).toBe(true);
    expect(key.length).toBeGreaterThan('custom:'.length);
  });
});
