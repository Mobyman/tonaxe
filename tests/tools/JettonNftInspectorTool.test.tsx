import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { JettonNftInspectorTool } from '../../src/tools/JettonNftInspectorTool';
import { sampleTxBocBase64 } from '../../src/lib/samples';

describe('JettonNftInspectorTool', () => {
  it('loads asset info and recent transactions', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/query') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { method?: string };
        if (body.method === 'runMethod') {
          return new Response(
            JSON.stringify({ ok: true, data: { exitCode: 1, result: null } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (body.method === 'getAccountStateRaw') {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                balance: { coins: '321' },
                lastTx: { lt: '1', hash: '0' },
                state: { storage: { state: { type: 'active' }, balance: { coins: '321' } } },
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

    render(<JettonNftInspectorTool />);

    fireEvent.click(screen.getByRole('button', { name: /load asset/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/LT/).length).toBeGreaterThan(0);
    });
  });
});
