import { request } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { server } from '../../server/index.cjs';

describe('server schema endpoints', () => {
  let baseUrl = '';
  let fetchSpy: ReturnType<typeof vi.fn> | null = null;
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/v2/openapi.json')) {
        return new Response(
          JSON.stringify({
            info: { title: 'TONAPI', version: '1.0.0' },
            paths: {
              '/status': { get: { summary: 'Status', operationId: 'getStatus' } },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v3/doc.json')) {
        return new Response(
          JSON.stringify({
            info: { title: 'TON Center', version: '3.0.0' },
            paths: {
              '/v3/status': {
                get: { operationId: 'getStatus', parameters: [] },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    });
    // @ts-expect-error override fetch for tests
    globalThis.fetch = fetchSpy;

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
    // @ts-expect-error restore fetch
    globalThis.fetch = originalFetch;
    fetchSpy = null;
  });

  const getJson = (path: string) =>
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

  it('returns tonapi schema', async () => {
    const res = await getJson('/api/schema/tonapi?baseUrl=https://example.com');
    expect(res.status).toBe(200);
    expect((res.body as { ok?: boolean }).ok).toBe(true);
    const body = res.body as { methods?: unknown[]; title?: string };
    expect(body.title).toBe('TONAPI');
    expect(body.methods?.length).toBe(1);
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('returns toncenter schema', async () => {
    const res = await getJson('/api/schema/toncenter?baseUrl=https://example.com');
    expect(res.status).toBe(200);
    expect((res.body as { ok?: boolean }).ok).toBe(true);
    const body = res.body as { title?: string };
    expect(body.title).toBe('TON Center');
    expect(fetchSpy).toHaveBeenCalled();
  });
});
