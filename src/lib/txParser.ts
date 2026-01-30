import { autoDecode, parseBoc } from './boc';
import { getTransactionViewFromCandidates, type TxView } from './tx';

export type ParsedTxItem = {
  index: number;
  boc: string;
  txView: TxView;
};

function collectCells(rootCells: ReturnType<typeof parseBoc>['cells']) {
  const visited = new Set<string>();
  const stack = [...rootCells];
  const all: typeof rootCells = [];
  while (stack.length) {
    const cell = stack.pop();
    if (!cell) continue;
    const hash = cell.hash().toString('hex');
    if (visited.has(hash)) continue;
    visited.add(hash);
    all.push(cell);
    cell.refs.forEach((ref) => stack.push(ref));
  }
  return all;
}

export function parseTransactionList(boc: string): ParsedTxItem[] {
  const { cells } = parseBoc(boc, 'auto');
  const items: ParsedTxItem[] = [];
  const seen = new Set<string>();
  collectCells(cells).forEach((cell) => {
    const auto = autoDecode(cell);
    const txView = getTransactionViewFromCandidates(auto.candidates);
    if (!txView) return;
    if (seen.has(txView.hashHex)) return;
    seen.add(txView.hashHex);
    const singleBoc = cell.toBoc({ idx: false, crc32: true }).toString('base64');
    items.push({ index: items.length, boc: singleBoc, txView });
  });
  items.sort((a, b) => {
    const aLt = BigInt(a.txView.lt);
    const bLt = BigInt(b.txView.lt);
    if (aLt === bLt) return 0;
    return aLt > bLt ? -1 : 1;
  });
  return items.map((item, index) => ({ ...item, index }));
}
