import { request } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { server } from '../../server/index.cjs';

describe('server tlb decode', () => {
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

  const postJson = (path: string, payload: string) =>
    new Promise<{ status: number; body: unknown }>((resolve, reject) => {
      const req = request(
        `${baseUrl}${path}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
          },
        },
        (res) => {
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
        },
      );
      req.on('error', reject);
      req.write(payload);
      req.end();
    });

  it('returns error when schema is missing', async () => {
    const res = await postJson('/api/tlb/decode', JSON.stringify({}));
    expect(res.status).toBe(400);
    expect((res.body as { ok?: boolean }).ok).toBe(false);
    expect((res.body as { error?: string }).error).toMatch(/TL-B schema/);
  });

  it('returns error for invalid JSON', async () => {
    const res = await postJson('/api/tlb/decode', '{');
    expect(res.status).toBe(400);
    expect((res.body as { ok?: boolean }).ok).toBe(false);
    expect((res.body as { error?: string }).error).toMatch(/Invalid JSON/);
  });
});
