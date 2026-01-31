import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { HumanRows } from '../../src/components/HumanRows';

describe('HumanRows', () => {
  it('renders empty hint when no rows', () => {
    render(<HumanRows rows={[]} emptyHint="Nothing" />);
    expect(screen.getByText('Nothing')).toBeInTheDocument();
  });

  it('renders rows with paths', () => {
    render(
      <HumanRows
        rows={[{ path: 'value', value: '123', hint: 'number' }]}
      />,
    );
    expect(screen.getByText('value')).toBeInTheDocument();
    expect(screen.getByText('number')).toBeInTheDocument();
  });
});
