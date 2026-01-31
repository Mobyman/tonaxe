import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TracePanels } from '../../src/components/TracePanels';
import { buildTraceFromBoc } from '../../src/lib/trace';
import { sampleTxBocBase64 } from '../../src/lib/samples';

describe('TracePanels', () => {
  it('renders summary for transaction trace', () => {
    const traceView = buildTraceFromBoc(sampleTxBocBase64, 'auto');
    render(<TracePanels traceView={traceView} />);

    expect(screen.getByText('Summary')).toBeInTheDocument();
    expect(screen.getAllByText('Hash').length).toBeGreaterThan(0);
  });
});
