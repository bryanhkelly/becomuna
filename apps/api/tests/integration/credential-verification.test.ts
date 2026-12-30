import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  createAccount,
  fileStore,
  grantAndAcceptRoles,
  offerProgram,
  openClass,
  uploadDocument,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const organizationId = 'f1000000-0000-4000-8000-000000000001';
const operationId = 'f1000000-0000-4000-8000-000000000006';

void test(
  'a learner finishes a class, holds a certificate anyone can check, and decides whether it names them',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const files = fileStore();
    const api = await startDisposableApi({
      database: 'becomuna_test_credential_check',
      app: { ...mailbox.options, ...files.options },
    });
    try {
      const { client } = api;
      const as = (session: { credential?: string | null }) =>
        api.credentials.replace(session.credential ?? '');
      const person = (givenName: string) =>
        createAccount(api, mailbox, {
          email: `${givenName.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName,
          familyName: 'Quill',
        });
      const learner = await person('Lena');
      const author = await person('Ari');
      const issuer = await person('Ivan');

      await api.signIn('staff-a');
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Listening',
        key: 'listening',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Listening in the evening',
        key: 'listening-class',
      });
      const evidence = await uploadDocument(api, files, {
        organizationId,
        operationId,
        title: 'Credential duties',
        bytes: Buffer.from('Who may issue and withdraw awards'),
        key: 'credential-duties',
      });

      // Separate people write, approve and issue the award.
      const issuing = randomUUID();
      const withdrawing = randomUUID();
      const people = { author, issuer };
      const give = (
        name: keyof typeof people,
        roles: readonly (readonly [
          string,
          (
            | 'credential_author'
            | 'credential_approver'
            | 'credential_issuer'
            | 'credential_revoker'
          ),
        ])[],
      ) =>
        grantAndAcceptRoles(
          {
            client,
            signIn: (subject) =>
              subject === name
                ? Promise.resolve(as(people[name]) as never)
                : api.signIn(subject),
          },
          {
            organizationId,
            operationId,
            grantor: 'staff-a',
            grantee: name,
            personId: people[name].personId,
            grants: roles.map(([assignmentId, roleCode]) => ({
              assignmentId,
              roleCode,
              scopeKind: 'operation' as const,
              scopeId: operationId,
            })),
          },
        );
      await give('author', [[randomUUID(), 'credential_author']]);
      await give('issuer', [
        [randomUUID(), 'credential_approver'],
        [issuing, 'credential_issuer'],
        [withdrawing, 'credential_revoker'],
      ]);

      // The learner joins and the school records the completion.
      as(learner);
      const joined = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: learner.personId,
          classId,
          creditMode: 'noncredit',
          idempotencyKey: 'lena-listening',
        },
      });
      assert.equal(joined.response.status, 200, JSON.stringify(joined.error));
      const classEnrollmentId = joined.data?.classEnrollmentId ?? '';
      await api.signIn('staff-a');
      const policy = await client.POST('/api/v1/completion-policies', {
        body: {
          ownerId: organizationId,
          code: 'listening-open',
          revision: 1,
          requiresCourseCompletion: false,
          requiresVerifiedTime: false,
          rules: { recognition: 'noncredit' },
          idempotencyKey: 'listening-policy',
        },
      });
      const policyId = policy.data?.policyId ?? '';
      const adopted = await client.POST(
        '/api/v1/classes/{classId}/completion-policy-adoptions',
        {
          params: { path: { classId } },
          body: { policyId, idempotencyKey: 'listening-adoption' },
        },
      );
      assert.equal(adopted.response.status, 200, JSON.stringify(adopted.error));
      const completed = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/completion',
        {
          params: { path: { classEnrollmentId } },
          body: {
            policyId,
            result: { status: 'completed' },
            idempotencyKey: 'listening-completion',
          },
        },
      );
      assert.equal(
        completed.response.status,
        200,
        JSON.stringify(completed.error),
      );
      const outcomeId = completed.data?.outcomeId ?? '';
      for (const [roleAssignmentId, permission] of [
        [issuing, 'issue_learning_credential'],
        [withdrawing, 'revoke_learning_credential'],
      ] as const) {
        const granted = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/learner-credential-grants',
          {
            params: { path: { organizationId, operationId } },
            body: {
              classEnrollmentId,
              granteeId: issuer.personId,
              roleAssignmentId,
              permission,
              evidenceVersionId: evidence.versionId,
              validTo: new Date(Date.now() + 30 * 86_400_000).toISOString(),
              attestation: 'Appointed to issue and withdraw class awards.',
              idempotencyKey: `lena-${permission}`,
            },
          },
        );
        assert.equal(
          granted.response.status,
          200,
          JSON.stringify(granted.error),
        );
      }

      // The award states what it shows, who signs it and how long it lasts.
      const terms = {
        summary: 'Listens with attention and without judgement.',
        criteria: 'Finished every evening and a practice conversation.',
        skills: [' Listening ', 'Prayer', 'Listening'],
        validMonths: 24,
        signatoryName: 'Miriam Cole',
        signatoryTitle: 'Director of learning',
      };
      const draft = (
        idempotencyKey: string,
        extra: Partial<typeof terms> & { expiresOn?: string } = terms,
      ) =>
        client.POST('/api/v1/classes/{classId}/credential-versions', {
          params: { path: { classId } },
          body: {
            revision: 1,
            title: 'Foundations of listening',
            kind: 'completion_certificate',
            idempotencyKey,
            ...extra,
          },
        });
      as(issuer);
      assert.equal((await draft('not-the-author')).response.status, 404);
      as(author);
      const twoEnds = await draft('two-ends', {
        validMonths: 12,
        expiresOn: '2030-01-01',
      });
      assert.equal(twoEnds.response.status, 400);
      assert.equal(
        (await draft('unsigned', { signatoryTitle: 'Director' })).response
          .status,
        400,
      );
      const drafted = await draft('listening-award');
      assert.equal(drafted.response.status, 201, JSON.stringify(drafted.error));
      assert.deepEqual((await draft('listening-award')).data, drafted.data);
      assert.equal(
        (await draft('listening-award', { ...terms, summary: 'Other words' }))
          .response.status,
        409,
      );
      const versionId = drafted.data?.versionId ?? '';
      const listed = await client.GET(
        '/api/v1/classes/{classId}/credential-versions',
        {
          params: {
            path: { classId },
            query: { permission: 'author_learning_credential' },
          },
        },
      );
      const version = listed.data?.items.find((item) => item.id === versionId);
      assert.deepEqual(version?.skills, ['Listening', 'Prayer']);
      assert.equal(version?.validMonths, 24);
      assert.equal(version?.expiresOn, null);

      as(issuer);
      const approved = await client.POST(
        '/api/v1/classes/{classId}/credential-versions/{versionId}/transition',
        {
          params: { path: { classId, versionId } },
          body: { state: 'published' },
        },
      );
      assert.equal(
        approved.response.status,
        200,
        JSON.stringify(approved.error),
      );
      const issued = await client.POST(
        '/api/v1/classes/{classId}/credential-issuances',
        {
          params: { path: { classId } },
          body: { versionId, outcomeId, idempotencyKey: 'lena-award' },
        },
      );
      assert.equal(issued.response.status, 201, JSON.stringify(issued.error));
      const issuanceId = issued.data?.issuanceId ?? '';

      const wallet = async () =>
        (
          await client.GET('/api/v1/my-learning/credentials', {
            params: { query: {} },
          })
        ).data?.items.find((item) => item.id === issuanceId);
      const check = (code: string) =>
        client.GET('/api/v1/public/credentials/{code}', {
          params: { path: { code } },
        });
      const choose = (showsName: boolean) =>
        client.PUT('/api/v1/my-learning/credentials/{issuanceId}/name-choice', {
          params: { path: { issuanceId } },
          body: { showsName },
        });

      as(learner);
      const held = await wallet();
      assert.equal(held?.status, 'current');
      assert.equal(held?.showsName, false);
      assert.equal(held?.mayChooseName, true);
      const code = held?.verificationCode ?? '';

      // Signed out, the code answers without naming the learner, and nothing
      // else about them is there.
      api.credentials.replace('');
      const checked = await check(code);
      assert.equal(checked.response.status, 200);
      assert.equal(checked.response.headers.get('cache-control'), 'no-store');
      assert.equal(checked.data?.status, 'current');
      assert.equal(checked.data?.title, 'Foundations of listening');
      assert.equal(checked.data?.recipientName, null);
      assert.equal(checked.data?.summary, terms.summary);
      assert.equal(checked.data?.signatoryName, 'Miriam Cole');
      const months =
        (new Date(checked.data?.expiresAt ?? 0).getTime() -
          new Date(checked.data?.issuedAt ?? 0).getTime()) /
        (86_400_000 * 30.44);
      assert.equal(Math.round(months), 24);
      assert.doesNotMatch(
        JSON.stringify(checked.data),
        /Lena|Quill|evening cohort|Listening in the evening/,
      );
      const unknown = await check(randomUUID());
      const malformed = await check("' OR 1=1 --");
      for (const code of ['\0', '%', 'a'.repeat(90)])
        assert.equal((await check(code)).response.status, 404, code);
      assert.equal(unknown.response.status, 404);
      assert.equal(malformed.response.status, 404);
      assert.deepEqual(
        { ...unknown.error, correlationId: null },
        { ...malformed.error, correlationId: null },
      );
      assert.equal((await choose(true)).response.status, 401);

      // Only the learner decides whether their name shows.
      as(issuer);
      assert.equal((await choose(true)).response.status, 404);
      as(learner);
      assert.deepEqual((await choose(true)).data, {
        issuanceId,
        showsName: true,
      });
      assert.equal((await wallet())?.showsName, true);
      assert.equal((await check(code)).data?.recipientName, 'Lena Quill');
      assert.equal((await choose(false)).data?.showsName, false);
      assert.equal((await check(code)).data?.recipientName, null);
      await choose(true);

      // Once withdrawn, the page says so, drops the name and gives no reason.
      as(issuer);
      const withdrawn = await client.POST(
        '/api/v1/classes/{classId}/credential-issuances/{issuanceId}/revoke',
        {
          params: { path: { classId, issuanceId } },
          body: { reason: 'Private: recorded for the wrong class' },
        },
      );
      assert.equal(
        withdrawn.response.status,
        200,
        JSON.stringify(withdrawn.error),
      );
      const after = await check(code);
      assert.equal(after.data?.status, 'revoked');
      assert.equal(after.data?.recipientName, null);
      assert.doesNotMatch(JSON.stringify(after.data), /Private/);

      // Once a badge is approved, recording a completion issues it. The
      // withdrawn certificate stays withdrawn.
      as(author);
      const badge = await client.POST(
        '/api/v1/classes/{classId}/credential-versions',
        {
          params: { path: { classId } },
          body: {
            revision: 1,
            title: 'Good listener',
            kind: 'digital_badge',
            idempotencyKey: 'listener-badge',
          },
        },
      );
      const badgeVersionId = badge.data?.versionId ?? '';
      as(issuer);
      await client.POST(
        '/api/v1/classes/{classId}/credential-versions/{versionId}/transition',
        {
          params: { path: { classId, versionId: badgeVersionId } },
          body: { state: 'published' },
        },
      );
      await api.signIn('staff-a');
      const corrected = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/completion',
        {
          params: { path: { classEnrollmentId } },
          body: {
            policyId,
            result: { status: 'completed' },
            idempotencyKey: 'listening-completion-corrected',
          },
        },
      );
      assert.equal(
        corrected.response.status,
        200,
        JSON.stringify(corrected.error),
      );
      as(learner);
      const all = await client.GET('/api/v1/my-learning/credentials', {
        params: { query: {} },
      });
      assert.deepEqual(
        all.data?.items.map((item) => [item.title, item.status]).sort(),
        [
          ['Foundations of listening', 'revoked'],
          ['Good listener', 'current'],
        ],
      );
    } finally {
      await api.close();
    }
  },
);
