import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/foundation/errors.js';
import { sealResourceAccess } from '../src/foundation/resource-access.js';
import { prepareMeetingLaunch } from '../src/modules/resources/service.js';

const keys = {
  keyId: 'test-key',
  encryptionKey: Buffer.alloc(32, 1),
  fingerprintKey: Buffer.alloc(32, 2),
};
const context = {
  organizationId: 'fixture-owner',
  resourceId: 'fixture-resource',
  versionId: 'fixture-version',
};
const zoom = 'https://zoom.us/j/12345678901';
const teams = 'https://teams.microsoft.com/l/meetup-join/fixture/0';

function row(canonicalUrl: string, provider: string, protectedUrl?: string) {
  return {
    owner_id: context.organizationId,
    resource_id: context.resourceId,
    version_id: context.versionId,
    provider,
    canonical_url: canonicalUrl,
    access_envelope: protectedUrl
      ? sealResourceAccess(protectedUrl, context, keys).envelope
      : null,
  };
}

function unavailable(error: unknown) {
  return (
    error instanceof ApiError &&
    error.statusCode === 503 &&
    error.message === 'Meeting access is unavailable.'
  );
}

void test('meeting launch returns canonical and protected destinations', () => {
  assert.equal(prepareMeetingLaunch(row(zoom, 'zoom')), zoom);
  const protectedZoom = zoom + '?pwd=fixture-secret';
  assert.equal(
    prepareMeetingLaunch(row(zoom, 'zoom', protectedZoom), keys),
    protectedZoom,
  );
  assert.equal(
    prepareMeetingLaunch(
      row('https://teams.microsoft.com', 'teams', teams),
      keys,
    ),
    teams,
  );
});

void test('meeting launch binds protected access to the resource owner and version', () => {
  const protectedRow = row(zoom, 'zoom', zoom + '?pwd=fixture-secret');
  assert.throws(() => prepareMeetingLaunch(protectedRow), unavailable);
  for (const field of ['owner_id', 'resource_id', 'version_id'] as const) {
    assert.throws(
      () => prepareMeetingLaunch({ ...protectedRow, [field]: 'other' }, keys),
      unavailable,
    );
  }
  assert.throws(
    () =>
      prepareMeetingLaunch(
        { ...protectedRow, access_envelope: 'v1.invalid' },
        keys,
      ),
    unavailable,
  );
});

void test('meeting launch denies mismatched or non-meeting destinations', () => {
  for (const candidate of [
    row(zoom, 'teams'),
    row('https://example.org', 'zoom'),
    row(zoom, 'zoom', 'https://zoom.us/j/12345678902'),
    row(zoom, 'zoom', 'https://example.org'),
    row('https://teams.microsoft.com', 'teams'),
  ]) {
    assert.throws(() => prepareMeetingLaunch(candidate, keys), unavailable);
  }
});
