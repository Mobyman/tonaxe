import { waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const renderMock = vi.fn();
const createRootMock = vi.fn(() => ({ render: renderMock }));

vi.mock('react-dom/client', () => ({
  default: { createRoot: createRootMock },
  createRoot: createRootMock,
}));

describe('main', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    renderMock.mockClear();
    createRootMock.mockClear();
    vi.resetModules();
  });

  it('ensures Buffer exists and bootstraps app', async () => {
    // @ts-expect-error - remove Buffer for test
    globalThis.Buffer = undefined;

    await import('../src/main');

    expect(globalThis.Buffer).toBeTruthy();
    await waitFor(() => {
      expect(createRootMock).toHaveBeenCalledTimes(1);
      expect(renderMock).toHaveBeenCalledTimes(1);
    });
  });
});
