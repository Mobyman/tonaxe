import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StateInitTool } from '../../src/tools/StateInitTool';

describe('StateInitTool', () => {
  it('builds StateInit and outputs addresses', async () => {
    const { container } = render(<StateInitTool />);

    fireEvent.click(screen.getByRole('button', { name: /^Build$/ }));

    await waitFor(() => {
      const inputs = Array.from(container.querySelectorAll('input'));
      expect(inputs.some((input) => /^0:/.test(input.value))).toBe(true);
    });
  });
});
