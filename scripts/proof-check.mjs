import https from 'node:https';

import { LiteClient, LiteSingleEngine, LiteRoundRobinEngine } from 'ton-lite-client';
import { Functions } from 'ton-lite-client/dist/schema.js';
import { Cell, CellType } from '@ton/core';

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (err) {
            reject(err);
          }
        });
      })
      .on('error', reject);
  });
}

function intToIP(int) {
  return [
    (int >> 24) & 255,
    (int >> 16) & 255,
    (int >> 8) & 255,
    int & 255,
  ].join('.');
}

function normalize(value) {
  if (Buffer.isBuffer(value)) return value.toString('base64');
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = normalize(v);
    return out;
  }
  return value;
}

function proofRefHashes(bocBase64) {
  const cells = Cell.fromBoc(Buffer.from(bocBase64, 'base64'));
  const proofs = cells.filter(
    (c) => c.type === CellType.MerkleProof || c.type === CellType.MerkleUpdate,
  );
  const hashes = [];
  for (const c of proofs) {
    if (c.type === CellType.MerkleUpdate) {
      if (c.refs[0]) hashes.push(c.refs[0].hash(0).toString('hex'));
      if (c.refs[1]) hashes.push(c.refs[1].hash(0).toString('hex'));
    } else if (c.refs[0]) {
      hashes.push(c.refs[0].hash(0).toString('hex'));
    }
  }
  return hashes;
}

function toHex(base64) {
  return Buffer.from(base64, 'base64').toString('hex');
}

async function buildClient() {
  const config = await fetchJson('https://ton.org/global.config.json');
  const servers = Array.isArray(config?.liteservers) ? config.liteservers : [];
  const engines = servers.slice(0, 3).map((server) => {
    return new LiteSingleEngine({
      host: `tcp://${intToIP(server.ip)}:${server.port}`,
      publicKey: Buffer.from(server.id.key, 'base64'),
    });
  });
  const engine = new LiteRoundRobinEngine(engines);
  return new LiteClient({ engine });
}

async function checkBlockProof(client) {
  const info = await client.getMasterchainInfo();
  const last = info.last;
  const prev = await client.lookupBlockByID({
    workchain: last.workchain,
    shard: last.shard,
    seqno: last.seqno - 1,
  });
  const proofRes = await client.engine.query(
    Functions.liteServer_getBlockProof,
    { kind: 'liteServer.getBlockProof', mode: 1, knownBlock: last, targetBlock: prev.id },
    {},
  );
  const normalized = normalize(proofRes);
  const step = normalized.steps?.[0];
  if (!step) {
    console.log('blockProof: no steps');
    return;
  }
  const fromRoot = toHex(step.from.rootHash);
  const toRoot = toHex(step.to.rootHash);
  const proofHashes = proofRefHashes(step.proof);
  const destHashes = proofRefHashes(step.destProof);
  console.log('blockProof.proof matches from root', proofHashes.includes(fromRoot));
  console.log('blockProof.destProof matches to root', destHashes.includes(toRoot));
}

async function checkShardProof(client) {
  const info = await client.getMasterchainInfo();
  const last = info.last;
  const shardInfo = await client.engine.query(
    Functions.liteServer_getShardInfo,
    {
      kind: 'liteServer.getShardInfo',
      id: last,
      workchain: 0,
      shard: '-9223372036854775808',
      exact: true,
    },
    {},
  );
  const blockId = shardInfo?.shardblk ?? shardInfo?.shard ?? last;
  const proofRes = await client.engine.query(
    Functions.liteServer_getShardBlockProof,
    { kind: 'liteServer.getShardBlockProof', id: blockId },
    {},
  );
  const normalized = normalize(proofRes);
  const link = normalized.links?.[0];
  if (!link) {
    console.log('shardProof: no link');
    return;
  }
  const masterRoot = toHex(normalized.masterchainId.rootHash);
  const proofHashes = proofRefHashes(link.proof);
  console.log('shardProof.proof matches master root', proofHashes.includes(masterRoot));
}

(async () => {
  const client = await buildClient();
  await checkBlockProof(client);
  await checkShardProof(client);
})();
