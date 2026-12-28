import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { recordSchemaOf, uuidSchema } from '../src/foundation/http.js';
import type {
  FromSchema,
  SchemaTypes,
} from '../src/foundation/schema-types.js';

type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Flat<T> = T extends object ? { [K in keyof T]: T[K] } : T;
const same = <A, B>(proof: Same<Flat<A>, Flat<B>>) => assert.equal(proof, true);

const body = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'state'],
  properties: {
    title: { type: 'string' },
    state: { type: 'string', enum: ['open', 'closed'] },
    note: { type: 'string', nullable: true },
    limit: { type: 'integer', default: 20 },
    tags: { type: 'array', items: { type: 'string' } },
    ends: { type: ['string', 'null'] },
  },
} as const;

void test('request types follow the schema', () => {
  same<
    FromSchema<typeof body>,
    {
      title: string;
      state: 'open' | 'closed';
      limit: number;
      note?: string | null;
      tags?: string[];
      ends?: string | null;
    }
  >(true);
});

void test('a record requires every property not named optional', () => {
  const schema = recordSchemaOf({ id: uuidSchema, note: { type: 'string' } }, [
    'note',
  ]);
  assert.deepEqual(schema.required, ['id']);
  same<FromSchema<typeof schema>, { id: string; note?: string }>(true);
});

void test('oneOf alternatives keep the properties that go together', () => {
  const schema = {
    type: 'object',
    properties: {
      token: { type: 'string' },
      email: { type: 'string' },
      code: { type: 'string' },
    },
    oneOf: [{ required: ['token'] }, { required: ['email', 'code'] }],
  } as const;
  const signIn = (value: FromSchema<typeof schema>) =>
    'token' in value ? value.token : value.email + value.code;
  assert.equal(schema.oneOf.length, 2);
  assert.equal(signIn({ email: 'a', code: 'b' }), 'ab');
});

void test('a widened schema is unknown rather than a guess', () => {
  const widened = { type: 'string' };
  assert.equal(widened.type, 'string');
  same<{ value: FromSchema<typeof widened> }, { value: unknown }>(true);
});

void test('a handler reads the request the schema validated', async () => {
  const app = Fastify().withTypeProvider<SchemaTypes>();
  app.post('/items/:id', {
    schema: { params: recordSchemaOf({ id: uuidSchema }), body },
    handler: (request) => ({
      id: request.params.id.toLowerCase(),
      limit: request.body.limit.toFixed(0),
    }),
  });
  const id = 'F1000000-0000-4000-8000-000000000001';
  const accepted = await app.inject({
    method: 'POST',
    url: `/items/${id}`,
    payload: { title: 'A', state: 'open' },
  });
  assert.deepEqual(accepted.json(), { id: id.toLowerCase(), limit: '20' });
  const refused = await app.inject({
    method: 'POST',
    url: `/items/${id}`,
    payload: { title: 'A', state: 'other' },
  });
  assert.equal(refused.statusCode, 400);
  await app.close();
});
