import { type Message, type Transaction } from '@ton/core';

import { autoDecode, parseBoc, type BocFormatPreference } from './boc';
import { decodeMessageOpcode } from './opcodes';
import { buildMessageView, buildTransactionView, type TxMessageView, type TxView } from './tx';

export type TracePhase = {
  id: string;
  title: string;
  status: 'ok' | 'warn' | 'fail' | 'skip';
  details: Array<{ label: string; value: string }>;
};

export type TraceOpcode = {
  direction: 'in' | 'out';
  index?: number;
  opcodeHex?: string;
  opcodeName?: string;
  messageType: string;
  from?: string;
  to?: string;
  value?: string;
  fields: Array<{ label: string; value: string }>;
};

export type TraceView =
  | {
      kind: 'tx';
      txView: TxView;
      phases: TracePhase[];
      opcodes: TraceOpcode[];
      tvm?: TracePhase | null;
    }
  | {
      kind: 'message';
      messageView: TxMessageView;
      phases: TracePhase[];
      opcodes: TraceOpcode[];
      tvm?: null;
    };

function formatCoins(value: unknown) {
  if (value === undefined || value === null) return undefined;
  return typeof value === 'bigint' ? value.toString() : String(value);
}

function formatBig(value: unknown) {
  if (value === undefined || value === null) return undefined;
  return typeof value === 'bigint' ? value.toString() : String(value);
}

function formatDetails(details: Array<{ label: string; value: string | undefined }>) {
  return details
    .filter((item) => item.value !== undefined && item.value !== '')
    .map((item) => ({ label: item.label, value: item.value ?? '' }));
}

function getPhaseStatus(value: boolean | undefined, fallback: TracePhase['status']) {
  if (value === undefined) return fallback;
  return value ? 'ok' : 'fail';
}

function buildOpcodeForMessage(message: Message, view: TxMessageView): TraceOpcode {
  const opcode = decodeMessageOpcode(message);
  return {
    direction: view.direction,
    index: view.index,
    opcodeHex: view.opcodeHex,
    opcodeName: view.opcodeName ?? opcode?.name,
    messageType: view.type,
    from: view.from,
    to: view.to,
    value: view.value,
    fields: opcode?.fields ?? [],
  };
}

function buildOpcodes(tx: Transaction): TraceOpcode[] {
  const messages: Array<{ message: Message; view: TxMessageView }> = [];
  if (tx.inMessage) {
    messages.push({
      message: tx.inMessage,
      view: buildMessageView(tx.inMessage, 'in'),
    });
  }
  Array.from(tx.outMessages, ([index, message]) => {
    messages.push({
      message,
      view: buildMessageView(message, 'out', index),
    });
  });

  return messages.map(({ message, view }) => buildOpcodeForMessage(message, view));
}

function buildPhases(tx: Transaction): TracePhase[] {
  const phases: TracePhase[] = [];
  const desc = tx.description;

  if (desc.type === 'generic') {
    if (desc.storagePhase) {
      phases.push({
        id: 'storage',
        title: 'Storage phase',
        status: 'ok',
        details: formatDetails([
          {
            label: 'Collected',
            value: formatCoins(desc.storagePhase.storageFeesCollected),
          },
          {
            label: 'Due',
            value: formatCoins(desc.storagePhase.storageFeesDue),
          },
          {
            label: 'Status change',
            value: desc.storagePhase.statusChange,
          },
        ]),
      });
    }

    if (desc.creditPhase) {
      phases.push({
        id: 'credit',
        title: 'Credit phase',
        status: 'ok',
        details: formatDetails([
          {
            label: 'Due fees collected',
            value: formatCoins(desc.creditPhase.dueFeesColelcted),
          },
          { label: 'Credit', value: formatCoins(desc.creditPhase.credit.coins) },
        ]),
      });
    }

    const compute = desc.computePhase;
    if (compute.type === 'skipped') {
      phases.push({
        id: 'compute',
        title: 'Compute phase',
        status: 'skip',
        details: [{ label: 'Reason', value: compute.reason }],
      });
    } else {
      phases.push({
        id: 'compute',
        title: 'Compute phase',
        status: getPhaseStatus(compute.success, 'warn'),
        details: formatDetails([
          { label: 'Success', value: compute.success ? 'yes' : 'no' },
          { label: 'Gas fees', value: formatCoins(compute.gasFees) },
          { label: 'Gas used', value: formatBig(compute.gasUsed) },
          { label: 'Gas limit', value: formatBig(compute.gasLimit) },
          { label: 'Gas credit', value: formatBig(compute.gasCredit) },
          { label: 'VM steps', value: compute.vmSteps.toString() },
          { label: 'Exit code', value: compute.exitCode.toString() },
          { label: 'Exit arg', value: formatBig(compute.exitArg) },
          { label: 'Mode', value: compute.mode.toString() },
          { label: 'Account activated', value: compute.accountActivated ? 'yes' : 'no' },
          { label: 'Message state used', value: compute.messageStateUsed ? 'yes' : 'no' },
        ]),
      });
    }

    if (desc.actionPhase) {
      phases.push({
        id: 'action',
        title: 'Action phase',
        status: getPhaseStatus(desc.actionPhase.success, 'warn'),
        details: formatDetails([
          { label: 'Success', value: desc.actionPhase.success ? 'yes' : 'no' },
          { label: 'Valid', value: desc.actionPhase.valid ? 'yes' : 'no' },
          { label: 'No funds', value: desc.actionPhase.noFunds ? 'yes' : 'no' },
          { label: 'Result code', value: desc.actionPhase.resultCode.toString() },
          { label: 'Result arg', value: formatBig(desc.actionPhase.resultArg) },
          { label: 'Total actions', value: desc.actionPhase.totalActions.toString() },
          { label: 'Skipped actions', value: desc.actionPhase.skippedActions.toString() },
          { label: 'Messages created', value: desc.actionPhase.messagesCreated.toString() },
          { label: 'Total fwd fees', value: formatCoins(desc.actionPhase.totalFwdFees) },
          { label: 'Total action fees', value: formatCoins(desc.actionPhase.totalActionFees) },
          {
            label: 'Message size',
            value: `${desc.actionPhase.totalMessageSize.bits} bits / ${desc.actionPhase.totalMessageSize.cells} cells`,
          },
        ]),
      });
    }

    if (desc.bouncePhase) {
      const bounce = desc.bouncePhase;
      const bounceDetails: Array<{ label: string; value: string | undefined }> = [
        { label: 'Type', value: bounce.type },
      ];
      if (bounce.type === 'ok') {
        bounceDetails.push(
          { label: 'Message fees', value: formatCoins(bounce.messageFees) },
          { label: 'Forward fees', value: formatCoins(bounce.forwardFees) },
          {
            label: 'Message size',
            value: `${bounce.messageSize.bits} bits / ${bounce.messageSize.cells} cells`,
          },
        );
      } else if (bounce.type === 'no-funds') {
        bounceDetails.push(
          {
            label: 'Required forward fees',
            value: formatCoins(bounce.requiredForwardFees),
          },
          {
            label: 'Message size',
            value: `${bounce.messageSize.bits} bits / ${bounce.messageSize.cells} cells`,
          },
        );
      }
      phases.push({
        id: 'bounce',
        title: 'Bounce phase',
        status:
          bounce.type === 'ok'
            ? 'ok'
            : bounce.type === 'no-funds'
              ? 'warn'
              : 'fail',
        details: formatDetails(bounceDetails),
      });
    }

    phases.push({
      id: 'flags',
      title: 'Flags',
      status: desc.aborted ? 'warn' : 'ok',
      details: [
        { label: 'Credit first', value: desc.creditFirst ? 'yes' : 'no' },
        { label: 'Aborted', value: desc.aborted ? 'yes' : 'no' },
        { label: 'Destroyed', value: desc.destroyed ? 'yes' : 'no' },
      ],
    });

    return phases;
  }

  if (desc.type === 'storage') {
    phases.push({
      id: 'storage',
      title: 'Storage phase',
      status: 'ok',
      details: formatDetails([
        { label: 'Collected', value: formatCoins(desc.storagePhase.storageFeesCollected) },
        { label: 'Due', value: formatCoins(desc.storagePhase.storageFeesDue) },
        { label: 'Status change', value: desc.storagePhase.statusChange },
      ]),
    });
    return phases;
  }

  if (desc.type === 'tick-tock') {
    phases.push({
      id: 'ticktock',
      title: desc.isTock ? 'Tock' : 'Tick',
      status: 'ok',
      details: [
        { label: 'Type', value: desc.isTock ? 'tock' : 'tick' },
        { label: 'Aborted', value: desc.aborted ? 'yes' : 'no' },
      ],
    });
    phases.push({
      id: 'storage',
      title: 'Storage phase',
      status: 'ok',
      details: formatDetails([
        { label: 'Collected', value: formatCoins(desc.storagePhase.storageFeesCollected) },
        { label: 'Due', value: formatCoins(desc.storagePhase.storageFeesDue) },
        { label: 'Status change', value: desc.storagePhase.statusChange },
      ]),
    });
    const compute = desc.computePhase;
    if (compute.type === 'skipped') {
      phases.push({
        id: 'compute',
        title: 'Compute phase',
        status: 'skip',
        details: [{ label: 'Reason', value: compute.reason }],
      });
    } else {
      phases.push({
        id: 'compute',
        title: 'Compute phase',
        status: getPhaseStatus(compute.success, 'warn'),
        details: formatDetails([
          { label: 'Success', value: compute.success ? 'yes' : 'no' },
          { label: 'Gas fees', value: formatCoins(compute.gasFees) },
          { label: 'Gas used', value: formatBig(compute.gasUsed) },
          { label: 'Gas limit', value: formatBig(compute.gasLimit) },
          { label: 'Gas credit', value: formatBig(compute.gasCredit) },
          { label: 'VM steps', value: compute.vmSteps.toString() },
          { label: 'Exit code', value: compute.exitCode.toString() },
        ]),
      });
    }
    if (desc.actionPhase) {
      phases.push({
        id: 'action',
        title: 'Action phase',
        status: getPhaseStatus(desc.actionPhase.success, 'warn'),
        details: formatDetails([
          { label: 'Success', value: desc.actionPhase.success ? 'yes' : 'no' },
          { label: 'Total actions', value: desc.actionPhase.totalActions.toString() },
          { label: 'Messages created', value: desc.actionPhase.messagesCreated.toString() },
          { label: 'Total fwd fees', value: formatCoins(desc.actionPhase.totalFwdFees) },
        ]),
      });
    }
    phases.push({
      id: 'flags',
      title: 'Flags',
      status: desc.aborted ? 'warn' : 'ok',
      details: [
        { label: 'Aborted', value: desc.aborted ? 'yes' : 'no' },
        { label: 'Destroyed', value: desc.destroyed ? 'yes' : 'no' },
      ],
    });
    return phases;
  }

  if (desc.type === 'split-prepare') {
    phases.push({
      id: 'split',
      title: 'Split prepare',
      status: 'ok',
      details: formatDetails([
        {
          label: 'Shard prefix length',
          value: desc.splitInfo.currentShardPrefixLength.toString(),
        },
        {
          label: 'Split depth',
          value: desc.splitInfo.accountSplitDepth.toString(),
        },
      ]),
    });
    if (desc.storagePhase) {
      phases.push({
        id: 'storage',
        title: 'Storage phase',
        status: 'ok',
        details: formatDetails([
          { label: 'Collected', value: formatCoins(desc.storagePhase.storageFeesCollected) },
          { label: 'Due', value: formatCoins(desc.storagePhase.storageFeesDue) },
          { label: 'Status change', value: desc.storagePhase.statusChange },
        ]),
      });
    }
    const compute = desc.computePhase;
    if (compute.type === 'skipped') {
      phases.push({
        id: 'compute',
        title: 'Compute phase',
        status: 'skip',
        details: [{ label: 'Reason', value: compute.reason }],
      });
    } else {
      phases.push({
        id: 'compute',
        title: 'Compute phase',
        status: getPhaseStatus(compute.success, 'warn'),
        details: formatDetails([
          { label: 'Success', value: compute.success ? 'yes' : 'no' },
          { label: 'Gas fees', value: formatCoins(compute.gasFees) },
          { label: 'Gas used', value: formatBig(compute.gasUsed) },
          { label: 'Gas limit', value: formatBig(compute.gasLimit) },
          { label: 'VM steps', value: compute.vmSteps.toString() },
          { label: 'Exit code', value: compute.exitCode.toString() },
        ]),
      });
    }
    if (desc.actionPhase) {
      phases.push({
        id: 'action',
        title: 'Action phase',
        status: getPhaseStatus(desc.actionPhase.success, 'warn'),
        details: formatDetails([
          { label: 'Success', value: desc.actionPhase.success ? 'yes' : 'no' },
          { label: 'Total actions', value: desc.actionPhase.totalActions.toString() },
          { label: 'Messages created', value: desc.actionPhase.messagesCreated.toString() },
        ]),
      });
    }
    phases.push({
      id: 'flags',
      title: 'Flags',
      status: desc.aborted ? 'warn' : 'ok',
      details: [
        { label: 'Aborted', value: desc.aborted ? 'yes' : 'no' },
        { label: 'Destroyed', value: desc.destroyed ? 'yes' : 'no' },
      ],
    });
    return phases;
  }

  if (desc.type === 'split-install') {
    phases.push({
      id: 'split',
      title: 'Split install',
      status: desc.installed ? 'ok' : 'warn',
      details: formatDetails([
        {
          label: 'Shard prefix length',
          value: desc.splitInfo.currentShardPrefixLength.toString(),
        },
        {
          label: 'Split depth',
          value: desc.splitInfo.accountSplitDepth.toString(),
        },
        { label: 'Installed', value: desc.installed ? 'yes' : 'no' },
      ]),
    });
    return phases;
  }

  return phases;
}

function buildTvmPhase(tx: Transaction): TracePhase | null {
  const desc = tx.description as { computePhase?: any; type?: string };
  if (!desc.computePhase) return null;
  const compute = desc.computePhase;
  if (compute.type === 'skipped') {
    return {
      id: 'tvm',
      title: 'TVM',
      status: 'skip',
      details: [{ label: 'Reason', value: compute.reason }],
    };
  }
  return {
    id: 'tvm',
    title: 'TVM',
    status: getPhaseStatus(compute.success, 'warn'),
    details: formatDetails([
      { label: 'Success', value: compute.success ? 'yes' : 'no' },
      { label: 'Exit code', value: compute.exitCode?.toString() },
      { label: 'Exit arg', value: compute.exitArg ? formatBig(compute.exitArg) : undefined },
      { label: 'VM steps', value: compute.vmSteps?.toString() },
      { label: 'Gas fees', value: formatCoins(compute.gasFees) },
      { label: 'Gas used', value: formatBig(compute.gasUsed) },
      { label: 'Gas limit', value: formatBig(compute.gasLimit) },
      { label: 'Gas credit', value: formatBig(compute.gasCredit) },
      { label: 'Mode', value: compute.mode ? compute.mode.toString() : undefined },
      {
        label: 'Account activated',
        value: compute.accountActivated ? 'yes' : compute.accountActivated === false ? 'no' : undefined,
      },
      {
        label: 'Message state used',
        value: compute.messageStateUsed ? 'yes' : compute.messageStateUsed === false ? 'no' : undefined,
      },
    ]),
  };
}

function findTransaction(cells: ReturnType<typeof parseBoc>['cells']) {
  for (const cell of cells) {
    const decoded = autoDecode(cell);
    const candidate = decoded.candidates.find(
      (item) => item.ok && item.id === 'transaction' && item.data,
    );
    if (candidate?.data) {
      return candidate.data as Transaction;
    }
  }
  return null;
}

function findMessage(cells: ReturnType<typeof parseBoc>['cells']) {
  for (const cell of cells) {
    const decoded = autoDecode(cell);
    const candidate = decoded.candidates.find(
      (item) =>
        item.ok &&
        (item.id === 'message' || item.id === 'messageRelaxed') &&
        item.data,
    );
    if (candidate?.data) {
      return candidate.data as Message;
    }
  }
  return null;
}

export function buildTraceFromBoc(input: string, format: BocFormatPreference): TraceView {
  const { cells } = parseBoc(input, format);
  const tx = findTransaction(cells);
  if (!tx) {
    const message = findMessage(cells);
    if (!message) {
      throw new Error('No transaction or message found in BOC.');
    }
    const messageView = buildMessageView(message, 'in');
    return {
      kind: 'message',
      messageView,
      phases: [],
      opcodes: [buildOpcodeForMessage(message, messageView)],
      tvm: null,
    };
  }
  return {
    kind: 'tx',
    txView: buildTransactionView(tx),
    phases: buildPhases(tx),
    opcodes: buildOpcodes(tx),
    tvm: buildTvmPhase(tx),
  };
}
