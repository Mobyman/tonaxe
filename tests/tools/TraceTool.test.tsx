import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TraceTool } from '../../src/tools/TraceTool';
import { sampleTxBocBase64 } from '../../src/lib/samples';

describe('TraceTool', () => {
  it('builds a trace from a transaction BOC', async () => {
    render(<TraceTool />);

    const input = screen.getByPlaceholderText(/Paste transaction or message BOC/i);
    fireEvent.change(input, { target: { value: sampleTxBocBase64 } });

    fireEvent.click(screen.getByRole('button', { name: /^Trace$/i }));

    await waitFor(() => {
      expect(screen.getAllByText('Hash').length).toBeGreaterThan(0);
    });
  });
});
