import { request } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { rateLimit, server } from '../../server/index.cjs';

describe('server rate limiting', () => {
  let baseUrl = '';

  beforeEach(async () => {
    rateLimit.clear();
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (address && typeof address === 'object') {
          baseUrl = `http://127.0.0.1:${address.port}`;
        }
        resolve();
      });
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const getStatus = (path: string) =>
    new Promise<number>((resolve, reject) => {
      const req = request(`${baseUrl}${path}`, { method: 'GET' }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode || 0));
      });
      req.on('error', reject);
      req.end();
    });

  it('enforces rate limit after 60 requests', async () => {
    let lastStatus = 0;
    for (let i = 0; i < 61; i += 1) {
      lastStatus = await getStatus('/api/unknown');
    }
    expect(lastStatus).toBe(429);
  });
});
