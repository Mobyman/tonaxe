import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LiteConfigTool } from '../../src/tools/LiteConfigTool';

describe('LiteConfigTool', () => {
  it('converts liteserver config into liteclient JSON', async () => {
    render(<LiteConfigTool />);

    fireEvent.click(screen.getByRole('button', { name: /convert/i }));

    const outputs = screen.getAllByRole('textbox') as HTMLTextAreaElement[];
    await waitFor(() => {
      expect(outputs.some((area) => area.value.includes('"liteservers"'))).toBe(true);
    });
  });
});
