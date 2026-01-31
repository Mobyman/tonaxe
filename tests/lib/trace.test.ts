import { describe, expect, it } from 'vitest';

import { buildTraceFromBoc } from '../../src/lib/trace';
import { sampleTxBocBase64 } from '../../src/lib/samples';

describe('trace', () => {
  it('builds a trace view from transaction BOC', () => {
    const view = buildTraceFromBoc(sampleTxBocBase64, 'auto');
    expect(view.kind).toBe('tx');
    if (view.kind === 'tx') {
      expect(view.txView.hashHex).toBeTruthy();
      expect(Array.isArray(view.phases)).toBe(true);
      expect(Array.isArray(view.opcodes)).toBe(true);
    }
  });
});
