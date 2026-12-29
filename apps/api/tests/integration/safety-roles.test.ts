import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { contextHeaders } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_safety_roles';
const organizationId = 'f1000000-0000-4000-8000-000000000001';
const operationId = 'f1000000-0000-4000-8000-000000000006';
const learnerId = 'f1000000-0000-4000-8000-000000000020';
const teacherId = 'f1000000-0000-4000-8000-000000000021';

void test(
  'A manager gives the safeguarding, health and support roles and turns safety reporting on',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({ database: DATABASE });
      const { client, signIn, selectOrganization } = api;
      const headers = contextHeaders(organizationId, operationId);
      const path = { organizationId };
      /** Grace also works at another organization, so chooses this one. */
      const signInGrace = async () => {
        await signIn('teacher-a');
        selectOrganization(organizationId);
      };
      type Role =
        | 'safeguarding_team'
        | 'health_staff'
        | 'support_coordinator'
        | 'finance';
      const give = (
        roleCode: Role,
        scopeKind: 'organization' | 'operation' | 'site',
      ) =>
        client.POST('/api/v1/organizations/{organizationId}/role-assignments', {
          headers,
          params: { path },
          body: {
            assignmentId: randomUUID(),
            personId: teacherId,
            roleCode,
            scopeKind,
            scopeId:
              scopeKind === 'organization' ? organizationId : operationId,
          },
        });
      const programs = () =>
        client.GET('/api/v1/organizations/{organizationId}/safety-reporting', {
          headers,
          params: { path },
        });
      const program = async () =>
        (await programs()).data?.items.find(
          (item) => item.operationId === operationId,
        );
      const turn = (enabled: boolean, idempotencyKey: string) =>
        client.PUT(
          '/api/v1/organizations/{organizationId}/safety-reporting/{operationId}',
          {
            headers,
            params: { path: { organizationId, operationId } },
            body: {
              enabled,
              ...(enabled
                ? {
                    reviewerName: 'Dr Lee',
                    reviewerRole: 'Counsel',
                    reviewedOn: '2026-01-15',
                  }
                : {}),
              idempotencyKey,
            },
          },
        );
      const holds = () =>
        client.GET('/api/v1/student-custody-holds', {
          headers,
          params: { query: { operationId } },
        });
      const visit = () =>
        client.POST('/api/v1/student-health-visits', {
          headers,
          body: {
            operationId,
            personId: learnerId,
            occurredAt: '2026-03-10T15:00:00.000Z',
            details: { observation: 'Headache' },
            idempotencyKey: randomUUID(),
          },
        });
      const plan = () =>
        client.POST('/api/v1/student-support-plans', {
          headers,
          body: {
            operationId,
            personId: learnerId,
            goals: { reading: 'Daily practice' },
            idempotencyKey: randomUUID(),
          },
        });
      /** Refused without saying whether the record exists. */
      const refused = async (answer: Promise<{ response: Response }>) => {
        const { status } = (await answer).response;
        assert.ok(status === 403 || status === 404, `answered ${status}`);
      };

      // A teacher opens none of this work and cannot give the roles.
      await signInGrace();
      await refused(holds());
      await refused(visit());
      await refused(give('health_staff', 'operation'));
      await refused(programs());
      await refused(turn(true, randomUUID()));

      // Sam runs the center and is the only person on its team.
      await signIn('staff-a');
      const before = await program();
      assert.deepEqual([before?.enabled, before?.teamSize], [false, 1]);
      assert.equal((await turn(true, randomUUID())).response.status, 422);
      const forSite = await give('safeguarding_team', 'site');
      assert.notEqual(forSite.response.status, 201);

      // Turning official records on is a manager's reviewed decision.
      const recordsPath =
        '/api/v1/organizations/{organizationId}/official-records';
      const records = async () =>
        (
          await client.GET(recordsPath, { headers, params: { path } })
        ).data?.items.find((item) => item.operationId === operationId);
      const keepRecords = (enabled: boolean, reviewed = true) =>
        client.PUT(`${recordsPath}/{operationId}`, {
          headers,
          params: { path: { organizationId, operationId } },
          body: {
            enabled,
            ...(reviewed
              ? {
                  reviewerName: 'Dr Lee',
                  reviewerRole: 'Registrar',
                  reviewedOn: '2026-01-15',
                }
              : {}),
            idempotencyKey: randomUUID(),
          },
        });
      const requirement = () =>
        client.POST(
          '/api/v1/operations/{operationId}/graduation-requirements',
          {
            headers,
            params: { path: { operationId } },
            body: {
              requirements: [{ title: 'Portfolio' }],
              idempotencyKey: randomUUID(),
            },
          },
        );
      assert.equal((await records())?.enabled, false);
      assert.notEqual((await requirement()).response.status, 200);
      assert.equal((await keepRecords(true, false)).response.status, 422);
      assert.equal((await keepRecords(true)).response.status, 200);
      const kept = await records();
      assert.deepEqual(
        [kept?.enabled, kept?.inUse, kept?.reviewerName, kept?.reviewedOn],
        [true, false, 'Dr Lee', '2026-01-15'],
      );
      assert.equal((await keepRecords(false, false)).response.status, 200);
      assert.equal((await records())?.enabled, false);
      await signInGrace();
      await refused(keepRecords(true));
      // Someone from outside reads and changes none of it.
      await signIn('outsider');
      await refused(client.GET(recordsPath, { headers, params: { path } }));
      await refused(requirement());
      const ofProgram = { headers, params: { path: { operationId } } };
      await refused(
        client.GET(
          '/api/v1/operations/{operationId}/graduation-requirements',
          ofProgram,
        ),
      );
      await refused(
        client.GET(
          '/api/v1/operations/{operationId}/my-official-records',
          ofProgram,
        ),
      );
      await refused(
        client.POST(
          '/api/v1/graduation-confirmations/{confirmationId}/withdrawal',
          {
            headers,
            params: { path: { confirmationId: randomUUID() } },
            body: {},
          },
        ),
      );
      await refused(
        client.POST('/api/v1/credential-releases/{releaseId}/file', {
          headers,
          params: { path: { releaseId: randomUUID() } },
          body: {},
        }),
      );
      await signIn('staff-a');

      // Nobody gets these roles until a birth date here shows an adult.
      for (const role of [
        'safeguarding_team',
        'health_staff',
        'support_coordinator',
        'finance',
      ] as const) {
        const unknown = await give(
          role,
          role === 'finance' ? 'organization' : 'operation',
        );
        assert.equal(unknown.response.status, 422, role);
        assert.match(JSON.stringify(unknown.error), /only for adults/);
      }
      const profileId = randomUUID();
      const born = (birthDate: string) =>
        client.PUT(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId}',
          {
            headers,
            params: { path: { organizationId, operationId, profileId } },
            body: { personId: teacherId, displayName: 'Grace', birthDate },
          },
        );
      const child = `${new Date().getUTCFullYear() - 10}-01-01`;
      assert.equal((await born(child)).response.status, 200);
      assert.equal(
        (await give('health_staff', 'operation')).response.status,
        422,
      );
      assert.equal((await born('1985-04-12')).response.status, 200);

      // Each role opens its own work only.
      const health = await give('health_staff', 'operation');
      assert.equal(health.response.status, 201, JSON.stringify(health.error));
      await signInGrace();
      assert.equal((await visit()).response.status, 200);
      await refused(holds());
      await signIn('staff-a');
      const team = await give('safeguarding_team', 'operation');
      assert.equal(team.response.status, 201, JSON.stringify(team.error));
      await signInGrace();
      const listed = await holds();
      assert.equal(listed.response.status, 200, JSON.stringify(listed.error));
      await refused(plan());
      await signIn('staff-a');
      const support = await give('support_coordinator', 'operation');
      assert.equal(support.response.status, 201, JSON.stringify(support.error));
      await signInGrace();
      const planned = await plan();
      assert.equal(planned.response.status, 200, JSON.stringify(planned.error));

      // Billing opens to somebody given the finance role, and to no one before.
      const invoices = async () =>
        (
          await client.GET('/api/v1/organizations/{organizationId}/invoices', {
            headers,
            params: { path },
          })
        ).data?.items.some(
          (invoice) => invoice.id === 'f1000000-0000-4000-8000-000000000068',
        );
      assert.equal(await invoices(), false);
      await signIn('staff-a');
      const finance = await give('finance', 'organization');
      assert.equal(finance.response.status, 201, JSON.stringify(finance.error));
      await signInGrace();
      assert.equal(await invoices(), true);

      // With two people, reporting turns on, and off again.
      await signIn('staff-a');
      const key = randomUUID();
      const on = await turn(true, key);
      assert.equal(on.response.status, 200, JSON.stringify(on.error));
      assert.deepEqual((await turn(true, key)).data, on.data);
      const after = await program();
      assert.deepEqual(
        [
          after?.enabled,
          after?.teamSize,
          after?.reviewerName,
          after?.reviewedOn,
        ],
        [true, 2, 'Dr Lee', '2026-01-15'],
      );
      const alerts = await client.GET(
        '/api/v1/organizations/{organizationId}/safety-alert-setting',
        { headers, params: { path } },
      );
      assert.equal(alerts.data?.ready, true);
      assert.equal((await turn(false, randomUUID())).response.status, 200);
      assert.equal((await program())?.enabled, false);
    } finally {
      await api?.close();
    }
  },
);
