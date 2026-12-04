import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/foundation/errors.js';
import { prepareResourceRegistration } from '../src/modules/resources/service.js';

void test('resource registration uses the existing canonical recognizer', () => {
  const { descriptor: resource, envelope } = prepareResourceRegistration(
    'https://zoom.us/j/12345678901',
  );
  assert.equal(envelope, null);
  assert.equal(resource.provider, 'zoom');
  assert.equal(resource.kind, 'meeting');
  assert.equal(resource.access, 'unknown');
  assert.equal(resource.canonicalUrl, 'https://zoom.us/j/12345678901');
  assert.equal(Object.hasOwn(resource, 'restrictedAccessUrl'), false);
});

void test('protected URLs fail closed without exposing access material', () => {
  const restricted = [
    'https://zoom.us/j/12345678901?pwd=secret',
    'https://example.org/private/token',
    'https://vimeo.com/12345/unlisted',
  ];
  for (const url of restricted) {
    assert.throws(
      () => prepareResourceRegistration(url),
      (error: unknown) =>
        error instanceof ApiError &&
        error.statusCode === 422 &&
        !error.message.includes(url),
    );
  }
});

void test('invalid URLs receive sanitized errors', () => {
  assert.throws(
    () => prepareResourceRegistration('https://user:secret@example.org/'),
    (error: unknown) =>
      error instanceof ApiError &&
      error.statusCode === 400 &&
      !error.message.includes('secret'),
  );
});
