import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AccountExplorerTool } from '../../src/tools/AccountExplorerTool';
import { sampleTxBocBase64 } from '../../src/lib/samples';

describe('AccountExplorerTool', () => {
  it('loads account state and transactions', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/query') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { method?: string };
        if (body.method === 'getAccountStateRaw') {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                balance: { coins: '123' },
                lastTx: { lt: '1', hash: '0' },
                state: { storage: { state: { type: 'active' }, balance: { coins: '123' } } },
                block: { seqno: 1, workchain: 0, shard: '8000000000000000' },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (body.method === 'getAccountTransactions') {
          return new Response(
            JSON.stringify({ ok: true, data: { transactions: sampleTxBocBase64 } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ ok: true, data: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: false, error: 'Unexpected request' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<AccountExplorerTool />);

    await waitFor(() => {
      expect(screen.getByText('Balance')).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.getAllByText(/LT/).length).toBeGreaterThan(0);
    });
  });
});
