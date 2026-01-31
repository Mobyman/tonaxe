import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { BocTool } from '../../src/tools/BocTool';
import { sampleBocBase64, sampleTxBocBase64 } from '../../src/lib/samples';

describe('BocTool', () => {
  it('auto-suggests TL-B root/schema based on decoded payload', async () => {
    render(<BocTool />);

    const input = screen.getAllByRole('textbox')[0] as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: sampleTxBocBase64 } });
    fireEvent.click(screen.getByRole('button', { name: /^Decode$/ }));

    const tlbRoot = screen.getByPlaceholderText('Type name (e.g. MsgBody)') as HTMLInputElement;
    await waitFor(() => {
      expect(tlbRoot.value).toBe('Transaction');
    });

    const schema = screen.getByPlaceholderText('Paste TL-B schema here') as HTMLTextAreaElement;
    expect(schema.value).toContain('transaction$0111');
  });

  it('auto-loads BOC from chain when block selector is provided', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { method?: string };
      if (body.method === 'getBlock') {
        return new Response(
          JSON.stringify({
            ok: true,
            data: { data: sampleBocBase64 },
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
      '?kind=block&workchain=0&shard=-9223372036854775808&seqno=1',
    );

    render(<BocTool />);

    await waitFor(() => {
      expect(screen.getByText('Root hash (hex)')).toBeInTheDocument();
    });
  });

  it('loads BOC from local storage when requested', async () => {
    window.localStorage.setItem('tonaxe-boc', sampleBocBase64);
    window.history.pushState({}, '', '?bocSource=local');

    render(<BocTool />);

    await waitFor(() => {
      expect(screen.getByText('Root hash (hex)')).toBeInTheDocument();
    });
  });
});
