import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectJpeg } from '../bundle/reference/jpeg.mjs';
import {
  loadMediaLibrary,
  mediaHtml,
  MEDIA_LIMITS,
} from '../bundle/reference/media.mjs';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

// Original 24×16 solid-color test image; not a photograph or fixture media.
const baseline = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAcFBQYFBAcGBgYIBwcICxILCwoKCxYPEA0SGhYbGhkWGRgcICgiHB4mHhgZIzAkJiorLS4tGyIyNTEsNSgsLSz/2wBDAQcICAsJCxULCxUsHRkdLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCz/wAARCAAQABgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAUG/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AkA0SKAA//9k=',
  'base64',
);
const progressive = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAcFBQYFBAcGBgYIBwcICxILCwoKCxYPEA0SGhYbGhkWGRgcICgiHB4mHhgZIzAkJiorLS4tGyIyNTEsNSgsLSz/2wBDAQcICAsJCxULCxUsHRkdLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCz/wgARCAAQABgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAL/xAAWAQEBAQAAAAAAAAAAAAAAAAAABAX/2gAMAwEAAhADEAAAAYGjEB//xAAUEAEAAAAAAAAAAAAAAAAAAAAg/9oACAEBAAEFAl//xAAUEQEAAAAAAAAAAAAAAAAAAAAQ/9oACAEDAQE/AT//xAAUEQEAAAAAAAAAAAAAAAAAAAAQ/9oACAECAQE/AT//xAAUEAEAAAAAAAAAAAAAAAAAAAAg/9oACAEBAAY/Al//xAAUEAEAAAAAAAAAAAAAAAAAAAAg/9oACAEBAAE/IV//2gAMAwEAAgADAAAAEPPP/8QAFBEBAAAAAAAAAAAAAAAAAAAAEP/aAAgBAwEBPxA//8QAFBEBAAAAAAAAAAAAAAAAAAAAEP/aAAgBAgEBPxA//8QAFBABAAAAAAAAAAAAAAAAAAAAIP/aAAgBAQABPxBf/9k=',
  'base64',
);
test('baseline and progressive JPEG dimensions are verified', () => {
  assert.deepEqual(inspectJpeg(baseline), {
    width: 24,
    height: 16,
    progressive: false,
    components: 3,
  });
  assert.deepEqual(inspectJpeg(progressive), {
    width: 24,
    height: 16,
    progressive: true,
    components: 3,
  });
});
test('JPEG rejects truncation, appended bytes, foreign metadata and forged dimensions', () => {
  const metadata = Buffer.concat([
    baseline.subarray(0, 2),
    Buffer.from([255, 225, 0, 4, 65, 66]),
    baseline.subarray(2),
  ]);
  const huge = Buffer.from(baseline);
  const frame = huge.indexOf(Buffer.from([255, 192]));
  huge[frame + 7] = 255;
  huge[frame + 8] = 255;
  for (const bytes of [
    baseline.subarray(0, -2),
    Buffer.concat([baseline, Buffer.from('extra')]),
    metadata,
    huge,
    Buffer.from('not a jpeg'),
  ])
    assert.throws(() => inspectJpeg(bytes), /JPEG/);
});
test('photographic inventory verifies digest and dimensions, and enforces embedding budget', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wt-jpeg-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = 'assets/photography/test-photo.jpg';
  mkdirSync(join(root, 'assets/photography'), { recursive: true });
  writeFileSync(join(root, path), baseline);
  const asset = {
    id: 'test-photo',
    path,
    mediaType: 'image/jpeg',
    width: 24,
    height: 16,
    bytes: baseline.length,
    sha256: createHash('sha256').update(baseline).digest('hex'),
    creator: 'test',
    source: 'test',
    permission: 'test only',
    restrictions: 'test only',
    alt: 'Blue test rectangle',
    crop: 'contain',
    focalPoint: { x: 0.5, y: 0.5 },
    roles: ['hero', 'card'],
  };
  const inv = {
    format: 'website-templates-asset-inventory/v1',
    assets: [asset],
    bindings: [
      { website: 'test-site', page: 'home', role: 'hero', asset: 'test-photo' },
    ],
  };
  const mediaLibrary = loadMediaLibrary(root, inv);
  const ctx = {
    website: { id: 'test-site' },
    page: { id: 'home' },
    mediaLibrary,
    mediaBudget: { embeddedChars: 0, heroSeen: false },
  };
  assert.match(mediaHtml(ctx, 'hero'), /data:image\/jpeg;base64,/);
  assert.match(
    mediaHtml(
      { ...ctx, mediaBudget: { embeddedChars: 0, heroSeen: false } },
      'hero',
    ),
    /fetchpriority="high"/,
  );
  assert.doesNotMatch(mediaHtml(ctx, 'hero'), /fetchpriority="high"/);
  assert.throws(
    () =>
      mediaHtml(
        {
          ...ctx,
          mediaBudget: { embeddedChars: MEDIA_LIMITS.pageEmbeddedChars },
        },
        'hero',
      ),
    /media budget/,
  );
  assert.throws(
    () => loadMediaLibrary(root, { ...inv, assets: [{ ...asset, width: 25 }] }),
    /dimensions mismatch/,
  );
  assert.throws(
    () =>
      loadMediaLibrary(root, {
        ...inv,
        assets: [{ ...asset, sha256: '0'.repeat(64) }],
      }),
    /digest mismatch/,
  );
});
