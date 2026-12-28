import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { ApiRequestError } from '../src/lib/api-error.js';
import {
  accessFieldErrors,
  confirmationChecklist,
  newPasswordErrors,
  passwordChecklist,
  passwordRequirement,
} from '../src/lib/new-password.js';

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

void test('a chosen password is checked against the rule the API enforces', () => {
  const accepted = 'a'.repeat(12);
  assert.deepEqual(newPasswordErrors(accepted, accepted), {});
  assert.match(newPasswordErrors('eleven-char', 'eleven-char').error!, /12/);
  assert.match(
    newPasswordErrors('a'.repeat(257), 'a'.repeat(257)).error!,
    /256/,
  );
  assert.match(
    newPasswordErrors(` ${accepted}`, ` ${accepted}`).error!,
    /spaces/,
  );
  assert.deepEqual(newPasswordErrors(accepted, 'different'), {
    confirmationError: 'The passwords do not match.',
  });
});

void test('each rule is marked as it is met', () => {
  const met = (password: string) =>
    passwordChecklist(password).map((rule) => rule.met);
  assert.deepEqual(met(''), [false, false]);
  assert.deepEqual(met('eleven-char'), [false, true]);
  assert.deepEqual(met('twelve-chars '), [true, false]);
  assert.deepEqual(met('twelve-chars'), [true, true]);
  assert.equal(confirmationChecklist('', '')[0]!.met, false);
  assert.equal(confirmationChecklist('one', 'two')[0]!.met, false);
  assert.equal(confirmationChecklist('one', 'one')[0]!.met, true);
});

void test('the stated limits match the registration contract', () => {
  const contract = JSON.parse(
    readFileSync(
      new URL(
        '../../../packages/contracts/openapi/openapi.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ) as {
    paths: Record<
      string,
      {
        post: {
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  properties: {
                    accessCode: { minLength: number; maxLength: number };
                  };
                };
              };
            };
          };
        };
      }
    >;
  };
  const { minLength, maxLength } =
    contract.paths['/api/v1/auth/registrations']!.post.requestBody.content[
      'application/json'
    ].schema.properties.accessCode;
  assert.ok(passwordRequirement.includes(`${minLength}–${maxLength}`));
  assert.equal(
    passwordChecklist('')[0]!.label,
    `At least ${minLength} characters`,
  );
});

void test('a refusal is placed on the fields the API names', () => {
  const refusal = (fields: Record<string, string[]>) =>
    new ApiRequestError({
      code: 'invalid_request',
      message: 'The request could not be validated.',
      correlationId: 'reference',
      details: { fields },
    });
  assert.deepEqual(
    Object.keys(
      accessFieldErrors(
        refusal({ email: ['format'], invitationCode: ['too short'] }),
      ),
    ),
    ['email', 'invitationCode'],
  );
  assert.deepEqual(accessFieldErrors(refusal({ request: ['invalid'] })), {});
  assert.deepEqual(accessFieldErrors(new TypeError('offline')), {});
});

void test('every form that sets a password uses the shared rule', () => {
  for (const path of [
    'app.tsx',
    'pages/site-new-page.tsx',
    'pages/account-start-page.tsx',
    'components/account-security-settings.tsx',
  ]) {
    const source = read(path);
    assert.ok(source.includes('newPasswordErrors('), path);
    assert.ok(source.includes('passwordChecklist('), path);
  }
});
