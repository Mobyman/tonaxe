import { describe, expect, it } from 'vitest';

import { buildAddressLinks, buildBocAction, buildTraceAction } from '../../src/components/inlineActions';
import { decodeToolState } from '../../src/lib/urlState';

describe('inlineActions', () => {
  it('builds address links with encoded state', () => {
    const links = buildAddressLinks('EQC123');
    expect(links.length).toBe(2);
    const addressLink = links[0];
    const accountLink = links[1];

    const addressState = new URL(addressLink.href ?? '').searchParams.get('state');
    const accountState = new URL(accountLink.href ?? '').searchParams.get('state');

    expect(decodeToolState(addressState)?.tool).toBe('address');
    expect(decodeToolState(accountState)?.tool).toBe('account-explorer');
  });

  it('builds actions with labels', () => {
    const boc = buildBocAction(() => {});
    const trace = buildTraceAction(() => {});
    expect(boc.label).toBe('BOC');
    expect(trace.label).toBe('Trace');
  });
});
