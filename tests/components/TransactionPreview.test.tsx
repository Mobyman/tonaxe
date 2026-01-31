import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TransactionPreview } from '../../src/components/TransactionPreview';
import { parseTransactionList } from '../../src/lib/txParser';
import { sampleTxBocBase64 } from '../../src/lib/samples';

describe('TransactionPreview', () => {
  it('renders transaction details', () => {
    const [item] = parseTransactionList(sampleTxBocBase64);
    render(<TransactionPreview txView={item.txView} />);

    expect(screen.getByText('Transaction graph')).toBeInTheDocument();
    expect(screen.getByText(item.txView.hashHex)).toBeInTheDocument();
  });
});
