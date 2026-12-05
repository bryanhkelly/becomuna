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

void test('meeting navigation permits only recognized conferencing hosts', () => {
  assert.equal(
    safeMeetingUrl('https://teams.microsoft.com/l/meetup-join/abc/0?context=secret', 'teams'),
    'https://teams.microsoft.com/l/meetup-join/abc/0?context=secret',
  );
  assert.equal(
    safeMeetingUrl('https://church.zoom.us/j/123', 'zoom'),
    'https://church.zoom.us/j/123',
  );
  for (const value of [
    'https://zoom.us.evil.example/j/123',
    'https://example.com/something',
  ]) {
    assert.throws(() => safeMeetingUrl(value));
  }
  assert.throws(() => safeMeetingUrl('https://zoom.us/j/123', 'teams'));
});