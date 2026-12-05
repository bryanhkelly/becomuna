import assert from 'node:assert/strict';
import test from 'node:test';
import { createLinkMeetingProvider } from '../src/foundation/meeting-provider.js';
import { resolveResourceUrl } from '../src/foundation/resource-resolution.js';

void test('recognizes meetings without exposing join secrets', () => {
  const url = 'https://church.zoom.us/j/12345678901?pwd=secret';
  const resource = resolveResourceUrl(url);
  assert.equal(resource.descriptor.provider, 'zoom');
  assert.equal(resource.descriptor.kind, 'meeting');
  assert.equal(
    resource.descriptor.canonicalUrl,
    'https://church.zoom.us/j/12345678901',
  );
  assert.ok(!JSON.stringify(resource.descriptor).includes('secret'));
  const provider = createLinkMeetingProvider('zoom');
  assert.equal(provider.capabilities.embeddedParticipation, false);
  assert.equal(provider.resolveLaunch(resource).restrictedJoinUrl, url);
  assert.throws(() =>
    createLinkMeetingProvider('teams').resolveLaunch(resource),
  );
});

void test('recognizes Teams and Meet without granting provider access', () => {
  const teams = resolveResourceUrl(
    'https://teams.microsoft.com/l/meetup-join/19%3ameeting_test/0?context=private',
  );
  assert.equal(teams.descriptor.provider, 'teams');
  assert.equal(teams.descriptor.canonicalUrl, 'https://teams.microsoft.com');
  const meet = resolveResourceUrl('https://meet.google.com/abc-defg-hij');
  assert.equal(meet.descriptor.provider, 'google_meet');
  assert.equal(meet.descriptor.access, 'unknown');
});

void test('video URL aliases converge without authorizing an embed', () => {
  const short = resolveResourceUrl('https://youtu.be/dQw4w9WgXcQ?t=30');
  const long = resolveResourceUrl(
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  );
  assert.deepEqual(short.descriptor, long.descriptor);
  assert.equal(short.descriptor.access, 'unknown');
  assert.ok(short.descriptor.presentation.includes('embed_candidate'));
});

void test('opaque links do not publish secrets or conflate destinations', () => {
  const base = 'https://school.example.org/share/private';
  const first = resolveResourceUrl(base + '?a=1');
  const second = resolveResourceUrl(base + '?a=2');
  assert.equal(first.descriptor.canonicalUrl, 'https://school.example.org');
  assert.notEqual(first.descriptor.externalKey, second.descriptor.externalKey);
  assert.equal(first.descriptor.resolution, 'unclassified');
});

void test('rejects unsafe URL forms and does not trust lookalike hosts', () => {
  for (const url of [
    'http://zoom.us/j/12345678901',
    'https://zoom.us@evil.example.org/j/12345678901',
    'https://127.0.0.1/meeting',
    'https://[::1]/meeting',
    'https://localhost/meeting',
    'https://school.internal/meeting',
    'https://zoom.us:444/j/12345678901',
    'javascript:alert(1)',
  ]) {
    assert.throws(() => resolveResourceUrl(url));
  }
  const fake = resolveResourceUrl('https://zoom.us.evil.org/j/12345678901');
  assert.equal(fake.descriptor.provider, 'web');
});

void test('recognizes Zoom personal meeting links without exposing join secrets', () => {
  const url = 'https://church.zoom.us/my/training.room?pwd=private';
  const meeting = resolveResourceUrl(url);
  assert.equal(meeting.descriptor.provider, 'zoom');
  assert.equal(meeting.descriptor.kind, 'meeting');
  assert.equal(
    meeting.descriptor.canonicalUrl,
    'https://church.zoom.us/my/training.room',
  );
  assert.ok(!JSON.stringify(meeting.descriptor).includes('private'));
});
