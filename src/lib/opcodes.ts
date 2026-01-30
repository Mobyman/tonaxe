import { Address, ExternalAddress, type Message } from '@ton/core';

import { OPCODE_NAME_MAP } from './opcodesGenerated';

export type OpcodeField = {
  label: string;
  value: string;
};

export type DecodedOpcode = {
  opcode: number;
  opcodeHex: string;
  name: string;
  kind: string;
  fields: OpcodeField[];
};

type OpcodeDecoder = {
  name: string;
  kind: string;
  decode?: (slice: ReturnType<Message['body']['beginParse']>) => OpcodeField[];
};

const OPCODES: Record<number, OpcodeDecoder> = {
  0x0f8a7ea5: {
    name: 'Jetton transfer',
    kind: 'jetton',
    decode: (slice) => {
      const fields: OpcodeField[] = [];
      fields.push({ label: 'query_id', value: slice.loadUintBig(64).toString() });
      fields.push({ label: 'amount', value: slice.loadCoins().toString() });
      fields.push({ label: 'destination', value: formatAddress(slice.loadAddress()) });
      fields.push({
        label: 'response_destination',
        value: formatAddress(slice.loadAddress()),
      });
      const customPayload = slice.loadBit() ? 'ref' : 'none';
      if (customPayload === 'ref') {
        slice.loadRef();
      }
      fields.push({ label: 'custom_payload', value: customPayload });
      fields.push({
        label: 'forward_ton_amount',
        value: slice.loadCoins().toString(),
      });
      const forwardIsRef = slice.loadBit();
      if (forwardIsRef) {
        slice.loadRef();
      }
      fields.push({
        label: 'forward_payload',
        value: forwardIsRef ? 'ref' : `inline (${slice.remainingBits} bits)`,
      });
      return fields;
    },
  },
  0x178d4519: {
    name: 'Jetton internal transfer',
    kind: 'jetton',
    decode: (slice) => {
      const fields: OpcodeField[] = [];
      fields.push({ label: 'query_id', value: slice.loadUintBig(64).toString() });
      fields.push({ label: 'amount', value: slice.loadCoins().toString() });
      fields.push({ label: 'from', value: formatAddress(slice.loadAddress()) });
      fields.push({
        label: 'response_address',
        value: formatAddress(slice.loadAddress()),
      });
      fields.push({
        label: 'forward_ton_amount',
        value: slice.loadCoins().toString(),
      });
      const forwardIsRef = slice.loadBit();
      if (forwardIsRef) {
        slice.loadRef();
      }
      fields.push({
        label: 'forward_payload',
        value: forwardIsRef ? 'ref' : `inline (${slice.remainingBits} bits)`,
      });
      return fields;
    },
  },
  0x7362d09c: {
    name: 'Jetton transfer notification',
    kind: 'jetton',
    decode: (slice) => {
      const fields: OpcodeField[] = [];
      fields.push({ label: 'query_id', value: slice.loadUintBig(64).toString() });
      fields.push({ label: 'amount', value: slice.loadCoins().toString() });
      fields.push({ label: 'sender', value: formatAddress(slice.loadAddress()) });
      const forwardIsRef = slice.loadBit();
      if (forwardIsRef) {
        slice.loadRef();
      }
      fields.push({
        label: 'forward_payload',
        value: forwardIsRef ? 'ref' : `inline (${slice.remainingBits} bits)`,
      });
      return fields;
    },
  },
  0x595f07bc: {
    name: 'Jetton burn',
    kind: 'jetton',
    decode: (slice) => {
      const fields: OpcodeField[] = [];
      fields.push({ label: 'query_id', value: slice.loadUintBig(64).toString() });
      fields.push({ label: 'amount', value: slice.loadCoins().toString() });
      fields.push({
        label: 'response_destination',
        value: formatAddress(slice.loadAddress()),
      });
      const customPayload = slice.loadBit() ? 'ref' : 'none';
      if (customPayload === 'ref') {
        slice.loadRef();
      }
      fields.push({ label: 'custom_payload', value: customPayload });
      return fields;
    },
  },
  0x7bdd97de: {
    name: 'Jetton burn notification',
    kind: 'jetton',
    decode: (slice) => {
      const fields: OpcodeField[] = [];
      fields.push({ label: 'query_id', value: slice.loadUintBig(64).toString() });
      fields.push({ label: 'amount', value: slice.loadCoins().toString() });
      fields.push({ label: 'sender', value: formatAddress(slice.loadAddress()) });
      fields.push({
        label: 'response_destination',
        value: formatAddress(slice.loadAddress()),
      });
      return fields;
    },
  },
  0x5fcc3d14: {
    name: 'NFT transfer',
    kind: 'nft',
    decode: (slice) => {
      const fields: OpcodeField[] = [];
      fields.push({ label: 'query_id', value: slice.loadUintBig(64).toString() });
      fields.push({ label: 'new_owner', value: formatAddress(slice.loadAddress()) });
      fields.push({
        label: 'response_destination',
        value: formatAddress(slice.loadAddress()),
      });
      const customPayload = slice.loadBit() ? 'ref' : 'none';
      if (customPayload === 'ref') {
        slice.loadRef();
      }
      fields.push({ label: 'custom_payload', value: customPayload });
      fields.push({
        label: 'forward_ton_amount',
        value: slice.loadCoins().toString(),
      });
      const forwardIsRef = slice.loadBit();
      if (forwardIsRef) {
        slice.loadRef();
      }
      fields.push({
        label: 'forward_payload',
        value: forwardIsRef ? 'ref' : `inline (${slice.remainingBits} bits)`,
      });
      return fields;
    },
  },
  0x05138d91: {
    name: 'NFT ownership assigned',
    kind: 'nft',
    decode: (slice) => {
      const fields: OpcodeField[] = [];
      fields.push({ label: 'query_id', value: slice.loadUintBig(64).toString() });
      fields.push({
        label: 'prev_owner',
        value: formatAddress(slice.loadAddress()),
      });
      const forwardIsRef = slice.loadBit();
      if (forwardIsRef) {
        slice.loadRef();
      }
      fields.push({
        label: 'forward_payload',
        value: forwardIsRef ? 'ref' : `inline (${slice.remainingBits} bits)`,
      });
      return fields;
    },
  },
};

function formatAddress(value: Address | ExternalAddress | null) {
  if (!value) return 'null';
  if (Address.isAddress(value)) {
    return value.toString({ bounceable: true, urlSafe: true });
  }
  return value.toString();
}

function mergeOpcodeNames(primary: string, generated?: string) {
  if (!generated || generated === primary) return primary;
  return `${primary} (${generated})`;
}

export function getOpcodeName(opcodeHex?: string) {
  if (!opcodeHex) return undefined;
  const parsed = Number.parseInt(opcodeHex.replace(/^0x/i, ''), 16);
  if (!Number.isFinite(parsed)) return undefined;
  const generated = OPCODE_NAME_MAP[parsed]?.length
    ? OPCODE_NAME_MAP[parsed].join(' | ')
    : undefined;
  if (OPCODES[parsed]?.name) return mergeOpcodeNames(OPCODES[parsed]?.name, generated);
  const names = OPCODE_NAME_MAP[parsed];
  if (!names?.length) return undefined;
  return names.join(' | ');
}

export function decodeMessageOpcode(message: Message): DecodedOpcode | null {
  try {
    const slice = message.body.beginParse();
    if (slice.remainingBits < 32) return null;
    const opcode = slice.loadUint(32);
    const definition = OPCODES[opcode];
    const generatedNames = OPCODE_NAME_MAP[opcode];
    const generatedName = generatedNames?.length ? generatedNames.join(' | ') : undefined;
    const opcodeHex = `0x${opcode.toString(16).padStart(8, '0')}`;
    if (!definition) {
      return {
        opcode,
        opcodeHex,
        name: generatedName ?? 'Unknown opcode',
        kind: generatedName ? 'abi' : 'unknown',
        fields: [],
      };
    }
    let fields: OpcodeField[] = [];
    if (definition.decode) {
      try {
        fields = definition.decode(slice);
      } catch {
        fields = [];
      }
    }
    return {
      opcode,
      opcodeHex,
      name: mergeOpcodeNames(definition.name, generatedName),
      kind: definition.kind,
      fields,
    };
  } catch {
    return null;
  }
}
