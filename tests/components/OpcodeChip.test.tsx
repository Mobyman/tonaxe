import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { OpcodeChip } from '../../src/components/OpcodeChip';

describe('OpcodeChip', () => {
  it('renders placeholder when opcode is missing', () => {
    render(<OpcodeChip />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('copies opcode hex when button clicked', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<OpcodeChip opcodeHex="0x0f8a7ea5" />);

    const button = screen.getByLabelText('Copy opcode');
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(button);
      await vi.runAllTimersAsync();
    });
    vi.useRealTimers();

    expect(writeText).toHaveBeenCalledWith('0x0f8a7ea5');
  });
});
