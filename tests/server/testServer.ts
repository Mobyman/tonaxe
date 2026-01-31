import { request } from 'node:http';

import { server } from '../../server/index.cjs';

type JsonResponse<T> = { status: number; body: T };

export async function startTestServer() {
  let baseUrl = '';
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        baseUrl = `http://127.0.0.1:${address.port}`;
      }
      resolve();
    });
  });

  const close = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

  return { baseUrl, close };
}

export function postJson<T>(baseUrl: string, path: string, payload: unknown) {
  const body = JSON.stringify(payload);
  return new Promise<JsonResponse<T>>((resolve, reject) => {
    const req = request(
      `${baseUrl}${path}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 0, body: JSON.parse(data) });
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}
