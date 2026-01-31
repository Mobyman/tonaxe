import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import App from '../src/App';

describe('App', () => {
  it('toggles sidebar collapse state', () => {
    render(<App />);

    const shell = document.querySelector('.app-shell');
    expect(shell).toBeTruthy();
    expect(shell?.classList.contains('is-collapsed')).toBe(false);

    const toggle = screen.getByRole('button', { name: /collapse sidebar/i });
    fireEvent.click(toggle);

    expect(shell?.classList.contains('is-collapsed')).toBe(true);
  });
});
