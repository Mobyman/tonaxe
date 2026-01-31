import { describe, expect, it } from 'vitest';

import { handleTonapiRequest, handleToncenterRequest } from '../../server/index.cjs';

describe('server request handlers', () => {
  it('rejects tonapi requests without method/path', async () => {
    await expect(handleTonapiRequest({})).rejects.toThrow(/method and path/);
    await expect(handleTonapiRequest({ method: 'GET' })).rejects.toThrow(/method and path/);
  });

  it('rejects toncenter requests without method/path', async () => {
    await expect(handleToncenterRequest({})).rejects.toThrow(/method and path/);
    await expect(handleToncenterRequest({ path: '/v3' })).rejects.toThrow(/method and path/);
  });
});
