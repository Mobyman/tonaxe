import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { serializeTuple } from '@ton/core';

import { postJson, startTestServer } from './testServer';

const enabled =
  process.env.TONAXE_BLACKBOX === '1' || process.env.TONAXE_BLACKBOX === 'true';
const describeIf = enabled ? describe : describe.skip;

type QueryResponse = {
  ok: boolean;
  data?: {
    name?: string;
    address?: string | null;
    rawAddress?: string | null;
    steps?: Array<{ resolver?: string }>;
    exitCode?: number;
    result?: string;
  };
  error?: string;
};

describeIf('server blackbox DNS', () => {
  let baseUrl = '';
  let closeServer: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    const { baseUrl: url, close } = await startTestServer();
    baseUrl = url;
    closeServer = close;
  });

  afterAll(async () => {
    if (closeServer) {
      await closeServer();
    }
  });

  it(
    'resolves DNS and runs get_nft_data with empty params',
    async () => {
      const name = process.env.TONAXE_BLACKBOX_DNS || 'mobyman.ton';

      const resolveRes = await postJson<QueryResponse>(baseUrl, '/api/query', {
        network: 'mainnet',
        method: 'resolveDns',
        params: { name },
      });

      expect(resolveRes.status).toBe(200);
      expect(resolveRes.body.ok).toBe(true);

      const steps = Array.isArray(resolveRes.body.data?.steps)
        ? resolveRes.body.data?.steps
        : [];
      const resolver = steps.at(-1)?.resolver ?? null;

      expect(typeof resolver).toBe('string');

      const emptyTuple = serializeTuple([])
        .toBoc({ idx: false, crc32: true })
        .toString('base64');

      const runRes = await postJson<QueryResponse>(baseUrl, '/api/query', {
        network: 'mainnet',
        method: 'runMethod',
        params: {
          address: resolver,
          method: 'get_nft_data',
          params: emptyTuple,
        },
      });

      expect(runRes.status).toBe(200);
      expect(runRes.body.ok).toBe(true);
      expect(runRes.body.data?.exitCode).toBe(0);
      expect(typeof runRes.body.data?.result).toBe('string');
    },
    120_000,
  );
});
