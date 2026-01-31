import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { InlineLinks } from '../../src/components/InlineLinks';

describe('InlineLinks', () => {
  it('renders links and buttons', () => {
    const onClick = vi.fn();
    render(
      <InlineLinks
        items={[
          { label: 'Docs', href: 'https://example.com' },
          { label: 'Action', onClick },
        ]}
      />,
    );

    const link = screen.getByRole('link', { name: 'Docs' });
    expect(link).toHaveAttribute('href', 'https://example.com');

    const button = screen.getByRole('button', { name: 'Action' });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('disables button items', () => {
    const onClick = vi.fn();
    render(
      <InlineLinks
        items={[
          { label: 'Disabled', onClick, disabled: true },
        ]}
      />,
    );

    const button = screen.getByRole('button', { name: 'Disabled' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
