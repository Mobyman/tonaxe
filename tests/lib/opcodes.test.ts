import { beginCell } from '@ton/core';
import { describe, expect, it } from 'vitest';

import { decodeMessageOpcode, getOpcodeName } from '../../src/lib/opcodes';

describe('opcodes', () => {
  it('returns a name for known opcode', () => {
    const name = getOpcodeName('0x0f8a7ea5');
    expect(name).toBeTruthy();
    expect(name?.toLowerCase()).toContain('jetton');
  });

  it('decodes opcode from message body', () => {
    const cell = beginCell().storeUint(0x0f8a7ea5, 32).endCell();
    const message = { body: cell } as unknown as Parameters<typeof decodeMessageOpcode>[0];
    const decoded = decodeMessageOpcode(message);
    expect(decoded).toBeTruthy();
    expect(decoded?.opcodeHex).toBe('0x0f8a7ea5');
  });
});
