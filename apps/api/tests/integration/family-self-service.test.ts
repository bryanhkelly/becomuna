import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  createAccount,
  grantAndAcceptRoles,
  offerProgram,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const HARBOR = {
  organizationId: 'f1000000-0000-4000-8000-000000000001',
  operationId: 'f1000000-0000-4000-8000-000000000006',
};
const FIELDS = {
  organizationId: 'f1000000-0000-4000-8000-000000000002',
  operationId: 'f1000000-0000-4000-8000-000000000007',
};

void test(
  'a family signs up, adds a child without an account, applies, and the school confirms the guardian',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_family_start',
      app: mailbox.options,
    });
    try {
      const { client, signIn } = api;
      const read = api.database.read;
      const as = (session: { credential?: string | null }) =>
        api.credentials.replace(session.credential ?? '');
      const requestAccount = (email: string) =>
        client.POST('/api/v1/account-signups', {
          body: {
            email,
            givenName: 'Grace',
            familyName: 'Hopper',
            purpose: 'family',
            birthDate: '1985-12-09',
          },
        });
      const completeAccount = (
        challengeId: string,
        email: string,
        code: string,
      ) =>
        client.POST('/api/v1/account-signups/{challengeId}/completion', {
          params: { path: { challengeId } },
          body: { email, code, accessCode: 'Family-Access-2026!' },
        });
      // Nothing exists until the emailed code is redeemed, and a wrong code
      // is refused and counted.
      const email = 'Grace@Example.test';
      const sent = await requestAccount(email);
      assert.equal(sent.response.status, 202);
      const challengeId = sent.data?.challengeId ?? '';
      const code = await mailbox.codeFor(challengeId);
      assert.match(code, /^[0-9]{8}$/);
      const wrong = code === '00000000' ? '00000001' : '00000000';
      assert.equal(
        (await completeAccount(challengeId, email, wrong)).response.status,
        401,
      );
      assert.equal(read('SELECT failed_attempts FROM account_signups'), '1');
      assert.equal(
        read("SELECT count(*) FROM persons WHERE family_name='Hopper'"),
        '0',
      );
      const created = await completeAccount(challengeId, email, code);
      assert.equal(created.response.status, 201);
      const family = created.data;
      assert.ok(family);
      // A family account belongs to no organization.
      assert.equal(family.workspace.state, 'none');
      assert.deepEqual(family.workspace.roles, []);
      assert.deepEqual(family.workspace.capabilities, [
        'guardian_relationship',
      ]);
      assert.equal(
        (await completeAccount(challengeId, email, code)).response.status,
        401,
      );
      // An address with an account gets the same answer and no code.
      const before = mailbox.codes.size;
      const again = await requestAccount(email);
      assert.equal(again.response.status, 202);
      await mailbox.codeFor('');
      assert.equal(mailbox.codes.size, before);

      // The guardian adds a child. A retry returns the same child.
      as(family);
      const guardianId = family.personId;
      const birth = new Date();
      birth.setUTCFullYear(birth.getUTCFullYear() - 9);
      const child = {
        givenName: 'Lena',
        familyName: 'Hopper',
        birthDate: birth.toISOString().slice(0, 10),
        relationship: 'parent' as const,
      };
      const declarationId = randomUUID();
      const add = (id: string, body = child) =>
        client.PUT('/api/v1/me/children/{declarationId}', {
          params: { path: { declarationId: id } },
          body,
        });
      const added = await add(declarationId);
      assert.equal(added.response.status, 200, JSON.stringify(added.error));
      const childId = added.data?.personId ?? '';
      assert.deepEqual((await add(declarationId)).data, added.data);
      assert.equal(
        (await add(declarationId, { ...child, givenName: 'Lea' })).response
          .status,
        409,
      );
      // The same child twice, an adult and a birth date ahead are refused.
      assert.equal((await add(randomUUID())).response.status, 409);
      for (const birthDate of ['1990-01-01', '2999-01-01'])
        assert.equal(
          (await add(randomUUID(), { ...child, givenName: 'Ann', birthDate }))
            .response.status,
          422,
        );
      const authorities = async () =>
        (await client.GET('/api/v1/guardian-authorities')).data?.items ?? [];
      assert.deepEqual(
        (await authorities()).map((item) => [
          item.personId,
          item.scope,
          item.verifiedBy,
        ]),
        [[childId, { enrollment: true }, guardianId]],
      );

      // Another family that declares a child with the same details gets their
      // own record, not this one.
      const second = await createAccount(api, mailbox, {
        email: 'second@example.test',
        purpose: 'family',
        givenName: 'Grace',
        familyName: 'Hopper',
      });
      as(second);
      const theirs = await add(randomUUID());
      assert.equal(theirs.response.status, 200);
      assert.notEqual(theirs.data?.personId, childId);

      // A deployment that takes applications.
      const { organizationId, operationId } = HARBOR;
      await signIn('staff-a');
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Grade 4',
        key: 'grade-four',
      });
      const declarations = (organization: string) =>
        client.GET(
          '/api/v1/organizations/{organizationId}/guardian-declarations',
          { params: { path: { organizationId: organization } } },
        );
      const confirm = (
        organization: string,
        authorityId: string,
        scope: Record<string, boolean>,
      ) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/guardian-declarations/{declarationId}/confirmation',
          {
            params: { path: { organizationId: organization, declarationId } },
            body: { authorityId, scope },
          },
        );
      const full = { enrollment: true, gradebook: true, health: true };

      // Before the family applies, the school sees and confirms nothing.
      await signIn('staff-a');
      assert.deepEqual((await declarations(organizationId)).data?.items, []);
      assert.equal(
        (await confirm(organizationId, randomUUID(), full)).response.status,
        404,
      );

      // Only the child's own guardian applies for them.
      const apply = () =>
        client.POST('/api/v1/applications', {
          body: {
            deploymentId,
            personId: childId,
            idempotencyKey: 'lena-grade-four',
          },
        });
      as(second);
      assert.notEqual((await apply()).response.status, 200);
      as(family);
      const applied = await apply();
      assert.equal(applied.response.status, 200, JSON.stringify(applied.error));
      assert.equal(
        read(
          `SELECT birth_date FROM person_operation_profiles WHERE person_id='${childId}' AND operation_id='${operationId}'`,
        ),
        child.birthDate,
      );
      // The guardian cannot confirm themselves.
      assert.equal(
        (await confirm(organizationId, randomUUID(), full)).response.status,
        404,
      );

      await signIn('outsider');
      assert.deepEqual(
        (await declarations(FIELDS.organizationId)).data?.items,
        [],
      );
      assert.deepEqual(
        (await declarations(organizationId)).data?.items ?? [],
        [],
      );
      for (const organization of [FIELDS.organizationId, organizationId])
        assert.equal(
          (await confirm(organization, randomUUID(), full)).response.status,
          404,
        );

      await signIn('staff-a');
      const waiting = (await declarations(organizationId)).data?.items ?? [];
      assert.equal(waiting.length, 1);
      assert.equal(waiting[0]?.declarationId, declarationId);
      assert.equal(waiting[0]?.guardianEmail, 'grace@example.test');
      assert.equal(waiting[0]?.birthDate, child.birthDate);
      assert.equal(waiting[0]?.canGrantAll, true);

      // A registrar who does not lead the site confirms everyday access, not
      // health or custody.
      const registrar = await createAccount(api, mailbox, {
        email: 'registrar@example.test',
        purpose: 'family',
        givenName: 'Rosa',
        familyName: 'Registrar',
      });
      await grantAndAcceptRoles(
        {
          client,
          signIn: (subject) =>
            subject === 'registrar'
              ? Promise.resolve(as(registrar) as never)
              : signIn(subject),
        },
        {
          organizationId,
          operationId,
          grantor: 'staff-a',
          grantee: 'registrar',
          personId: registrar.personId,
          grants: [
            {
              assignmentId: randomUUID(),
              roleCode: 'registrar',
              scopeKind: 'operation',
              scopeId: operationId,
            },
          ],
        },
      );
      as(registrar);
      assert.equal(
        (await declarations(organizationId)).data?.items[0]?.canGrantAll,
        false,
      );
      const authorityId = randomUUID();
      assert.equal(
        (await confirm(organizationId, authorityId, full)).response.status,
        404,
      );
      // Enrollment is always part of what is confirmed.
      assert.equal(
        (await confirm(organizationId, authorityId, { gradebook: true }))
          .response.status,
        422,
      );
      const everyday = { enrollment: true, gradebook: true, attendance: true };
      const confirmed = await confirm(organizationId, authorityId, everyday);
      assert.equal(
        confirmed.response.status,
        200,
        JSON.stringify(confirmed.error),
      );
      assert.deepEqual(
        (await confirm(organizationId, authorityId, everyday)).data,
        confirmed.data,
      );
      assert.equal(
        (await confirm(organizationId, randomUUID(), everyday)).response.status,
        409,
      );
      assert.deepEqual((await declarations(organizationId)).data?.items, []);
      // Confirming gives the guardian role once, which reading records needs.
      assert.equal(
        read(
          `SELECT count(*) FROM role_assignments ra JOIN roles r ON r.id=ra.role_id
            JOIN entity_refs e ON e.id=ra.scope_id
           WHERE ra.person_id='${family.personId}' AND r.code='guardian'
             AND ra.revoked_at IS NULL AND e.organization_id='${organizationId}'`,
        ),
        '1',
      );

      // One authority remains, the one the school confirmed.
      as(family);
      assert.deepEqual(
        (await authorities()).map((item) => [
          item.authorityId,
          item.scope,
          item.verifiedBy,
        ]),
        [[authorityId, everyday, registrar.personId]],
      );
      assert.equal((await add(declarationId)).data?.authorityId, authorityId);

      // Another member of staff who leads there corrects a wrong confirmation;
      // someone from another organization cannot.
      const remove = async () =>
        (
          await client.POST(
            '/api/v1/guardian-authorities/{authorityId}/revocation',
            { params: { path: { authorityId } } },
          )
        ).response.status;
      assert.equal(await remove(), 404);
      await signIn('outsider');
      assert.equal(await remove(), 404);
      await signIn('staff-a');
      assert.equal(await remove(), 200);
      as(family);
      assert.deepEqual(await authorities(), []);

      // Without an account nobody adds a child, and the app role reads
      // neither table directly.
      api.credentials.replace('');
      assert.equal((await add(randomUUID())).response.status, 401);
      for (const table of ['account_signups', 'guardian_declarations'])
        assert.throws(() =>
          read(
            `BEGIN; SET LOCAL ROLE becomuna_app; SELECT count(*) FROM ${table}; COMMIT;`,
          ),
        );
    } finally {
      await api.close();
    }
  },
);
