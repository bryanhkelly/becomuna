import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHostInquiryBridge } from '../src/modules/launch/host-inquiry-bridge.js';

const hostname = 'school.example';
const publicationId = '00000000-0000-4000-8000-000000000001';
const formId = '00000000-0000-4000-8000-000000000002';
const versionId = '00000000-0000-4000-8000-000000000003';

function setup(
  additionalForms: {
    formId: string;
    versionId: string;
    consentText: string;
  }[] = [],
) {
  let now = 1000;
  let published = publicationId;
  const submissions: { hostname: string; command: unknown }[] = [];
  const bridge = createHostInquiryBridge(
    {
      resolvePublication() {
        return Promise.resolve(published);
      },
      listForms() {
        return Promise.resolve({
          items: [
            { formId, versionId, consentText: 'Follow-up' },
            ...additionalForms,
          ],
        });
      },
      submitInquiry(target, command) {
        submissions.push({ hostname: target, command });
        return Promise.resolve({ id: 'receipt', submittedAt: null });
      },
    },
    Buffer.alloc(32, 1),
    () => now,
  );
  const body = (token: string) =>
    new URLSearchParams({
      submissionToken: token,
      name: 'Visitor',
      email: 'visitor@example.org',
      message: 'Interested',
    }).toString();
  return {
    bridge,
    submissions,
    body,
    advance: () => {
      now += 16 * 60 * 1000;
    },
    republish: () => {
      published = '00000000-0000-4000-8000-000000000004';
    },
  };
}

void test('host inquiries preserve the authorized form and retry identity', async () => {
  const { bridge, submissions, body } = setup();
  const binding = await bridge.issue(hostname, publicationId);
  assert.ok(binding);
  assert.match(binding.submissionToken, /^[A-Za-z0-9_-]{32,512}$/);
  assert.equal(binding.action, '/public/websites/school.example/inquiries');
  await bridge.submit(hostname, body(binding.submissionToken));
  await bridge.submit(hostname, body(binding.submissionToken));
  assert.equal(submissions.length, 2);
  assert.deepEqual(submissions[0], submissions[1]);
  assert.match(JSON.stringify(submissions[0]), new RegExp(formId));
  assert.match(JSON.stringify(submissions[0]), new RegExp(versionId));
});

void test('host inquiries reject cross-site, expired, tampered and republished tokens', async () => {
  const { bridge, submissions, body, advance, republish } = setup();
  const binding = await bridge.issue(hostname, publicationId);
  assert.ok(binding);
  await assert.rejects(
    bridge.submit('other.example', body(binding.submissionToken)),
  );
  const tampered =
    (binding.submissionToken[0] === 'a' ? 'b' : 'a') +
    binding.submissionToken.slice(1);
  await assert.rejects(bridge.submit(hostname, body(tampered)));
  await assert.rejects(
    bridge.submit(hostname, body(binding.submissionToken) + '&name=duplicate'),
  );
  republish();
  await assert.rejects(bridge.submit(hostname, body(binding.submissionToken)));
  await assert.rejects(bridge.issue(hostname, publicationId));
  assert.equal(submissions.length, 0);
  const current = await bridge.issue(
    hostname,
    '00000000-0000-4000-8000-000000000004',
  );
  assert.ok(current);
  advance();
  await assert.rejects(bridge.submit(hostname, body(current.submissionToken)));
  assert.equal(submissions.length, 0);
});

void test('included Becomuna addresses use the same publication-bound contract', async () => {
  const { bridge, body, submissions } = setup();
  const address = 'school--campus';
  const binding = await bridge.issue(address, publicationId);
  assert.ok(binding);
  await bridge.submit(address, body(binding.submissionToken));
  assert.equal(submissions[0]?.hostname, address);
  await assert.rejects(bridge.submit(hostname, body(binding.submissionToken)));
});

void test('multiple public forms require an explicit authorized page binding', async () => {
  const other = {
    formId: '00000000-0000-4000-8000-000000000005',
    versionId: '00000000-0000-4000-8000-000000000006',
    consentText: 'Admissions',
  };
  const { bridge, body, submissions } = setup([other]);
  assert.equal(await bridge.issue(hostname, publicationId), null);
  assert.equal(
    await bridge.issue(hostname, publicationId, 'not-a-public-form'),
    null,
  );
  const binding = await bridge.issue(hostname, publicationId, other.formId);
  assert.ok(binding);
  assert.equal(binding.consentText, other.consentText);
  await bridge.submit(hostname, body(binding.submissionToken));
  assert.match(JSON.stringify(submissions[0]), new RegExp(other.formId));
  assert.match(JSON.stringify(submissions[0]), new RegExp(other.versionId));
});

void test('a malformed explicit form binding cannot fall back to the only public form', async () => {
  const { bridge } = setup();
  assert.equal(await bridge.issue(hostname, publicationId, ''), null);
  assert.equal(await bridge.issue(hostname, publicationId, 'not-a-uuid'), null);
  assert.equal(
    await bridge.issue(
      hostname,
      publicationId,
      '00000000-0000-4000-8000-000000000099',
    ),
    null,
  );
  assert.ok(await bridge.issue(hostname, publicationId));
});
