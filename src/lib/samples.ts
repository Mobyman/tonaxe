import type { LiteClientConfig, LiteServerConfig } from './liteConfig';

export const sampleLiteServer: LiteServerConfig = {
  lite_server: {
    address: '203.0.113.42:19949',
    server_key: {
      pvt_key: 'ip9RsJ/4ByT2l97Gwtb0K3WQty2sLT+kzshyJiJ/6i4=',
      type_id: 1209251014,
    },
  },
};

export const sampleLiteClient: LiteClientConfig = {
  liteservers: [
    {
      ip: 3405803818,
      port: 19949,
      id: {
        '@type': 'pub.ed25519',
        key: '+NOeUVH2/riUaMfQclvRrz4E39HJSjH59XJl4COU6Kc=',
      },
    },
  ],
};

export const sampleLiteServerText = JSON.stringify(sampleLiteServer, null, 2);
export const sampleLiteClientText = JSON.stringify(sampleLiteClient, null, 2);

export const sampleAddress = {
  bounceable: 'EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqB2N',
  unbounceable: 'UQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqEBI',
  raw: '0:83dfd552e63729b472fcbcc8c45ebcc6691702558b68ec7527e1ba403a0f31a8',
};

export const sampleJettonMasterAddress =
  'EQA4pCk0yK-JCwFD4Nl5ZE4pmlg4DkK-1Ou4HAUQ6RObZNMi';
export const sampleNftItemAddress =
  'EQB43-VCmf17O7YMd51fAvOjcMkCw46N_3JMCoegH_ZDo40e';

export const sampleBocBase64 =
  'te6cckEBAQEASwAAkmIAbXy7p0UTbsUcQe7Iw+zi1sb0NSe68UqRzRrDJtjI8H/AbwW1nTsgAAAAAAAAAAAAAAAAAAAAAAAAAFRvbmF4ZSBzYW1wbGXchX9U';
export const sampleBocHex =
  'b5ee9c7241010101004b00009262006d7cbba745136ec51c41eec8c3ece2d6c6f43527baf14a91cd1ac326d8c8f07fc06f05b59d3b2000000000000000000000000000000000000000546f6e6178652073616d706c65dc857f54';

export const sampleTxBocBase64 =
  'te6cckEBBAEApwADr3AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFAgBAgMAASAAgnIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMAAhC4qqY=';
export const sampleTxBocHex =
  'b5ee9c724101040100a70003af70000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001408010203000120008272000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003000210b8aaa6';

export const sampleCellBitsText = 'Tonaxe sample';
export const sampleCellBitsEncoding = 'utf8' as const;

export const sampleStackJson = JSON.stringify(
  [
    { type: 'int', value: '123' },
    { type: 'null' },
    { type: 'cell', boc: sampleBocBase64 },
  ],
  null,
  2,
);

export const sampleStateInitCodeBoc = sampleBocBase64;
export const sampleStateInitDataBoc = '';

export const sampleStorageBagId =
  '7fea7af2325f0a5b6908939c9d72f92db4c0ca52cca8ce2c48bb2708bf188541';
