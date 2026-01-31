import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DnsTool } from '../../src/tools/DnsTool';

describe('DnsTool', () => {
  it('resolves DNS categories and shows owner check status', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { method?: string };
      if (body.method === 'resolveDns') {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              name: 'alice.ton',
              steps: [
                {
                  resolver: 'EQD0000000000000000000000000000000000000000000000000000000',
                  resolvedBits: '0',
                  remainingBytes: 0,
                  recordType: 'dns_next_resolver',
                  recordTag: null,
                  recordAddress: null,
                  recordFlags: null,
                  recordBoc: null,
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (body.method === 'runMethod') {
        return new Response(
          JSON.stringify({
            ok: true,
            data: { exitCode: 1 },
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

    window.history.pushState({}, '', '?domain=alice.ton');

    render(<DnsTool />);

    await waitFor(() => {
      expect(screen.getByText(/owner check unavailable/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/wallet/i)).toBeInTheDocument();
  });
});
