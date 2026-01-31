import { BitReader, type Cell, exoticMerkleProof, exoticMerkleUpdate, exoticPruned } from '@ton/core';

type ExoticDescription = {
  typeId: number;
  typeName: string;
  details: Array<{ label: string; value: string }>;
  payload?: Record<string, unknown>;
  error?: string;
};

function toHex(value: Buffer) {
  return value.toString('hex');
}

function toBase64(value: Buffer) {
  return value.toString('base64');
}

export function describeExoticCell(cell: Cell): ExoticDescription {
  try {
    const reader = new BitReader(cell.bits);
    const typeId = reader.loadUint(8);

    if (typeId === 1) {
      const pruned = exoticPruned(cell.bits, cell.refs);
      const levels = pruned.pruned.map((item, index) => ({
        level: index + 1,
        depth: item.depth,
        hashHex: toHex(item.hash),
        hashBase64: toBase64(item.hash),
      }));
      return {
        typeId,
        typeName: 'Pruned branch',
        details: [
          { label: 'Mask', value: `0x${pruned.mask.toString(16)}` },
          { label: 'Levels', value: pruned.pruned.length.toString() },
        ],
        payload: { levels },
      };
    }

    if (typeId === 2) {
      const libraryHash = reader.loadBuffer(32);
      return {
        typeId,
        typeName: 'Library',
        details: [
          { label: 'Hash (hex)', value: toHex(libraryHash) },
          { label: 'Hash (base64)', value: toBase64(libraryHash) },
        ],
        payload: {
          hashHex: toHex(libraryHash),
          hashBase64: toBase64(libraryHash),
        },
      };
    }

    if (typeId === 3) {
      const proof = exoticMerkleProof(cell.bits, cell.refs);
      const ref = cell.refs[0];
      return {
        typeId,
        typeName: 'Merkle proof',
        details: [
          { label: 'Proof depth', value: proof.proofDepth.toString() },
          { label: 'Proof hash (hex)', value: toHex(proof.proofHash) },
          { label: 'Ref depth', value: ref ? ref.depth(0).toString() : '0' },
          { label: 'Ref hash (hex)', value: ref ? toHex(ref.hash(0)) : '' },
        ],
        payload: {
          proofDepth: proof.proofDepth,
          proofHashHex: toHex(proof.proofHash),
          proofHashBase64: toBase64(proof.proofHash),
          refDepth: ref ? ref.depth(0) : null,
          refHashHex: ref ? toHex(ref.hash(0)) : null,
          refHashBase64: ref ? toBase64(ref.hash(0)) : null,
        },
      };
    }

    if (typeId === 4) {
      const update = exoticMerkleUpdate(cell.bits, cell.refs);
      const ref0 = cell.refs[0];
      const ref1 = cell.refs[1];
      return {
        typeId,
        typeName: 'Merkle update',
        details: [
          { label: 'Old depth', value: update.proofDepth1.toString() },
          { label: 'Old hash (hex)', value: toHex(update.proofHash1) },
          { label: 'New depth', value: update.proofDepth2.toString() },
          { label: 'New hash (hex)', value: toHex(update.proofHash2) },
        ],
        payload: {
          oldDepth: update.proofDepth1,
          oldHashHex: toHex(update.proofHash1),
          oldHashBase64: toBase64(update.proofHash1),
          newDepth: update.proofDepth2,
          newHashHex: toHex(update.proofHash2),
          newHashBase64: toBase64(update.proofHash2),
          ref0Depth: ref0 ? ref0.depth(0) : null,
          ref0HashHex: ref0 ? toHex(ref0.hash(0)) : null,
          ref1Depth: ref1 ? ref1.depth(0) : null,
          ref1HashHex: ref1 ? toHex(ref1.hash(0)) : null,
        },
      };
    }

    return {
      typeId,
      typeName: `Unknown (${typeId})`,
      details: [],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to parse exotic cell';
    return {
      typeId: -1,
      typeName: 'Invalid exotic cell',
      details: [],
      error: message,
    };
  }
}
