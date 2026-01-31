import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StackTool } from '../../src/tools/StackTool';

describe('StackTool', () => {
  it('builds params BOC from sample stack', async () => {
    render(<StackTool />);

    fireEvent.click(screen.getByRole('button', { name: /build params/i }));

    const textareas = screen.getAllByRole('textbox') as HTMLTextAreaElement[];
    await waitFor(() => {
      expect(textareas.some((area) => area.value.startsWith('te6'))).toBe(true);
    });
  });
});
