import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TonApiTool } from '../../src/tools/ApiExplorerTool';

describe('ApiExplorerTool', () => {
  it('loads schema and sends a request', async () => {
    const schemaPayload = {
      provider: 'tonapi',
      title: 'Demo Schema',
      version: '1.0.0',
      source: 'https://tonapi.io',
      methods: [
        {
          id: 'getStatus',
          method: 'get',
          path: '/v2/status',
          summary: 'Status',
          parameters: [],
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/api/schema/tonapi')) {
        return new Response(JSON.stringify({ ok: true, ...schemaPayload }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/tonapi/request') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        return new Response(
          JSON.stringify({ ok: true, data: { method: body.method, path: body.path } }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      return new Response(JSON.stringify({ ok: false, error: 'Unexpected request' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<TonApiTool />);

    await waitFor(() => {
      expect(screen.getAllByText('/v2/status').length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole('button', { name: /send request/i }));

    await waitFor(() => {
      expect(screen.getByText(/"ok"/)).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tonapi/request',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
