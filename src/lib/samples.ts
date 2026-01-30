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
  bounceable: 'EQDa-XdOiibdijiD3ZGH2cWtjehqT3XilSOaNYZNsZHg_8QM',
  unbounceable: 'UQDa-XdOiibdijiD3ZGH2cWtjehqT3XilSOaNYZNsZHg_5nJ',
  raw: '0:daf9774e8a26dd8a3883dd9187d9c5ad8de86a4f75e295239a35864db191e0ff',
};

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
