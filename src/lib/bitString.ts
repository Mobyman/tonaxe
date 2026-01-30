import { BitBuilder, BitString } from '@ton/core';
import { Buffer } from 'buffer';

export type BitEncoding = 'hex' | 'base64' | 'binary' | 'utf8';

const HEX_RE = /^[0-9a-fA-F]+$/;
const BIN_RE = /^[01]+$/;

function normalizeBase64(input: string) {
  let value = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = value.length % 4;
  if (pad) {
    value += '='.repeat(4 - pad);
  }
  return value;
}

function stripHexPrefix(input: string) {
  return input.startsWith('0x') || input.startsWith('0X') ? input.slice(2) : input;
}

function bitsToPaddedBuffer(bits: BitString) {
  const builder = new BitBuilder(Math.ceil(bits.length / 8) * 8);
  builder.writeBits(bits);
  const padding = Math.ceil(bits.length / 8) * 8 - bits.length;
  for (let i = 0; i < padding; i += 1) {
    builder.writeBit(i === 0);
  }
  return builder.buffer();
}

function bitStringToBinary(bits: BitString) {
  if (bits.length === 0) return '';
  let out = '';
  for (let i = 0; i < bits.length; i += 1) {
    out += bits.at(i) ? '1' : '0';
  }
  return out;
}

export function formatBitString(bits: BitString, encoding: BitEncoding) {
  if (encoding === 'binary') {
    return bitStringToBinary(bits);
  }
  const buffer = bitsToPaddedBuffer(bits);
  if (encoding === 'hex') {
    return buffer.toString('hex');
  }
  if (encoding === 'base64') {
    return buffer.toString('base64');
  }
  return buffer.toString('utf8');
}

export function parseBitString(
  input: string,
  encoding: BitEncoding,
  bitLength?: number,
) {
  const trimmed = input.trim();
  if (!trimmed) {
    return BitString.EMPTY;
  }

  let bits: BitString;
  let availableBits = 0;

  if (encoding === 'binary') {
    const compact = trimmed.replace(/[\s_]+/g, '');
    if (!compact) {
      return BitString.EMPTY;
    }
    if (!BIN_RE.test(compact)) {
      throw new Error('Binary input must contain only 0 or 1.');
    }
    const builder = new BitBuilder(compact.length);
    for (const char of compact) {
      builder.writeBit(char === '1');
    }
    bits = builder.build();
    availableBits = builder.length;
  } else if (encoding === 'hex') {
    const compact = stripHexPrefix(trimmed.replace(/\s+/g, ''));
    if (!compact) {
      return BitString.EMPTY;
    }
    if (!HEX_RE.test(compact)) {
      throw new Error('Hex input contains invalid characters.');
    }
    if (compact.length % 2 !== 0) {
      throw new Error('Hex input must have an even number of characters.');
    }
    const buffer = Buffer.from(compact, 'hex');
    availableBits = buffer.length * 8;
    bits = new BitString(buffer, 0, availableBits);
  } else if (encoding === 'base64') {
    const compact = trimmed.replace(/\s+/g, '');
    if (!compact) {
      return BitString.EMPTY;
    }
    const buffer = Buffer.from(normalizeBase64(compact), 'base64');
    availableBits = buffer.length * 8;
    bits = new BitString(buffer, 0, availableBits);
  } else {
    const buffer = Buffer.from(input, 'utf8');
    availableBits = buffer.length * 8;
    bits = new BitString(buffer, 0, availableBits);
  }

  if (bitLength === undefined || bitLength === null) {
    return bits;
  }

  if (!Number.isInteger(bitLength) || bitLength < 0) {
    throw new Error('Bit length must be a non-negative integer.');
  }

  if (bitLength > availableBits) {
    throw new Error('Bit length exceeds available bits.');
  }

  if (bitLength === availableBits) {
    return bits;
  }

  return bits.substring(0, bitLength);
}
