import { describe, expect, it } from 'vitest';

import { findBlockArtifactsInValue } from '../../src/lib/blockArtifacts';
import { sampleBocBase64 } from '../../src/lib/samples';

describe('blockArtifacts', () => {
  it('detects block data, proof, and block id in nested payloads', () => {
    const payload = {
      id: {
        workchain: 0,
        shard: '-9223372036854775808',
        seqno: 123,
        root_hash: { type: 'Buffer', data: [1, 2, 3] },
        file_hash: '0xdeadbeef',
      },
      kind: 'liteServer.blockData',
      data: sampleBocBase64,
      proof: sampleBocBase64,
    };

    const artifacts = findBlockArtifactsInValue(payload);
    const kinds = new Set(artifacts.map((item) => item.kind));
    const blockId = artifacts.find((item) => item.kind === 'blockId')?.blockId;

    expect(kinds.has('block')).toBe(true);
    expect(kinds.has('proof')).toBe(true);
    expect(kinds.has('blockId')).toBe(true);
    expect(blockId?.rootHash).toBe('AQID');
    expect(blockId?.fileHash).toBe('0xdeadbeef');
  });
});
