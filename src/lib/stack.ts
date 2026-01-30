import { type TupleItem } from '@ton/core';

import { parseBoc, type BocFormatPreference } from './boc';

export type StackInputItem =
  | { type: 'null' }
  | { type: 'nan' }
  | { type: 'int'; value: string | number | bigint }
  | { type: 'cell' | 'slice' | 'builder'; boc: string; format?: BocFormatPreference }
  | { type: 'tuple'; items: StackInputItem[] };

function parseBigInt(value: unknown, label: string) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      throw new Error(`${label} must be an integer.`);
    }
    return BigInt(value);
  }
  if (typeof value === 'string' && value.trim()) {
    try {
      return BigInt(value.trim());
    } catch {
      throw new Error(`${label} must be a valid integer string.`);
    }
  }
  throw new Error(`${label} is required.`);
}

function parseCell(boc: string, format?: BocFormatPreference) {
  const { cells } = parseBoc(boc, format ?? 'auto');
  if (!cells.length) {
    throw new Error('BOC has no root cells.');
  }
  return cells[0];
}

function parseStackItem(raw: unknown, path: string): TupleItem {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${path} must be an object.`);
  }

  const item = raw as StackInputItem;
  const rawType = (item as { type?: unknown }).type;
  const type = typeof rawType === 'string' ? rawType.toLowerCase() : '';

  if (type === 'null') {
    return { type: 'null' };
  }
  if (type === 'nan') {
    return { type: 'nan' };
  }
  if (type === 'int') {
    const value = (item as Extract<StackInputItem, { type: 'int' }>).value;
    return { type: 'int', value: parseBigInt(value, `${path}.value`) };
  }
  if (type === 'cell' || type === 'slice' || type === 'builder') {
    const boc = (item as StackInputItem & { boc?: string }).boc;
    if (!boc || typeof boc !== 'string') {
      throw new Error(`${path}.boc is required.`);
    }
    const format = (item as StackInputItem & { format?: BocFormatPreference }).format;
    const cell = parseCell(boc, format);
    return { type, cell } as TupleItem;
  }
  if (type === 'tuple') {
    const items = (item as StackInputItem & { items?: StackInputItem[] }).items;
    if (!Array.isArray(items)) {
      throw new Error(`${path}.items must be an array.`);
    }
    return {
      type: 'tuple',
      items: items.map((child, index) =>
        parseStackItem(child, `${path}.items[${index}]`),
      ),
    };
  }

  throw new Error(
    `${path}.type must be one of null, nan, int, cell, slice, builder, tuple.`,
  );
}

export function parseStackJson(input: string): TupleItem[] {
  if (!input.trim()) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error('Stack JSON must be valid JSON.');
  }
  if (!Array.isArray(parsed)) {
    throw new Error('Stack JSON must be an array of items.');
  }
  return parsed.map((item, index) => parseStackItem(item, `stack[${index}]`));
}

export function tupleItemToJson(item: TupleItem): Record<string, unknown> {
  if (item.type === 'int') {
    return { type: 'int', value: item.value.toString() };
  }
  if (item.type === 'cell' || item.type === 'slice' || item.type === 'builder') {
    return { type: item.type, cell: item.cell };
  }
  if (item.type === 'tuple') {
    return { type: 'tuple', items: item.items.map(tupleItemToJson) };
  }
  return { type: item.type };
}

export function normalizeTupleItems(items: TupleItem[]) {
  return items.map(tupleItemToJson);
}
