import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../src/foundation/errors.js';
import { projectWebsiteMedia } from '../src/modules/launch/website-media-projection.js';

const authorized = {
  source: 'website' as const,
  purpose: 'hero',
  assetId: 'synthetic-asset',
  organizationId: 'synthetic-organization',
  contentType: 'image/png',
  size: 100,
  sha256: 'a'.repeat(64),
};
const delivered = {
  source: authorized.source,
  purpose: authorized.purpose,
  assetId: authorized.assetId,
  contentType: authorized.contentType,
  size: authorized.size,
  url: 'https://signed.example.test/file?private=token',
  expiresInSeconds: 60,
};
void test('authorized media is projected with its immutable digest and deduplicated origins', () => {
  const second = {
    ...authorized,
    assetId: 'second-asset',
    sha256: 'b'.repeat(64),
  };
  const output = projectWebsiteMedia(
    [authorized, second],
    [delivered, { ...delivered, assetId: second.assetId }],
  );
  assert.deepEqual(
    output.media.map((item) => item.sha256),
    [authorized.sha256, second.sha256],
  );
  assert.deepEqual(output.mediaOrigins, ['https://signed.example.test']);
  assert.ok(output.media.every((item) => !('organizationId' in item)));
});
void test('unmatched, ambiguous and invalid media delivery fail with a safe server fault', () => {
  for (const action of [
    () => projectWebsiteMedia([], [delivered]),
    () => projectWebsiteMedia([authorized, authorized], [delivered]),
    () => projectWebsiteMedia([authorized], [{ ...delivered, size: 99 }]),
    () =>
      projectWebsiteMedia(
        [authorized],
        [{ ...delivered, url: 'file:///private/token' }],
      ),
    () =>
      projectWebsiteMedia(
        [authorized],
        [{ ...delivered, url: 'https://user:token@example.test/image' }],
      ),
    () =>
      projectWebsiteMedia(
        [authorized],
        [{ ...delivered, url: 'bad-url-private=token' }],
      ),
  ]) {
    assert.throws(action, (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.statusCode, 500);
      assert.equal(error.code, 'internal_error');
      assert.doesNotMatch(error.message, /token|synthetic-asset/);
      return true;
    });
  }
});
