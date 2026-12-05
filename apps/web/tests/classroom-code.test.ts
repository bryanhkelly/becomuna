import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classroomCodeFromFragment,
  classroomCodeFromInput,
  classroomDisplayPairing,
  classroomDisplayPath,
  classroomFragmentAfterSignIn,
  classroomJoinPath,
  classroomJoinPathForRun,
  classroomJoinUrl,
  classroomPairingForRun,
  createClassroomPairingToken,
  normalizeClassroomPairingToken,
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

void test('short pairing codes are scoped to a selected run and normalize human entry', () => {
  const token = 'ABCD2345EFGH6789';
  const scope = { runId, occurrenceId };
  const full = [occurrenceId, runId, token].join('.');
  assert.equal(normalizeClassroomPairingToken('abcd-2345 efgh-6789'), token);
  assert.deepEqual(classroomPairingForRun('abcd-2345 efgh-6789', scope), {
    ...scope,
    pairingToken: token,
  });
  assert.equal(classroomPairingForRun(token, undefined), undefined);
  assert.equal(classroomPairingForRun('ABCD2345EFGH6780', scope), undefined);
  assert.deepEqual(parseClassroomCode(full), { ...scope, pairingToken: token });
  assert.equal(classroomCodeFromFragment('#code=' + full), full);
  assert.equal(
    classroomJoinPathForRun(runId),
    classroomJoinPath + '?run=' + runId,
  );
  assert.throws(() => classroomJoinPathForRun('invalid'));
});

void test('new pairing tokens use a 32-character alphabet and match the API minimum length', () => {
  const first = createClassroomPairingToken();
  const second = createClassroomPairingToken();
  assert.match(first, /^[A-HJ-NP-Z2-9]{16}$/);
  assert.match(second, /^[A-HJ-NP-Z2-9]{16}$/);
  assert.notEqual(first, second);
});

void test('projector pairing is fragment-only, run-scoped and time-bounded', () => {
  const now = 1796479200000;
  const expiresAt = now + 600000;
  const origin = 'https://example.test';
  const url = new URL(classroomDisplayPath(runId, code, expiresAt), origin);
  assert.equal(url.pathname, '/classroom/display/' + runId);
  assert.equal(url.search, '');
  assert.deepEqual(classroomDisplayPairing(url.hash, runId, now), {
    code,
    expiresAt,
  });
  assert.equal(classroomDisplayPairing(url.hash, occurrenceId, now), undefined);
  assert.equal(classroomDisplayPairing(url.hash, runId, expiresAt), undefined);
  assert.equal(
    classroomDisplayPairing(url.hash, runId, now - 600000),
    undefined,
  );
  assert.equal(
    classroomDisplayPairing(url.hash + '&extra=1', runId, now),
    undefined,
  );
  assert.equal(classroomDisplayPairing('?code=' + code, runId, now), undefined);
  assert.equal(classroomDisplayPath(runId), '/classroom/display/' + runId);
  assert.throws(() => classroomDisplayPath(occurrenceId, code, expiresAt));
});

void test('native sign-in preserves only a valid classroom fragment', () => {
  const now = 1796479200000;
  const expiresAt = now + 600000;
  const display = new URL(
    classroomDisplayPath(runId, code, expiresAt),
    'https://example.test',
  );
  const join = new URL(classroomJoinUrl('https://example.test', code));
  assert.equal(
    classroomFragmentAfterSignIn(display.pathname, display.hash, now),
    display.hash,
  );
  assert.equal(
    classroomFragmentAfterSignIn(display.pathname, display.hash, expiresAt),
    '',
  );
  assert.equal(
    classroomFragmentAfterSignIn(join.pathname, join.hash),
    join.hash,
  );
  assert.equal(
    classroomFragmentAfterSignIn(join.pathname, '#code=invalid'),
    '',
  );
  assert.equal(classroomFragmentAfterSignIn('/reports', display.hash, now), '');
  assert.equal(
    classroomFragmentAfterSignIn(
      '/classroom/display/' + occurrenceId,
      display.hash,
      now,
    ),
    '',
  );
});
