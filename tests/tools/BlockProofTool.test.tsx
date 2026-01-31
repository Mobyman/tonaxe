import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { BlockProofTool } from '../../src/tools/BlockProofTool';
import { sampleBocBase64 } from '../../src/lib/samples';

describe('BlockProofTool', () => {
  it('loads latest block artifacts and decodes TL-B', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/query') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { method?: string };
        if (body.method === 'getMasterchainInfo') {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                last: { workchain: 0, shard: '-9223372036854775808', seqno: 1 },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (body.method === 'getBlock') {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                id: {
                  workchain: 0,
                  shard: '-9223372036854775808',
                  seqno: 1,
                  root_hash: { type: 'Buffer', data: [1, 2, 3, 4] },
                },
                kind: 'liteServer.blockData',
                data: sampleBocBase64,
                proof: sampleBocBase64,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
      }
      if (url === '/api/tlb/decode') {
        return new Response(
          JSON.stringify({
            ok: true,
            value: { decoded: true },
            remainingBits: 0,
            remainingRefs: 0,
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

    render(<BlockProofTool />);

    fireEvent.click(screen.getByRole('button', { name: /load latest block/i }));

    const rootInput = screen.getByPlaceholderText('Block') as HTMLInputElement;
    await waitFor(() => {
      expect(rootInput.value).toBe('Block');
    });

    fireEvent.click(screen.getByRole('button', { name: /^Decode$/ }));

    await waitFor(() => {
      expect(screen.getByText(/decoded/i)).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.getByText(/01020304/i)).toBeInTheDocument();
    });
  });
});
