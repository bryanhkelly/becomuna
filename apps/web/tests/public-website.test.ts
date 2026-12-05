import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePublicHostname } from '../src/lib/public-website.js';

void test('public website hostnames are normalized without changing authority', () => {
  assert.equal(
    normalizePublicHostname(' School.Example.org '),
    'school.example.org',
  );
});

void test('public website lookup rejects URL syntax and malformed hostnames', () => {
  for (const value of [
    'https://example.org',
    'example.org/path',
    'example.org:443',
    'user@example.org',
    'example.org?query=1',
    'example.org#fragment',
    '-site.example.org',
    'example..org',
    'localhost',
  ]) {
    assert.equal(normalizePublicHostname(value), null, value);
  }
});
