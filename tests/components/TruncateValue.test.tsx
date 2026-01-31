import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TruncateValue } from '../../src/components/TruncateValue';

describe('TruncateValue', () => {
  it('renders placeholder when value is empty', () => {
    render(<TruncateValue value={null} label="Value" />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('copies value when copy button is clicked', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<TruncateValue value="hello" label="Value" withCopy />);

    const button = screen.getByLabelText('Copy Value');
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(button);
      await vi.runAllTimersAsync();
    });
    vi.useRealTimers();

    expect(writeText).toHaveBeenCalledWith('hello');
  });
});
