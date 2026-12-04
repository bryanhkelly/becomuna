import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  compactResourceId,
  decodeUuidPathParam,
  encodeUuidForPath,
} from '../src/url-identity.js';

void test('known UUID, canonical compact form, and uppercase input', () => {
  const uuid = '550e8400-e29b-41d4-a716-446655440000';
  const compact = 'VQ6EAOKbQdSnFkRmVUQAAA';
  assert.equal(encodeUuidForPath(uuid), compact);
  assert.equal(decodeUuidPathParam(compact), uuid);
  assert.equal(decodeUuidPathParam(uuid.toUpperCase()), uuid);
  assert.equal(compactResourceId(compact), compact);
});

void test('preserves all 128 bits and agrees with standard base64url', () => {
  const ids = [
    '00000000-0000-0000-0000-000000000000',
    'ffffffff-ffff-ffff-ffff-ffffffffffff',
    ...Array.from({ length: 256 }, () => randomUUID()),
  ];
  for (const id of ids) {
    const token = encodeUuidForPath(id);
    assert.equal(token.length, 22);
    assert.equal(
      token,
      Buffer.from(id.replaceAll('-', ''), 'hex').toString('base64url'),
    );
    assert.equal(decodeUuidPathParam(token), id);
  }
});

void test('rejects malformed and noncanonical aliases rather than passing them through', () => {
  for (const value of [
    '',
    'not-a-uuid',
    'VQ6EAOKbQdSnFkRmVUQAAB',
    'VQ6EAOKbQdSnFkRmVUQAAA==',
    'VQ6EAOKbQdSnFkRmVUQAA/',
    '../class',
    '550e8400-e29b-41d4-a716-446655440000 ',
  ]) {
    assert.equal(decodeUuidPathParam(value), null);
    assert.throws(() => compactResourceId(value));
  }
});
