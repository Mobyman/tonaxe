import { render, screen, waitFor } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { TonStorageTool } from '../../src/tools/TonStorageTool';
import { sampleStorageBagId } from '../../src/lib/samples';

describe('TonStorageTool', () => {
  it('shows response metadata and sha256 after load', async () => {
    const payload = 'hello-ton';
    const expectedHash = createHash('sha256').update(payload).digest('hex');

    const fetchMock = vi.fn(async () => {
      return new Response(payload, {
        status: 200,
        headers: {
          'content-type': 'text/plain',
          'content-length': String(payload.length),
          etag: 'W/"deadbeef"',
          'x-ton-bag-id': 'demo-bag',
        },
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    window.history.pushState({}, '', `?bag=${sampleStorageBagId}`);

    render(<TonStorageTool />);

    await waitFor(() => {
      expect(screen.getByText(expectedHash)).toBeInTheDocument();
    });

    expect(screen.getAllByText(/text\/plain/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/W\/"deadbeef"/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/demo-bag/i).length).toBeGreaterThan(0);
  });
});
