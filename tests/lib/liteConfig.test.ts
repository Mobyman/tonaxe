import { describe, expect, it } from 'vitest';

import { convertLiteServerToLiteClient } from '../../src/lib/liteConfig';
import { sampleLiteServer } from '../../src/lib/samples';

describe('liteConfig', () => {
  it('converts lite server config to lite client config', () => {
    const converted = convertLiteServerToLiteClient(sampleLiteServer);
    expect(converted.liteservers).toHaveLength(1);
    const [server] = converted.liteservers;
    const expectedIp = ((203 << 24) | (0 << 16) | (113 << 8) | 42) >>> 0;
    expect(server.ip).toBe(expectedIp);
    expect(server.port).toBe(19949);
    expect(server.id['@type']).toBe('pub.ed25519');
    expect(typeof server.id.key).toBe('string');
  });

  it('throws for missing address', () => {
    expect(() =>
      convertLiteServerToLiteClient({
        // @ts-expect-error testing invalid input
        lite_server: { server_key: { pvt_key: 'abc' } },
      }),
    ).toThrow(/address/i);
  });
});
