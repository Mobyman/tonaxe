import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AddressTool } from '../../src/tools/AddressTool';
import { sampleAddress } from '../../src/lib/samples';

describe('AddressTool', () => {
  it('converts sample address on load', () => {
    render(<AddressTool />);

    const textareas = screen.getAllByRole('textbox') as HTMLTextAreaElement[];
    const values = textareas.map((area) => area.value);

    expect(values.some((value) => value.includes(sampleAddress.raw))).toBe(true);
    expect(values.some((value) => value.includes(sampleAddress.bounceable))).toBe(true);
    expect(values.some((value) => value.includes(sampleAddress.unbounceable))).toBe(true);
  });
});
