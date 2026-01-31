import { Buffer } from 'buffer';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CellType } from '@ton/core';
import { describe, expect, it, vi } from 'vitest';
import { sampleBocBase64, sampleTxBocBase64 } from '../../src/lib/samples';

vi.mock('../../src/lib/boc', () => {
  const makeCell = (type: number, hashHex: string, refs: Array<{ hash: () => Buffer }> = []) => ({
    type,
    refs,
    hash: () => Buffer.from(hashHex, 'hex'),
  });

  const parseBoc = (input: string) => {
    if (input === sampleBocBase64) {
      throw new Error('Invalid state BOC');
    }
    if (input === sampleTxBocBase64) {
      const ref = makeCell(CellType.Ordinary, 'aa');
      return { cells: [makeCell(CellType.MerkleProof, 'bb', [ref])] };
    }
    return { cells: [makeCell(CellType.Ordinary, 'cc')] };
  };

  return { parseBoc };
});

import { BlockProofTool } from '../../src/tools/BlockProofTool';

describe('BlockProofTool (state proof)', () => {
  it('shows expected hash from state rootHash when state BOC parsing fails', async () => {
    const rootHash = Buffer.from(Array.from({ length: 32 }, (_, index) => index));
    const rootHashBase64 = rootHash.toString('base64');
    const rootHashHex = rootHash.toString('hex');
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { method?: string };
      if (body.method === 'getState') {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              id: { workchain: 0, shard: '-9223372036854775808', seqno: 1 },
              kind: 'liteServer.blockState',
              data: sampleBocBase64,
              rootHash: rootHashBase64,
              stateProof: sampleTxBocBase64,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ok: false, error: 'Unexpected request' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetchMock);
    window.history.pushState(
      {},
      '',
      `?blockId=${encodeURIComponent(
        JSON.stringify({ workchain: 0, shard: '-9223372036854775808', seqno: 1 }),
      )}`,
    );

    render(<BlockProofTool />);

    fireEvent.click(screen.getByRole('button', { name: /load state/i }));

    await waitFor(() => {
      expect(screen.getByText(rootHashHex)).toBeInTheDocument();
    });
  });

  it('shows hint when state proof has no expected state hash', async () => {
    window.sessionStorage.setItem('tonaxe-block-stateProof', sampleTxBocBase64);
    window.history.pushState({}, '', '?bocSource=session&bocKind=stateProof');

    render(<BlockProofTool />);

    expect(
      await screen.findByText(/Load state to resolve the state root hash/i),
    ).toBeInTheDocument();
  });
});
