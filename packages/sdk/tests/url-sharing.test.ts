import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildShareLink } from '../src/url-sharing.js';

const id = '550e8400-e29b-41d4-a716-446655440000';
const origin = 'https://example.org';

void test('managed sharing preserves the Go Link resolution boundary', () => {
  assert.deepEqual(
    buildShareLink({ kind: 'go', code: 'digital-skills' }, origin),
    {
      href: '/go/digital-skills',
      audience: 'managed-distribution',
      absoluteUrl: origin + '/go/digital-skills',
      access: 'resolve-managed-link',
    },
  );
});

void test('private links remain sign-in required and use compact identity', () => {
  assert.deepEqual(buildShareLink({ kind: 'class', classId: id }, origin), {
    href: '/class/VQ6EAOKbQdSnFkRmVUQAAA',
    audience: 'private-workspace',
    absoluteUrl: origin + '/class/VQ6EAOKbQdSnFkRmVUQAAA',
    access: 'sign-in-required',
  });
});

void test('only a configured canonical HTTPS origin is accepted', () => {
  for (const value of [
    'http://example.org',
    'https://example.org/path',
    'https://example.org/?token=secret',
    'https://example.org/#fragment',
    'https://user@example.org',
    'https://example.org:444',
    'https://example.org//',
    '//example.org',
    ' https://example.org',
    'https://example.org\\',
  ]) {
    assert.throws(() =>
      buildShareLink({ kind: 'go', code: 'digital-skills' }, value),
    );
  }
  assert.equal(
    buildShareLink({ kind: 'go', code: 'digital-skills' }, origin + '/')
      .absoluteUrl,
    origin + '/go/digital-skills',
  );
});

void test('sharing cannot bypass typed destination validation', () => {
  assert.throws(() =>
    buildShareLink({ kind: 'go', code: 'https://evil.org' }, origin),
  );
  assert.throws(() =>
    buildShareLink({ kind: 'class', classId: '../secret' }, origin),
  );
});
