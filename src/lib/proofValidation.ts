import { CellType } from '@ton/core';

import { parseBoc } from './boc';

export type ProofStatus = 'valid' | 'mismatch' | 'unknown' | 'invalid';

export type ProofCheck = {
  status: ProofStatus;
  message: string;
  expectedHash?: string | null;
  refHash?: string | null;
  cellType?: string;
};

export type ExpectedHash = { label: string; hash: string };

function describeCellType(type: CellType) {
  return CellType[type] ?? `Type ${type}`;
}

function normalizeExpectedList(items: ExpectedHash[]) {
  const seen = new Set<string>();
  const list: ExpectedHash[] = [];
  items.forEach((item) => {
    const hash = item.hash?.toLowerCase();
    if (!hash || seen.has(hash)) return;
    seen.add(hash);
    list.push({ ...item, hash });
  });
  return list;
}

export function validateProof(boc: string, expectedHashes: ExpectedHash[]): ProofCheck {
  try {
    const { cells } = parseBoc(boc, 'auto');
    const root = cells[0];
    const cellType = describeCellType(root.type);
    const proofCells = cells.filter(
      (cell) => cell.type === CellType.MerkleProof || cell.type === CellType.MerkleUpdate,
    );
    const proofRefs = proofCells
      .flatMap((cell) => {
        if (cell.type === CellType.MerkleUpdate) {
          return [
            cell.refs[0]?.hash(0).toString('hex') ?? null,
            cell.refs[1]?.hash(0).toString('hex') ?? null,
          ];
        }
        return [cell.refs[0]?.hash(0).toString('hex') ?? null];
      })
      .filter((hash): hash is string => Boolean(hash));
    const expected = normalizeExpectedList(expectedHashes);

    if (!proofCells.length) {
      return {
        status: 'unknown',
        message: 'Parsed, but no Merkle proof cells were found.',
        expectedHash: expected[0]?.hash ?? null,
        refHash: proofRefs[0] ?? null,
        cellType,
      };
    }
    if (!expected.length) {
      return {
        status: 'unknown',
        message: 'Merkle proof found, but no matching block id was detected to verify against.',
        expectedHash: null,
        refHash: proofRefs[0] ?? null,
        cellType,
      };
    }
    for (const candidate of expected) {
      if (proofRefs.some((hash) => hash.toLowerCase() === candidate.hash)) {
        return {
          status: 'valid',
          message: `Proof ref hash matches ${candidate.label}.`,
          expectedHash: candidate.hash,
          refHash: candidate.hash,
          cellType,
        };
      }
    }
    return {
      status: 'mismatch',
      message: 'No Merkle proof matched the block hashes.',
      expectedHash: expected[0]?.hash ?? null,
      refHash: proofRefs[0] ?? null,
      cellType,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to parse proof BOC.';
    return {
      status: 'invalid',
      message,
      expectedHash: expectedHashes[0]?.hash ?? null,
      refHash: null,
      cellType: undefined,
    };
  }
}
