import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CopyButton } from '../../src/components/CopyButton';

describe('CopyButton', () => {
  it('renders with label and fires click', () => {
    const onClick = vi.fn();
    render(<CopyButton copied={false} onClick={onClick} label="payload" />);

    const button = screen.getByLabelText('Copy payload');
    fireEvent.click(button);

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
