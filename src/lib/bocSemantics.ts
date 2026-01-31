import { type Cell, type Message, type Transaction } from '@ton/core';

import { autoDecode, serializeValue, type DecodeCandidate } from './boc';
import { describeExoticCell } from './exotic';
import { decodeMessageOpcode } from './opcodes';
import { buildMessageView, buildTransactionView, type TxMessageView, type TxView } from './tx';

export type CellSemantic =
  | {
      kind: 'exotic';
      title: string;
      payload: string;
      details: Array<{ label: string; value: string }>;
    }
  | {
      kind: 'transaction';
      title: string;
      txView: TxView;
      details: Array<{ label: string; value: string }>;
    }
  | {
      kind: 'message';
      title: string;
      message: TxMessageView;
      details: Array<{ label: string; value: string }>;
    }
  | {
      kind: 'other';
      title: string;
      payload: string;
      details: Array<{ label: string; value: string }>;
    };

function getBestCandidate(candidates: DecodeCandidate[]) {
  const strict = candidates.find((item) => item.ok && item.strict);
  if (strict) return strict;
  return candidates.find((item) => item.ok) ?? null;
}

function formatDetails(details: Array<{ label: string; value: string | undefined }>) {
  return details
    .filter((item) => item.value !== undefined && item.value !== '')
    .map((item) => ({ label: item.label, value: item.value ?? '' }));
}

export function getCellSemantics(cell: Cell): CellSemantic | null {
  if (cell.isExotic) {
    const exotic = describeExoticCell(cell);
    const payload = JSON.stringify(
      {
        type: exotic.typeName,
        typeId: exotic.typeId,
        details: exotic.payload ?? null,
        error: exotic.error ?? null,
      },
      null,
      2,
    );
    return {
      kind: 'exotic',
      title: `Exotic: ${exotic.typeName}`,
      payload,
      details: formatDetails([
        { label: 'Type id', value: exotic.typeId >= 0 ? `0x${exotic.typeId.toString(16)}` : undefined },
        { label: 'Bits', value: cell.bits.length.toString() },
        { label: 'Refs', value: cell.refs.length.toString() },
        ...exotic.details,
      ]),
    };
  }

  const auto = autoDecode(cell);
  const candidate = auto.selected ?? getBestCandidate(auto.candidates);
  if (!candidate || !candidate.ok || !candidate.data) return null;

  if (candidate.id === 'transaction') {
    const txView = buildTransactionView(candidate.data as Transaction);
    return {
      kind: 'transaction',
      title: candidate.label,
      txView,
      details: formatDetails([
        { label: 'Hash', value: txView.hashHex },
        { label: 'LT', value: txView.lt },
        { label: 'Now', value: txView.now.toString() },
        { label: 'Total fees', value: txView.totalFees },
        { label: 'Description', value: txView.descriptionType },
        { label: 'In opcode', value: txView.inMessage?.opcodeHex },
        { label: 'Out messages', value: txView.outMessages.length.toString() },
      ]),
    };
  }

  if (candidate.id === 'message' || candidate.id === 'messageRelaxed') {
    const rawMessage = candidate.data as Message;
    const message = buildMessageView(
      candidate.data as Message,
      'in',
    );
    const decodedOpcode = decodeMessageOpcode(rawMessage);
    return {
      kind: 'message',
      title: candidate.label,
      message,
      details: formatDetails([
        { label: 'Type', value: message.type },
        { label: 'From', value: message.from },
        { label: 'To', value: message.to },
        { label: 'Value', value: message.value },
        { label: 'Opcode', value: message.opcodeHex },
        { label: 'Opcode name', value: decodedOpcode?.name },
        { label: 'Body bits', value: message.bodyBits.toString() },
        { label: 'Body refs', value: message.bodyRefs.toString() },
        ...((decodedOpcode?.fields ?? []).slice(0, 6)),
      ]),
    };
  }

  const payload = JSON.stringify(serializeValue(candidate.data), null, 2);
  return {
    kind: 'other',
    title: candidate.label,
    payload,
    details: formatDetails([
      { label: 'Decoder', value: candidate.label },
      { label: 'Strict', value: candidate.strict ? 'yes' : 'no' },
      {
        label: 'Remaining bits/refs',
        value: `${candidate.remainingBits} bits / ${candidate.remainingRefs} refs`,
      },
    ]),
  };
}
