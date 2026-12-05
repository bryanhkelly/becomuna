import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classroomCodeFromFragment,
  classroomCodeFromInput,
  classroomJoinPath,
  classroomJoinUrl,
  parseClassroomCode,
} from '../src/lib/classroom-code.js';

const occurrenceId = 'a1000000-0000-4000-8000-000000000001';
const runId = 'a1000000-0000-4000-8000-000000000002';
const pairingToken = 'a1000000-0000-4000-8000-000000000003';
const code = [occurrenceId, runId, pairingToken].join('.');

void test('classroom codes carry exactly the session, run and pairing token', () => {
  assert.deepEqual(parseClassroomCode(code), {
    occurrenceId,
    runId,
    pairingToken,
  });
  assert.deepEqual(parseClassroomCode(` ${code} `), parseClassroomCode(code));
  assert.equal(parseClassroomCode(`${code}.extra`), undefined);
  assert.equal(parseClassroomCode(`${runId}.${pairingToken}`), undefined);
  assert.equal(
    parseClassroomCode(`invalid.${runId}.${pairingToken}`),
    undefined,
  );
});

void test('join links keep the secret in a fragment, not the request path', () => {
  const url = new URL(classroomJoinUrl('https://example.test', code));
  assert.equal(url.pathname, classroomJoinPath);
  assert.equal(url.search, '');
  assert.equal(classroomCodeFromFragment(url.hash), code);
  assert.equal(classroomCodeFromFragment('?code=' + code), '');
  assert.equal(classroomCodeFromFragment('#code=invalid'), '');
  assert.equal(classroomCodeFromFragment('#code=' + code + '&extra=1'), '');
  assert.throws(() => classroomJoinUrl('https://example.test', 'invalid'));
});

void test('pasted join links are restricted to the canonical same-origin route', () => {
  const origin = 'https://example.test';
  const link = classroomJoinUrl(origin, code);
  assert.equal(classroomCodeFromInput(code, origin), code);
  assert.equal(classroomCodeFromInput(` ${link} `, origin), code);
  assert.equal(
    classroomCodeFromInput(link.replace(origin, 'https://other.test'), origin),
    '',
  );
  assert.equal(
    classroomCodeFromInput(link.replace(classroomJoinPath, '/other'), origin),
    '',
  );
  assert.equal(
    classroomCodeFromInput(link.replace('#code=', '?code='), origin),
    '',
  );
  assert.equal(classroomCodeFromInput('javascript:alert(1)', origin), '');
});
