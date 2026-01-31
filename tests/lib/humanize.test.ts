import { describe, expect, it } from 'vitest';

import { buildHumanRows } from '../../src/lib/humanize';

describe('humanize', () => {
  it('adds TON and timestamp hints for common keys', () => {
    const rows = buildHumanRows({
      amount: '1000000000',
      now: 1700000000,
      hash: 'deadbeef',
      payload: 'aGVsbG8=',
    });

    const amountRow = rows.find((row) => row.path.endsWith('amount'));
    const nowRow = rows.find((row) => row.path.endsWith('now'));
    const hashRow = rows.find((row) => row.path.endsWith('hash'));
    const payloadRow = rows.find((row) => row.path.endsWith('payload'));

    expect(amountRow?.hint).toContain('TON');
    expect(nowRow?.hint).toMatch(/T/);
    expect(hashRow?.hint).toContain('hex');
    expect(payloadRow?.hint).toContain('base64');
  });
});
