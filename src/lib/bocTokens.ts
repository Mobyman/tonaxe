import { Buffer } from 'buffer';

import { parseBoc, type BocFormatPreference } from './boc';

export type BocTokenKind =
  | 'magic'
  | 'flags'
  | 'header'
  | 'root'
  | 'index'
  | 'cell-descriptor'
  | 'cell-hash'
  | 'cell-depth'
  | 'cell-data'
  | 'cell-ref'
  | 'crc';

export type BocTokenDetail = {
  label: string;
  value: string;
};

export type BocToken = {
  id: string;
  kind: BocTokenKind;
  label: string;
  offset: number;
  length: number;
  hex: string;
  details: BocTokenDetail[];
  cell?: number;
  hint?: string;
};

export type BocTokenItem =
  | { type: 'label'; id: string; text: string }
  | { type: 'token'; token: BocToken };

export type BocTokenLayout = {
  format: 'standard' | 'lean' | 'lean_crc';
  sizeBytes: number;
  offsetBytes: number;
  hasIndex: boolean;
  hasCrc32: boolean;
  cellCount: number;
  rootCount: number;
  totalBytes: number;
  items: BocTokenItem[];
  tokens: BocToken[];
};

const CHUNK_SIZE = 8;

function formatHex(buffer: Uint8Array) {
  const hex = Buffer.from(buffer).toString('hex');
  return hex.replace(/(..)/g, '$1 ').trim();
}

function readUintBE(buffer: Uint8Array, offset: number, length: number) {
  if (offset + length > buffer.length) {
    throw new Error('BOC header is truncated.');
  }
  let value = 0n;
  for (let i = 0; i < length; i += 1) {
    value = (value << 8n) + BigInt(buffer[offset + i]);
  }
  return value;
}

function getHashesCountFromMask(mask: number) {
  let count = 0;
  let rest = mask & 0x7;
  for (let i = 0; i < 3; i += 1) {
    count += rest & 1;
    rest >>= 1;
  }
  return count + 1;
}

export function tokenizeBoc(input: string, preference: BocFormatPreference) {
  const { buffer } = parseBoc(input, preference);
  return tokenizeBocBuffer(buffer);
}

export function tokenizeBocBuffer(buffer: Buffer): BocTokenLayout {
  const bytes = buffer;
  if (bytes.length < 6) {
    throw new Error('BOC is too short to parse.');
  }

  const items: BocTokenItem[] = [];
  const tokens: BocToken[] = [];

  const pushLabel = (text: string) => {
    items.push({ type: 'label', id: `label-${items.length}`, text });
  };

  const pushToken = (token: Omit<BocToken, 'id' | 'hex'> & { slice: Uint8Array }) => {
    const id = `token-${tokens.length}`;
    const hex = formatHex(token.slice);
    const next: BocToken = { ...token, id, hex };
    tokens.push(next);
    items.push({ type: 'token', token: next });
    return next;
  };

  const pushChunked = (
    kind: BocTokenKind,
    label: string,
    offset: number,
    length: number,
    details: BocTokenDetail[],
    options?: { cell?: number; hint?: string },
  ) => {
    if (length <= 0) return;
    const chunkSize = length > CHUNK_SIZE ? CHUNK_SIZE : length;
    let cursor = 0;
    let index = 0;
    while (cursor < length) {
      const size = Math.min(chunkSize, length - cursor);
      const rangeLabel = length > chunkSize ? ` [${cursor}-${cursor + size - 1}]` : '';
      const chunkDetails = length > chunkSize
        ? [{ label: 'Range', value: `${cursor}-${cursor + size - 1}` }, ...details]
        : details;
      pushToken({
        kind,
        label: `${label}${rangeLabel}`,
        offset: offset + cursor,
        length: size,
        details: chunkDetails,
        cell: options?.cell,
        hint: options?.hint,
        slice: bytes.subarray(offset + cursor, offset + cursor + size),
      });
      cursor += size;
      index += 1;
    }
  };

  let cursor = 0;
  const magic = bytes.readUInt32BE(cursor);
  pushLabel('Header');
  pushToken({
    kind: 'magic',
    label: 'Magic',
    offset: cursor,
    length: 4,
    details: [
      { label: 'Value', value: `0x${magic.toString(16).padStart(8, '0')}` },
    ],
    slice: bytes.subarray(cursor, cursor + 4),
  });
  cursor += 4;

  const parseLean = (hasCrc32: boolean) => {
    if (cursor + 2 > bytes.length) {
      throw new Error('BOC header is truncated.');
    }
    const sizeBytes = bytes[cursor];
    pushToken({
      kind: 'header',
      label: 'Size bytes',
      offset: cursor,
      length: 1,
      details: [{ label: 'Value', value: sizeBytes.toString() }],
      slice: bytes.subarray(cursor, cursor + 1),
    });
    cursor += 1;

    const offsetBytes = bytes[cursor];
    pushToken({
      kind: 'header',
      label: 'Offset bytes',
      offset: cursor,
      length: 1,
      details: [{ label: 'Value', value: offsetBytes.toString() }],
      slice: bytes.subarray(cursor, cursor + 1),
    });
    cursor += 1;

    const cells = readUintBE(bytes, cursor, sizeBytes);
    pushToken({
      kind: 'header',
      label: 'Cells',
      offset: cursor,
      length: sizeBytes,
      details: [{ label: 'Value', value: cells.toString() }],
      slice: bytes.subarray(cursor, cursor + sizeBytes),
    });
    cursor += sizeBytes;

    const roots = readUintBE(bytes, cursor, sizeBytes);
    pushToken({
      kind: 'header',
      label: 'Roots',
      offset: cursor,
      length: sizeBytes,
      details: [{ label: 'Value', value: roots.toString() }],
      slice: bytes.subarray(cursor, cursor + sizeBytes),
    });
    cursor += sizeBytes;

    const absent = readUintBE(bytes, cursor, sizeBytes);
    pushToken({
      kind: 'header',
      label: 'Absent',
      offset: cursor,
      length: sizeBytes,
      details: [{ label: 'Value', value: absent.toString() }],
      slice: bytes.subarray(cursor, cursor + sizeBytes),
    });
    cursor += sizeBytes;

    const totalCellSize = readUintBE(bytes, cursor, offsetBytes);
    pushToken({
      kind: 'header',
      label: 'Total cell size',
      offset: cursor,
      length: offsetBytes,
      details: [{ label: 'Value', value: totalCellSize.toString() }],
      slice: bytes.subarray(cursor, cursor + offsetBytes),
    });
    cursor += offsetBytes;

    pushLabel('Roots');
    pushToken({
      kind: 'root',
      label: 'Root index',
      offset: cursor,
      length: sizeBytes,
      details: [{ label: 'Value', value: '0' }],
      slice: bytes.subarray(cursor, cursor + sizeBytes),
    });
    cursor += sizeBytes;

    pushLabel('Index');
    const indexSize = Number(cells) * offsetBytes;
    pushChunked(
      'index',
      'Index offset',
      cursor,
      indexSize,
      [{ label: 'Entries', value: cells.toString() }],
    );
    cursor += indexSize;

    const cellDataOffset = cursor;
    const cellDataLength = Number(totalCellSize);
    const cellData = bytes.subarray(cellDataOffset, cellDataOffset + cellDataLength);
    const cellItems = parseCellDataTokens(cellData, cellDataOffset, Number(cells), sizeBytes);
    items.push(...cellItems.items);
    tokens.push(...cellItems.tokens);
    cursor += cellDataLength;

    if (hasCrc32) {
      pushLabel('CRC32C');
      pushToken({
        kind: 'crc',
        label: 'CRC32C',
        offset: cursor,
        length: 4,
        details: [{ label: 'Checksum', value: formatHex(bytes.subarray(cursor, cursor + 4)) }],
        slice: bytes.subarray(cursor, cursor + 4),
      });
      cursor += 4;
    }

    return {
      sizeBytes,
      offsetBytes,
      hasIndex: true,
      hasCrc32: hasCrc32,
      cellCount: Number(cells),
      rootCount: Number(roots),
    };
  };

  const parseStandard = () => {
    if (cursor >= bytes.length) {
      throw new Error('BOC header is truncated.');
    }
    const flagsByte = bytes[cursor];
    const hasIndex = (flagsByte & 0x80) !== 0;
    const hasCrc32 = (flagsByte & 0x40) !== 0;
    const hasCacheBits = (flagsByte & 0x20) !== 0;
    const flags = (flagsByte >> 3) & 0x03;
    const sizeBytes = flagsByte & 0x07;
    pushToken({
      kind: 'flags',
      label: 'Flags',
      offset: cursor,
      length: 1,
      details: [
        { label: 'Has index', value: hasIndex ? 'yes' : 'no' },
        { label: 'Has CRC32C', value: hasCrc32 ? 'yes' : 'no' },
        { label: 'Has cache bits', value: hasCacheBits ? 'yes' : 'no' },
        { label: 'Flags', value: flags.toString() },
        { label: 'Size bytes', value: sizeBytes.toString() },
      ],
      slice: bytes.subarray(cursor, cursor + 1),
    });
    cursor += 1;

    const offsetBytes = bytes[cursor];
    pushToken({
      kind: 'header',
      label: 'Offset bytes',
      offset: cursor,
      length: 1,
      details: [{ label: 'Value', value: offsetBytes.toString() }],
      slice: bytes.subarray(cursor, cursor + 1),
    });
    cursor += 1;

    const cells = readUintBE(bytes, cursor, sizeBytes);
    pushToken({
      kind: 'header',
      label: 'Cells',
      offset: cursor,
      length: sizeBytes,
      details: [{ label: 'Value', value: cells.toString() }],
      slice: bytes.subarray(cursor, cursor + sizeBytes),
    });
    cursor += sizeBytes;

    const roots = readUintBE(bytes, cursor, sizeBytes);
    pushToken({
      kind: 'header',
      label: 'Roots',
      offset: cursor,
      length: sizeBytes,
      details: [{ label: 'Value', value: roots.toString() }],
      slice: bytes.subarray(cursor, cursor + sizeBytes),
    });
    cursor += sizeBytes;

    const absent = readUintBE(bytes, cursor, sizeBytes);
    pushToken({
      kind: 'header',
      label: 'Absent',
      offset: cursor,
      length: sizeBytes,
      details: [{ label: 'Value', value: absent.toString() }],
      slice: bytes.subarray(cursor, cursor + sizeBytes),
    });
    cursor += sizeBytes;

    const totalCellSize = readUintBE(bytes, cursor, offsetBytes);
    pushToken({
      kind: 'header',
      label: 'Total cell size',
      offset: cursor,
      length: offsetBytes,
      details: [{ label: 'Value', value: totalCellSize.toString() }],
      slice: bytes.subarray(cursor, cursor + offsetBytes),
    });
    cursor += offsetBytes;

    pushLabel('Roots');
    for (let i = 0; i < Number(roots); i += 1) {
      const rootIndex = readUintBE(bytes, cursor, sizeBytes);
      pushToken({
        kind: 'root',
        label: `Root #${i}`,
        offset: cursor,
        length: sizeBytes,
        details: [{ label: 'Value', value: rootIndex.toString() }],
        slice: bytes.subarray(cursor, cursor + sizeBytes),
      });
      cursor += sizeBytes;
    }

    if (hasIndex) {
      pushLabel('Index');
      for (let i = 0; i < Number(cells); i += 1) {
        const entry = readUintBE(bytes, cursor, offsetBytes);
        pushToken({
          kind: 'index',
          label: `Index #${i}`,
          offset: cursor,
          length: offsetBytes,
          details: [{ label: 'Offset', value: entry.toString() }],
          slice: bytes.subarray(cursor, cursor + offsetBytes),
        });
        cursor += offsetBytes;
      }
    }

    const cellDataOffset = cursor;
    const cellDataLength = Number(totalCellSize);
    const cellData = bytes.subarray(cellDataOffset, cellDataOffset + cellDataLength);
    const cellItems = parseCellDataTokens(cellData, cellDataOffset, Number(cells), sizeBytes);
    items.push(...cellItems.items);
    tokens.push(...cellItems.tokens);
    cursor += cellDataLength;

    if (hasCrc32) {
      pushLabel('CRC32C');
      pushToken({
        kind: 'crc',
        label: 'CRC32C',
        offset: cursor,
        length: 4,
        details: [{ label: 'Checksum', value: formatHex(bytes.subarray(cursor, cursor + 4)) }],
        slice: bytes.subarray(cursor, cursor + 4),
      });
      cursor += 4;
    }

    return {
      sizeBytes,
      offsetBytes,
      hasIndex,
      hasCrc32,
      cellCount: Number(cells),
      rootCount: Number(roots),
    };
  };

  let layoutMeta: {
    sizeBytes: number;
    offsetBytes: number;
    hasIndex: boolean;
    hasCrc32: boolean;
    cellCount: number;
    rootCount: number;
  };
  let format: BocTokenLayout['format'];

  if (magic === 0x68ff65f3) {
    format = 'lean';
    layoutMeta = parseLean(false);
  } else if (magic === 0xacc3a728) {
    format = 'lean_crc';
    layoutMeta = parseLean(true);
  } else if (magic === 0xb5ee9c72) {
    format = 'standard';
    layoutMeta = parseStandard();
  } else {
    throw new Error('Invalid BOC magic.');
  }

  return {
    format,
    totalBytes: bytes.length,
    ...layoutMeta,
    items,
    tokens,
  };
}

function parseCellDataTokens(
  cellData: Uint8Array,
  cellDataOffset: number,
  cells: number,
  sizeBytes: number,
) {
  const items: BocTokenItem[] = [];
  const tokens: BocToken[] = [];

  const pushLabel = (text: string) => {
    items.push({ type: 'label', id: `cell-label-${items.length}`, text });
  };

  const pushToken = (token: Omit<BocToken, 'id' | 'hex'> & { slice: Uint8Array }) => {
    const id = `cell-token-${tokens.length}`;
    const hex = formatHex(token.slice);
    const next: BocToken = { ...token, id, hex };
    tokens.push(next);
    items.push({ type: 'token', token: next });
    return next;
  };

  const pushChunked = (
    kind: BocTokenKind,
    label: string,
    offset: number,
    length: number,
    details: BocTokenDetail[],
    options?: { cell?: number; hint?: string },
  ) => {
    if (length <= 0) return;
    const chunkSize = length > CHUNK_SIZE ? CHUNK_SIZE : length;
    let cursor = 0;
    while (cursor < length) {
      const size = Math.min(chunkSize, length - cursor);
      const rangeLabel = length > chunkSize ? ` [${cursor}-${cursor + size - 1}]` : '';
      const chunkDetails = length > chunkSize
        ? [{ label: 'Range', value: `${cursor}-${cursor + size - 1}` }, ...details]
        : details;
      pushToken({
        kind,
        label: `${label}${rangeLabel}`,
        offset: offset + cursor,
        length: size,
        details: chunkDetails,
        cell: options?.cell,
        hint: options?.hint,
        slice: cellData.subarray(offset + cursor - cellDataOffset, offset + cursor - cellDataOffset + size),
      });
      cursor += size;
    }
  };

  let cursor = 0;
  for (let cellIndex = 0; cellIndex < cells; cellIndex += 1) {
    if (cursor >= cellData.length) {
      throw new Error('Cell data is truncated.');
    }
    pushLabel(`Cell #${cellIndex}`);

    const d1 = cellData[cursor];
    pushToken({
      kind: 'cell-descriptor',
      label: 'Descriptor D1',
      offset: cellDataOffset + cursor,
      length: 1,
      details: [
        { label: 'Refs', value: (d1 & 0x07).toString() },
        { label: 'Exotic', value: d1 & 0x08 ? 'yes' : 'no' },
        { label: 'Has hashes', value: d1 & 0x10 ? 'yes' : 'no' },
        { label: 'Level mask', value: (d1 >> 5).toString() },
      ],
      cell: cellIndex,
      hint: `Cell ${cellIndex} descriptor`,
      slice: cellData.subarray(cursor, cursor + 1),
    });
    cursor += 1;

    if (cursor >= cellData.length) {
      throw new Error('Cell data is truncated.');
    }

    const d2 = cellData[cursor];
    const dataBytes = Math.ceil(d2 / 2);
    const padding = d2 % 2 === 1;
    pushToken({
      kind: 'cell-descriptor',
      label: 'Descriptor D2',
      offset: cellDataOffset + cursor,
      length: 1,
      details: [
        { label: 'Data bytes', value: dataBytes.toString() },
        { label: 'Padding', value: padding ? 'yes' : 'no' },
      ],
      cell: cellIndex,
      hint: `Cell ${cellIndex} data descriptor`,
      slice: cellData.subarray(cursor, cursor + 1),
    });
    cursor += 1;

    const refsCount = d1 & 0x07;
    const levelMask = d1 >> 5;
    const hasHashes = (d1 & 0x10) !== 0;
    const hashCount = hasHashes ? getHashesCountFromMask(levelMask) : 0;

    if (hasHashes) {
      const hashesSize = hashCount * 32;
      for (let i = 0; i < hashCount; i += 1) {
        pushToken({
          kind: 'cell-hash',
          label: `Hash #${i}`,
          offset: cellDataOffset + cursor,
          length: 32,
          details: [{ label: 'Hash', value: formatHex(cellData.subarray(cursor, cursor + 32)) }],
          cell: cellIndex,
          hint: `Cell ${cellIndex} hash`,
          slice: cellData.subarray(cursor, cursor + 32),
        });
        cursor += 32;
      }

      for (let i = 0; i < hashCount; i += 1) {
        pushToken({
          kind: 'cell-depth',
          label: `Depth #${i}`,
          offset: cellDataOffset + cursor,
          length: 2,
          details: [
            {
              label: 'Depth',
              value: readUintBE(cellData, cursor, 2).toString(),
            },
          ],
          cell: cellIndex,
          hint: `Cell ${cellIndex} depth`,
          slice: cellData.subarray(cursor, cursor + 2),
        });
        cursor += 2;
      }

      if (hashesSize + hashCount * 2 === 0) {
        throw new Error('Cell hash section is inconsistent.');
      }
    }

    if (dataBytes > 0) {
      pushChunked(
        'cell-data',
        'Data',
        cellDataOffset + cursor,
        dataBytes,
        [
          { label: 'Bytes', value: dataBytes.toString() },
          { label: 'Padding', value: padding ? 'yes' : 'no' },
        ],
        { cell: cellIndex, hint: `Cell ${cellIndex} data` },
      );
      cursor += dataBytes;
    }

    for (let r = 0; r < refsCount; r += 1) {
      const refValue = readUintBE(cellData, cursor, sizeBytes);
      pushToken({
        kind: 'cell-ref',
        label: `Ref #${r}`,
        offset: cellDataOffset + cursor,
        length: sizeBytes,
        details: [{ label: 'Cell index', value: refValue.toString() }],
        cell: cellIndex,
        hint: `Cell ${cellIndex} reference`,
        slice: cellData.subarray(cursor, cursor + sizeBytes),
      });
      cursor += sizeBytes;
    }
  }

  return { items, tokens };
}
