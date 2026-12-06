import assert from 'node:assert/strict';
import test from 'node:test';
import { parseApiBaseUrl } from '../src/lib/api-base-url.js';

void test('a web build is bound to an absolute HTTP(S) API endpoint', () => {
  assert.equal(
    parseApiBaseUrl(' https://api.example.test/ '),
    'https://api.example.test',
  );
  assert.equal(
    parseApiBaseUrl('http://127.0.0.1:3418'),
    'http://127.0.0.1:3418',
  );
});

void test('a missing or unusable API endpoint is refused', () => {
  for (const value of [undefined, '', '   ']) {
    assert.throws(() => parseApiBaseUrl(value), /is required/);
  }
  for (const value of ['api.example.test', '/api', 'ftp://api.example.test']) {
    assert.throws(() => parseApiBaseUrl(value), /absolute HTTP\(S\) URL/);
  }
});
