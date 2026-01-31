import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CellBuilderTool } from '../../src/tools/CellBuilderTool';

describe('CellBuilderTool', () => {
  it('builds a BOC from sample bits', async () => {
    render(<CellBuilderTool />);

    fireEvent.click(screen.getByRole('button', { name: /^Build$/ }));

    const textareas = screen.getAllByRole('textbox') as HTMLTextAreaElement[];
    await waitFor(() => {
      expect(textareas.some((area) => area.value.startsWith('te6'))).toBe(true);
    });
  });
});
