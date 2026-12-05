import assert from 'node:assert/strict';
import test from 'node:test';
import { safeMeetingUrl } from '../src/lib/meeting-navigation.js';

void test('secure provider launch URLs retain their authorized parameters', () => {
  const value = 'https://zoom.us/j/123?pwd=example';
  assert.equal(safeMeetingUrl(value), value);
});

void test('meeting launch rejects insecure or credential-bearing URLs', () => {
  for (const value of [
    'http://example.com',
    'javascript:alert(1)',
    'https://user:password@example.com',
    '/relative',
  ]) {
    assert.throws(() => safeMeetingUrl(value));
  }
});
