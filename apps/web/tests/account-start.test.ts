import assert from 'node:assert/strict';
import test from 'node:test';
import { accountStartHref, programPath } from '../src/lib/account-start.js';

const id = '5f0c3b7e-2f55-4c0e-9a51-7b1f6f1c2d3e';

void test('creating an account remembers only a program or Class page', () => {
  assert.equal(programPath(`/discover/${id}`), `/discover/${id}`);
  assert.equal(programPath(`/register/${id}`), `/register/${id}`);
  for (const value of [
    null,
    '',
    '/finance',
    `//evil.example/discover/${id}`,
    `https://evil.example/discover/${id}`,
    `/discover/${id}/../../finance`,
    `/discover/${id}?next=/finance`,
    '/discover/not-an-id',
  ])
    assert.equal(programPath(value), undefined, String(value));
});

void test('each kind of account starts at its own page', () => {
  assert.equal(accountStartHref('personal', '/finance'), '/start');
  assert.equal(
    accountStartHref('family', `/discover/${id}`),
    `/start/family?next=%2Fdiscover%2F${id}`,
  );
});
