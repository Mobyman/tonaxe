import { describe, expect, it } from 'vitest';

import {
  applyPathParams,
  coerceQueryValue,
  normalizeOpenApi,
  normalizeSchema,
  normalizeSwagger,
  resolveRef,
} from '../../server/index.cjs';

describe('server schema helpers', () => {
  it('normalizes schema and resolves refs', () => {
    const spec = {
      components: {
        schemas: {
          Id: { type: 'string', format: 'uuid' },
        },
      },
    };
    const ref = resolveRef(spec, '#/components/schemas/Id');
    expect(ref).toEqual({ type: 'string', format: 'uuid' });

    const normalized = normalizeSchema({ $ref: '#/components/schemas/Id' });
    expect(normalized).toEqual({ ref: '#/components/schemas/Id' });
  });

  it('normalizes OpenAPI specs', () => {
    const spec = {
      info: { title: 'Test', version: '1.0.0' },
      paths: {
        '/v1/items/{id}': {
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          ],
          get: {
            summary: 'Get item',
            operationId: 'getItem',
            parameters: [
              { name: 'q', in: 'query', required: false, schema: { type: 'string' } },
            ],
          },
        },
      },
    };

    const normalized = normalizeOpenApi(spec);
    expect(normalized.title).toBe('Test');
    expect(normalized.methods).toHaveLength(1);
    expect(normalized.methods[0].path).toBe('/v1/items/{id}');
    expect(normalized.methods[0].parameters.length).toBe(2);
  });

  it('normalizes Swagger specs', () => {
    const spec = {
      info: { title: 'Swagger', version: '2.0' },
      paths: {
        '/v2/items': {
          post: {
            operationId: 'createItem',
            parameters: [
              { name: 'body', in: 'body', required: true, schema: { type: 'object' } },
              { name: 'limit', in: 'query', required: false, type: 'integer' },
            ],
          },
        },
      },
    };

    const normalized = normalizeSwagger(spec);
    expect(normalized.title).toBe('Swagger');
    expect(normalized.methods).toHaveLength(1);
    expect(normalized.methods[0].requestBody?.schema?.type).toBe('object');
  });

  it('applies path params and coerces query values', () => {
    const path = applyPathParams('/v1/items/{id}/:sub', { id: 1, sub: 'a' });
    expect(path).toBe('/v1/items/1/a');

    expect(coerceQueryValue(['a', 'b'])).toEqual(['a', 'b']);
    expect(coerceQueryValue('x')).toBe('x');
  });
});
