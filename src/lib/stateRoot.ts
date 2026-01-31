import { CellType, exoticMerkleUpdate } from '@ton/core';

import { parseBoc } from './boc';

export function extractStateRootFromBlockLikeBoc(boc: string): string | null {
  if (!boc) return null;
  const { cells } = parseBoc(boc, 'auto');
  if (!cells.length) return null;

  let blockCell = cells[0];
  if (blockCell.type === CellType.MerkleProof || blockCell.type === CellType.MerkleUpdate) {
    blockCell = blockCell.refs[0] ?? blockCell;
  }

  if (!blockCell.refs || blockCell.refs.length < 3) return null;
  const stateUpdate = blockCell.refs[2];
  if (stateUpdate.type !== CellType.MerkleUpdate) return null;

  const update = exoticMerkleUpdate(stateUpdate.bits, stateUpdate.refs);
  return update.proofHash2.toString('hex');
}
