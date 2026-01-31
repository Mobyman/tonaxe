import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { BocInlinePopover } from '../../src/components/BocInlinePopover';
import { sampleBocBase64 } from '../../src/lib/samples';

describe('BocInlinePopover', () => {
  it('renders metadata for a BOC', () => {
    render(
      <BocInlinePopover
        boc={sampleBocBase64}
        anchorRect={new DOMRect(0, 0, 10, 10)}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText('BOC inline inspector')).toBeInTheDocument();
    expect(screen.getByText(/Format:/)).toBeInTheDocument();
  });
});
