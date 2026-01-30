import { keyPairFromSecretKey, keyPairFromSeed } from '@ton/crypto';
import { Buffer } from 'buffer';

type LiteServerKey = {
  pvt_key: string;
  type_id?: number;
};

type LiteServer = {
  address: string;
  server_key: LiteServerKey;
};

export type LiteServerConfig = {
  lite_server: LiteServer;
};

export type LiteClientConfig = {
  liteservers: Array<{
    ip: number;
    port: number;
    id: {
      '@type': 'pub.ed25519';
      key: string;
    };
  }>;
};

export function convertLiteServerToLiteClient(
  input: LiteServerConfig,
): LiteClientConfig {
  const liteServer = input.lite_server;

  if (!liteServer?.address) {
    throw new Error('Missing lite_server.address');
  }

  if (!liteServer.server_key?.pvt_key) {
    throw new Error('Missing lite_server.server_key.pvt_key');
  }

  const { host, port } = parseAddress(liteServer.address);
  const ip = ipToInt(host);
  const publicKey = derivePublicKey(liteServer.server_key.pvt_key);

  return {
    liteservers: [
      {
        ip,
        port,
        id: {
          '@type': 'pub.ed25519',
          key: publicKey,
        },
      },
    ],
  };
}

function parseAddress(address: string): { host: string; port: number } {
  const [host, portRaw] = address.split(':');

  if (!host || !portRaw) {
    throw new Error('Invalid address format. Expected "ip:port"');
  }

  const port = Number(portRaw);

  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('Invalid port number');
  }

  return { host, port };
}

function ipToInt(ip: string): number {
  const parts = ip.split('.').map((part) => Number(part));

  if (parts.length !== 4 || parts.some((part) => !isValidOctet(part))) {
    throw new Error('Invalid IPv4 address');
  }

  const [a, b, c, d] = parts;
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

function isValidOctet(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 255;
}

function derivePublicKey(privateKeyBase64: string): string {
  const privateKey = Buffer.from(privateKeyBase64, 'base64');

  if (privateKey.length === 32) {
    return Buffer.from(keyPairFromSeed(privateKey).publicKey).toString('base64');
  }

  if (privateKey.length === 64) {
    return Buffer.from(keyPairFromSecretKey(privateKey).publicKey).toString('base64');
  }

  throw new Error('Unsupported private key length. Expected 32 or 64 bytes');
}
