import assert from 'node:assert/strict';
import test from 'node:test';
import {
  managedBrowserDestination,
  validManagedCode,
} from '../src/lib/managed-link.js';

void test('maps only implemented learning destinations', () => {
  assert.equal(managedBrowserDestination('/learn/enroll'), '/discover');
  assert.equal(managedBrowserDestination('/learn/my-activity'), '/learning');
  assert.equal(managedBrowserDestination('/learn/my-courses'), '/learning');
});

void test('does not redirect to unimplemented paths or external authorities', () => {
  for (const destination of [
    '/apply/community',
    '/api/v1/auth/sessions/current',
    '/learn/enroll?release=another',
    '/learn/../admin',
    '//evil.test',
    'https://evil.test',
    '/go/another-code',
    '/learn/%2f%2fevil.test',
  ]) {
    assert.equal(managedBrowserDestination(destination), null, destination);
  }
});

void test('managed code validation rejects path syntax', () => {
  assert.equal(validManagedCode('digital-skills'), true);
  for (const code of ['', 'short', '../secret', 'a%2fb', 'x'.repeat(81)]) {
    assert.equal(validManagedCode(code), false, code);
  }
});
