import { describe, expect, it } from 'vitest';

import { parseBoc } from '../../src/lib/boc';
import { getCellSemantics } from '../../src/lib/bocSemantics';
import { sampleTxBocBase64 } from '../../src/lib/samples';

describe('bocSemantics', () => {
  it('detects transaction semantics', () => {
    const { cells } = parseBoc(sampleTxBocBase64, 'auto');
    const semantic = getCellSemantics(cells[0]);
    expect(semantic).toBeTruthy();
    expect(semantic?.kind).toBe('transaction');
  });
});
