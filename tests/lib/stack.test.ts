import { describe, expect, it } from 'vitest';

import { normalizeTupleItems, parseStackJson } from '../../src/lib/stack';
import { sampleStackJson } from '../../src/lib/samples';

describe('stack', () => {
  it('parses stack json into tuple items', () => {
    const items = parseStackJson(sampleStackJson);
    expect(items).toHaveLength(3);
    expect(items[0].type).toBe('int');
    expect(items[1].type).toBe('null');
    expect(items[2].type).toBe('cell');
  });

  it('normalizes tuple items to json-friendly shapes', () => {
    const items = parseStackJson(sampleStackJson);
    const normalized = normalizeTupleItems(items);
    expect(normalized[0].type).toBe('int');
    expect(normalized[0].value).toBe('123');
  });
});
