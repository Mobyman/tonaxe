import { describe, expect, it } from 'vitest';

import { buildToolUrl } from '../../src/lib/toolLinks';
import { decodeToolState } from '../../src/lib/urlState';

describe('toolLinks', () => {
  it('builds a state url with encoded params in non-browser environment', () => {
    const url = buildToolUrl('boc-inspector', { bocSource: 'session', bocKind: 'block' });
    let stateValue = '';
    if (url.startsWith('?state=')) {
      stateValue = url.replace('?state=', '');
    } else {
      stateValue = new URL(url).searchParams.get('state') ?? '';
    }
    expect(stateValue).toBeTruthy();
    const state = decodeToolState(stateValue);
    expect(state?.tool).toBe('boc-inspector');
    expect(state?.params.bocSource).toBe('session');
    expect(state?.params.bocKind).toBe('block');
  });
});
