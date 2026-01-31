import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ToolLayout } from '../../src/components/ToolLayout';

describe('ToolLayout', () => {
  it('toggles settings panel visibility', () => {
    render(
      <ToolLayout title="Tool" settings={<div>Settings content</div>}>
        <div>Main</div>
      </ToolLayout>,
    );

    expect(screen.getByText('Settings content')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /hide settings/i }));

    expect(screen.queryByText('Settings content')).not.toBeInTheDocument();
  });
});
