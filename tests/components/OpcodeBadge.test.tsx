import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { OpcodeBadge } from '../../src/components/OpcodeBadge';

describe('OpcodeBadge', () => {
  it('renders the opcode name', () => {
    render(<OpcodeBadge name="Jetton transfer" />);
    expect(screen.getByText('Jetton transfer')).toBeInTheDocument();
  });
});
