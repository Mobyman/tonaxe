/* @vitest-environment node */
import { describe, expect, it } from 'vitest';

import { LiteClient, LiteRoundRobinEngine, LiteSingleEngine } from 'ton-lite-client';
import { Functions } from 'ton-lite-client/dist/schema';
import { Buffer } from 'buffer';

import { extractStateRootFromBlockLikeBoc } from '../../src/lib/stateRoot';

type LiteServerEntry = {
  ip: number | string;
  port: number;
  id: { key: string };
};

type GlobalConfig = {
  liteservers?: LiteServerEntry[];
};

function intToIP(int: number) {
  const part1 = int & 255;
  const part2 = (int >> 8) & 255;
  const part3 = (int >> 16) & 255;
  const part4 = (int >> 24) & 255;
  return `${part4}.${part3}.${part2}.${part1}`;
}

function normalizeHost(ipValue: number | string) {
  if (typeof ipValue === 'string') {
    return ipValue;
  }
  return intToIP(ipValue);
}

async function fetchConfig(): Promise<GlobalConfig> {
  const network = process.env.TON_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';
  const url =
    network === 'mainnet'
      ? 'https://ton.org/global.config.json'
      : 'https://ton.org/testnet-global.config.json';
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch global config (${res.status})`);
  }
  return res.json();
}

function buildClient(config: GlobalConfig) {
  const servers = Array.isArray(config.liteservers) ? config.liteservers : [];
  if (!servers.length) {
    throw new Error('No liteservers found in config');
  }
  const engines = servers.slice(0, 6).map((server) => {
    const host = `tcp://${normalizeHost(server.ip)}:${server.port}`;
    return new LiteSingleEngine({
      host,
      publicKey: Buffer.from(server.id.key, 'base64'),
    });
  });
  return new LiteClient({ engine: new LiteRoundRobinEngine(engines) });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeout: NodeJS.Timeout | null = null;
  const guard = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
  return Promise.race([promise, guard]).finally(() => {
    if (timeout) clearTimeout(timeout);
  });
}

describe('block header state root (e2e)', () => {
  const runE2E = process.env.E2E === '1';
  const testFn = runE2E ? it : it.skip;

  testFn(
    'extracts state root from header proof and matches block state update',
    async () => {
      const config = await fetchConfig();
      const client = buildClient(config);
      const master = await withTimeout(
        client.getMasterchainInfo(),
        20000,
        'getMasterchainInfo',
      );

      const header = await withTimeout(
        client.getBlockHeader(master.last),
        20000,
        'getBlockHeader',
      );
      const headerBoc = Buffer.from(header.headerProof).toString('base64');
      const headerStateRoot = extractStateRootFromBlockLikeBoc(headerBoc);

      const block = await withTimeout(
        client.engine.query(Functions.liteServer_getBlock, {
          kind: 'liteServer.getBlock',
          id: master.last,
        }),
        30000,
        'getBlock',
      );
      const blockBoc = Buffer.from(block.data).toString('base64');
      const blockStateRoot = extractStateRootFromBlockLikeBoc(blockBoc);

      expect(headerStateRoot).toBeTruthy();
      expect(headerStateRoot).toBe(blockStateRoot);
    },
    180000,
  );
});
