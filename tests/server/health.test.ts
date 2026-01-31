import { request } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { server } from '../../server/index.cjs';

describe('server health', () => {
  let baseUrl = '';

  beforeEach(async () => {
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

  const requestJson = (path: string) =>
    new Promise<{ status: number; body: unknown }>((resolve, reject) => {
      const req = request(`${baseUrl}${path}`, { method: 'GET' }, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 0, body: JSON.parse(data) });
          } catch (err) {
            reject(err);
          }
        });
      });
      req.on('error', reject);
      req.end();
    });

  it('responds to health check', async () => {
    const res = await requestJson('/api/health');
    expect(res.status).toBe(200);
    expect((res.body as { ok?: boolean }).ok).toBe(true);
  });

  it('returns 404 for unknown endpoint', async () => {
    const res = await requestJson('/api/unknown');
    expect(res.status).toBe(404);
    expect((res.body as { ok?: boolean }).ok).toBe(false);
  });
});
