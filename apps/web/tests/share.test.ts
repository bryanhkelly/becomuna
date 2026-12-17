import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applicationUrl,
  canShareNatively,
  copyText,
  shareNatively,
  staffInvitationMessage,
} from '../src/lib/share.js';
import {
  ApiRequestError,
  isAccessRefusal,
  requestErrorMessage,
} from '../src/lib/api-error.js';

void test('links are absolute on the application origin', () => {
  assert.equal(
    applicationUrl('/go/fall-digital', 'https://learn.example'),
    'https://learn.example/go/fall-digital',
  );
});

void test('the system share sheet is offered only when the browser supports it', async () => {
  const content = { title: 'Event', url: 'https://learn.example/e' };
  assert.equal(canShareNatively(content, {}), false);
  assert.equal(
    canShareNatively(content, { share: () => Promise.resolve() }),
    true,
  );
  assert.equal(
    canShareNatively(content, {
      share: () => Promise.resolve(),
      canShare: () => false,
    }),
    false,
  );
  const abort = new Error('cancelled');
  abort.name = 'AbortError';
  assert.equal(
    await shareNatively(content, { share: () => Promise.reject(abort) }),
    'cancelled',
  );
  assert.equal(
    await shareNatively(content, {
      share: () => Promise.reject(new Error('denied')),
    }),
    'failed',
  );
  assert.equal(
    await shareNatively(content, { share: () => Promise.resolve() }),
    'shared',
  );
});

void test('copy reports clipboard failure instead of claiming success', async () => {
  const written: string[] = [];
  assert.equal(
    await copyText('ABC-123', {
      writeText: (text) => {
        written.push(text);
        return Promise.resolve();
      },
    }),
    true,
  );
  assert.deepEqual(written, ['ABC-123']);
  assert.equal(
    await copyText('ABC-123', {
      writeText: () => Promise.reject(new Error('denied')),
    }),
    false,
  );
  assert.equal(await copyText('ABC-123', undefined), false);
});

void test('invitation messages name the recipient and warn against forwarding', () => {
  const message = staffInvitationMessage({
    organizationName: 'South Hayward Community University',
    role: 'teacher',
    email: 'teacher@example.org',
    code: 'INVITE-CODE',
    expiresAt: 'Dec 24, 2026',
    signInUrl: 'https://learn.example/',
  });
  assert.match(message, /South Hayward Community University as teacher/);
  assert.match(message, /teacher@example\.org/);
  assert.match(message, /INVITE-CODE/);
  assert.match(message, /Do not forward/);
});

function apiError(code: string, message = 'Denied by policy.') {
  return new ApiRequestError({ code, message, correlationId: 'corr-1' });
}

void test('access refusals explain the next step and keep the reference', () => {
  const forbidden = apiError('forbidden');
  assert.equal(isAccessRefusal(forbidden), true);
  assert.match(requestErrorMessage(forbidden), /do not have permission/);
  assert.match(requestErrorMessage(forbidden), /Reference corr-1/);
  assert.match(
    requestErrorMessage(apiError('unauthenticated')),
    /Sign in again/,
  );
  const conflict = apiError('conflict', 'The revision changed.');
  assert.equal(isAccessRefusal(conflict), false);
  assert.equal(
    requestErrorMessage(conflict),
    'The revision changed. (Reference corr-1)',
  );
  assert.equal(requestErrorMessage(new Error('Offline')), 'Offline');
  assert.equal(requestErrorMessage(undefined, 'Fallback'), 'Fallback');
});
