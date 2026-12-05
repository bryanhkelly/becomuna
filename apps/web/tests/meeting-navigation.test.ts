import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectMeetingProvider,
  requireSupportedMeetingUrl,
  safeMeetingUrl,
} from '../src/lib/meeting-navigation.js';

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
    safeMeetingUrl(
      'https://teams.microsoft.com/l/meetup-join/abc/0?context=secret',
      'teams',
    ),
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
void test('pasted conference links are recognized before a Class is scheduled', () => {
  for (const url of [
    'https://zoom.us/j/12345678901?pwd=secret',
    'https://church.zoom.us/my/education.team?pwd=secret',
    'https://teams.microsoft.com/l/meetup-join/19%3ameeting_ABC/0?context=secret',
    'https://meet.google.com/abc-defg-hij',
  ]) {
    assert.equal(requireSupportedMeetingUrl(url), url);
  }
  for (const url of [
    'https://zoom.us/rec/share/recording',
    'https://teams.microsoft.com/l/channel/channel',
    'https://example.org/lesson',
    'https://zoom.us:444/j/12345678901',
  ]) {
    assert.throws(() => requireSupportedMeetingUrl(url));
  }
});

void test('detects provider type without extracting or displaying meeting secrets', () => {
  assert.deepEqual(
    detectMeetingProvider('https://church.zoom.us/my/leader?pwd=sensitive'),
    { provider: 'zoom', label: 'Zoom' },
  );
  assert.deepEqual(
    detectMeetingProvider(
      'https://teams.microsoft.com/l/meetup-join/abc/0?context=sensitive',
    ),
    { provider: 'teams', label: 'Microsoft Teams' },
  );
  assert.deepEqual(
    detectMeetingProvider('https://meet.google.com/abc-defg-hij'),
    { provider: 'google_meet', label: 'Google Meet' },
  );
  assert.equal(detectMeetingProvider('https://example.com'), null);
});
