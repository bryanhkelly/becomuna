import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { contextHeaders, grantAndAcceptRoles } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const organizationId = 'f1000000-0000-4000-8000-000000000001';
const operationId = 'f1000000-0000-4000-8000-000000000006';
const enrollmentId = 'f1000000-0000-4000-8000-000000000033';
const learnerId = 'f1000000-0000-4000-8000-000000000020';
const otherSchoolLearnerId = 'f1000000-0000-4000-8000-000000000023';
const teacherId = 'f1000000-0000-4000-8000-000000000021';
const guardianId = 'f1000000-0000-4000-8000-000000000022';

const day = (from: number) =>
  new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);
type Answer = { response: Response; error?: unknown };

// Compliance across several students and grades, the time between doses, and
// who is refused in the database are proven in
// scenarios/student_care_records.sql.
void test(
  'Health and support staff keep their own records, and the desk sees only alerts',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_student_care_records',
      });
      const { client, signIn, selectOrganization } = api;
      const headers = contextHeaders(organizationId, operationId);
      const about = { operationId, learnerId };
      const signInGrace = async () => {
        await signIn('teacher-a');
        selectOrganization(organizationId);
      };
      const done = <T extends Answer>(answer: T): T => {
        assert.equal(
          answer.response.status,
          200,
          `${answer.response.url} ${JSON.stringify(answer.error)}`,
        );
        return answer;
      };
      const invalid = (answer: Answer, words: RegExp) => {
        assert.equal(answer.response.status, 422, answer.response.url);
        assert.match(JSON.stringify(answer.error), words);
      };

      await signIn('staff-a');
      const authorityId = randomUUID();
      const authority = await client.POST(
        '/api/v1/organizations/{organizationId}/guardian-authorities',
        {
          headers: { ...headers, 'idempotency-key': authorityId },
          params: { path: { organizationId } },
          body: {
            authorityId,
            guardianId,
            dependentId: learnerId,
            scope: { health: true, attendance: true },
          },
        },
      );
      assert.equal(authority.response.status, 201);
      done(
        await client.PUT(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId}',
          {
            headers,
            params: {
              path: { organizationId, operationId, profileId: randomUUID() },
            },
            body: {
              personId: teacherId,
              displayName: 'Grace',
              birthDate: '1985-04-12',
            },
          },
        ),
      );
      const give = async (roleCode: 'health_staff' | 'support_coordinator') => {
        await signIn('staff-a');
        const given = await client.POST(
          '/api/v1/organizations/{organizationId}/role-assignments',
          {
            headers,
            params: { path: { organizationId } },
            body: {
              assignmentId: randomUUID(),
              personId: teacherId,
              roleCode,
              scopeKind: 'operation',
              scopeId: operationId,
            },
          },
        );
        assert.equal(given.response.status, 201, JSON.stringify(given.error));
        await signInGrace();
      };

      // Health.
      const students = () =>
        client.GET('/api/v1/student-health/students', {
          headers,
          params: { query: { operationId, view: 'missing' } },
        });
      const student = (id = learnerId) =>
        client.GET('/api/v1/student-health/students/{learnerId}', {
          headers,
          params: { path: { learnerId: id }, query: { operationId } },
        });
      const mine = (id = learnerId) =>
        client.GET('/api/v1/me/student-health', {
          headers,
          params: { query: { learnerId: id } },
        });
      const requirements = () =>
        client.GET('/api/v1/student-health/immunization-requirements', {
          headers,
          params: { query: { operationId } },
        });
      const require = (doses: number, fromGrade?: number, toGrade?: number) =>
        client.POST('/api/v1/student-health/immunization-requirements', {
          headers,
          body: {
            operationId,
            title: 'MMR',
            doses,
            ...(fromGrade === undefined ? {} : { fromGrade }),
            ...(toGrade === undefined ? {} : { toGrade }),
          },
        });
      const retire = (requirementId: string) =>
        client.POST(
          '/api/v1/student-health/immunization-requirements/{requirementId}/retire',
          {
            headers,
            params: { path: { requirementId } },
            body: { operationId },
          },
        );
      const shots = (
        requirementId: string,
        doseDates: string[],
        extra: { exemption?: 'medical'; dueOn?: string } = {},
        idempotencyKey: string = randomUUID(),
        id = learnerId,
      ) =>
        client.POST('/api/v1/student-health/immunizations', {
          headers,
          body: {
            operationId,
            learnerId: id,
            requirementId,
            doseDates,
            ...extra,
            idempotencyKey,
          },
        });
      const alert = (idempotencyKey: string, name = 'Peanuts') =>
        client.POST('/api/v1/student-health/alerts', {
          headers,
          body: {
            ...about,
            kind: 'allergy',
            name,
            instructions: 'Use the EpiPen',
            severe: true,
            shownAtDesk: true,
            idempotencyKey,
          },
        });
      const endAlert = (alertId: string) =>
        client.POST('/api/v1/student-health/alerts/{alertId}/end', {
          headers,
          params: { path: { alertId } },
        });
      const permit = (
        signer: { guardianId?: string; signedByName?: string },
        idempotencyKey: string = randomUUID(),
      ) =>
        client.POST('/api/v1/student-health/medications', {
          headers,
          body: {
            ...about,
            medicine: 'Inhaler',
            dose: '2 puffs',
            instructions: 'When wheezing',
            startsOn: day(-3),
            endsOn: day(30),
            minHoursBetween: 4,
            ...signer,
            idempotencyKey,
          },
        });
      const endMedicine = (medicationId: string) =>
        client.POST('/api/v1/student-health/medications/{medicationId}/end', {
          headers,
          params: { path: { medicationId } },
        });
      const at = new Date(Date.now() - 60_000).toISOString();
      const dose = (medicationId: string, idempotencyKey: string) =>
        client.POST('/api/v1/student-health/medications/{medicationId}/doses', {
          headers,
          params: { path: { medicationId } },
          body: { at, outcome: 'given', idempotencyKey },
        });
      const removeDose = (doseId: string) =>
        client.POST('/api/v1/student-health/doses/{doseId}/remove', {
          headers,
          params: { path: { doseId } },
          body: { reason: 'Wrong student' },
        });

      // Behavior.
      const incidents = () =>
        client.GET('/api/v1/behavior-incidents', {
          headers,
          params: { query: { operationId, view: 'all' } },
        });
      const findStudents = () =>
        client.GET('/api/v1/behavior-incidents/students', {
          headers,
          params: { query: { operationId, search: 'ada' } },
        });
      const incident = (incidentId: string) =>
        client.GET('/api/v1/behavior-incidents/{incidentId}', {
          headers,
          params: { path: { incidentId } },
        });
      const report = (
        idempotencyKey: string,
        description = 'Pushed another student',
        id = learnerId,
      ) =>
        client.POST('/api/v1/behavior-incidents', {
          headers,
          body: {
            operationId,
            learnerId: id,
            occurredAt: at,
            category: 'fighting',
            description,
            idempotencyKey,
          },
        });
      const act = (incidentId: string, idempotencyKey: string) =>
        client.POST('/api/v1/behavior-incidents/{incidentId}/actions', {
          headers,
          params: { path: { incidentId } },
          body: { action: 'detention', startsOn: day(1), idempotencyKey },
        });
      const call = (incidentId: string) =>
        client.POST('/api/v1/behavior-incidents/{incidentId}/contacts', {
          headers,
          params: { path: { incidentId } },
          body: {
            contactName: 'Ruth',
            method: 'phone',
            outcome: 'reached',
            idempotencyKey: randomUUID(),
          },
        });
      const resolve = (incidentId: string) =>
        client.POST('/api/v1/behavior-incidents/{incidentId}/resolve', {
          headers,
          params: { path: { incidentId } },
        });
      const remove = (incidentId: string) =>
        client.POST('/api/v1/behavior-incidents/{incidentId}/remove', {
          headers,
          params: { path: { incidentId } },
          body: { reason: 'Wrong student' },
        });

      await give('health_staff');
      const requirementId = done(await require(1)).data!.requirementId;
      assert.equal(done(await require(2)).data!.requirementId, requirementId);
      invalid(await require(2, 7, 3), /last grade/);
      assert.deepEqual(done(await requirements()).data?.items, [
        {
          requirementId,
          title: 'MMR',
          doses: 2,
          fromGrade: null,
          toGrade: null,
        },
      ]);
      const status = async () =>
        done(await student()).data?.immunizations[0]?.status;
      const waiting = async () =>
        done(await students()).data?.items.some(
          (row) => row.learnerId === learnerId,
        );
      assert.equal(await waiting(), true);
      const shotKey = randomUUID();
      const dueOn = day(30);
      const first = done(
        await shots(requirementId, [day(-900)], { dueOn }, shotKey),
      );
      assert.deepEqual(
        done(await shots(requirementId, [day(-900)], { dueOn }, shotKey)).data,
        first.data,
      );
      assert.equal(
        (await shots(requirementId, [], {}, shotKey)).response.status,
        409,
      );
      assert.equal(await status(), 'due');
      assert.equal(await waiting(), false);
      invalid(await shots(requirementId, [day(5)]), /future/);
      done(await shots(requirementId, [], { exemption: 'medical' }));
      assert.equal(await status(), 'exempt');
      done(await shots(requirementId, [day(-900), day(-400)]));
      assert.equal(await status(), 'met');

      const alertKey = randomUUID();
      const alertId = done(await alert(alertKey)).data!.alertId;
      assert.equal(done(await alert(alertKey)).data!.alertId, alertId);
      assert.equal((await alert(alertKey, 'Milk')).response.status, 409);

      invalid(await permit({}), /guardian who signed/);
      invalid(await permit({ guardianId: teacherId }), /guardian who signed/);
      done(await permit({ signedByName: 'Pat Lopez' }));
      const medicineKey = randomUUID();
      const medicationId = done(await permit({ guardianId }, medicineKey)).data!
        .medicationId;
      assert.equal(
        done(await permit({ guardianId }, medicineKey)).data!.medicationId,
        medicationId,
      );
      const doseKey = randomUUID();
      const [given, retried] = await Promise.all([
        dose(medicationId, doseKey),
        dose(medicationId, doseKey),
      ]);
      assert.deepEqual(done(retried).data, done(given).data);
      invalid(await dose(medicationId, randomUUID()), /too soon/);
      const { doseId } = given.data!;
      done(await removeDose(doseId));
      done(await removeDose(doseId));
      const kept = done(await dose(medicationId, randomUUID())).data!.doseId;
      const record = done(await student()).data;
      assert.deepEqual(
        record?.guardians.map((item) => item.personId),
        [guardianId],
      );
      assert.deepEqual(
        record?.medications
          .find((item) => item.medicationId === medicationId)
          ?.doses.map((item) => [item.doseId, item.outcome]),
        [[kept, 'given']],
      );

      const refused = async (who: string, answers: Promise<Answer>[]) => {
        for (const answer of await Promise.all(answers))
          assert.ok(
            [403, 404].includes(answer.response.status),
            `${who} ${answer.response.url} ${answer.response.status}`,
          );
      };
      const health = () => [
        students(),
        student(),
        requirements(),
        require(3),
        retire(requirementId),
        shots(requirementId, []),
        alert(randomUUID()),
        endAlert(alertId),
        permit({ guardianId }),
        endMedicine(medicationId),
        dose(medicationId, randomUUID()),
        removeDose(kept),
      ];
      // Health staff open nothing about behavior, nor another school's student.
      await refused('health staff', [
        incidents(),
        findStudents(),
        report(randomUUID()),
        student(otherSchoolLearnerId),
        shots(requirementId, [], {}, randomUUID(), otherSchoolLearnerId),
        mine(),
      ]);

      await give('support_coordinator');
      assert.deepEqual(
        done(await findStudents()).data?.items.map((item) => item.learnerId),
        [learnerId],
      );
      const reportKey = randomUUID();
      const incidentId = done(await report(reportKey)).data!.incidentId;
      assert.equal(done(await report(reportKey)).data!.incidentId, incidentId);
      assert.equal(
        (await report(reportKey, 'Something else')).response.status,
        409,
      );
      await refused('support staff', [
        report(randomUUID(), 'Elsewhere', otherSchoolLearnerId),
        incident(randomUUID()),
      ]);
      invalid(await resolve(incidentId), /what the school did/);
      const actKey = randomUUID();
      const acted = done(await act(incidentId, actKey));
      assert.deepEqual(done(await act(incidentId, actKey)).data, acted.data);
      done(await call(incidentId));
      const read = done(await incident(incidentId)).data;
      assert.deepEqual(
        read?.entries.map((entry) => [entry.kind, entry.action, entry.endsOn]),
        [
          ['action', 'detention', day(1)],
          ['contact', null, null],
        ],
      );
      done(await resolve(incidentId));
      done(await resolve(incidentId));
      invalid(await call(incidentId), /finished/);
      const listed = done(await incidents()).data;
      assert.deepEqual(
        [
          listed?.total,
          listed?.items[0]?.state,
          listed?.items[0]?.familyReached,
        ],
        [1, 'resolved', true],
      );
      const behavior = () => [
        incidents(),
        findStudents(),
        incident(incidentId),
        report(randomUUID()),
        act(incidentId, randomUUID()),
        call(incidentId),
        resolve(incidentId),
        remove(incidentId),
      ];

      // A guardian with health authority reads their own child's record only.
      await signIn('guardian-a');
      const own = done(await mine()).data?.items;
      assert.deepEqual(
        own?.map((school) => [
          school.operationId,
          school.alerts.length,
          school.medications.length,
        ]),
        [[operationId, 1, 2]],
      );
      await refused('guardian', [
        mine(otherSchoolLearnerId),
        ...health(),
        ...behavior(),
      ]);
      for (const subject of ['finance-a', 'outsider']) {
        await signIn(subject);
        await refused(subject, [mine(), ...health(), ...behavior()]);
      }

      // The desk is told what health staff chose to show, until it ends.
      await grantAndAcceptRoles(api, {
        organizationId,
        operationId,
        grantor: 'staff-a',
        grantee: 'teacher-a',
        personId: teacherId,
        grants: [
          {
            assignmentId: randomUUID(),
            roleCode: 'registrar',
            scopeKind: 'operation',
            scopeId: operationId,
          },
        ],
      });
      await signInGrace();
      const desk = async () =>
        done(
          await client.GET('/api/v1/school-office/students/{enrollmentId}', {
            headers,
            params: { path: { enrollmentId }, query: { operationId } },
          }),
        ).data?.healthAlerts;
      assert.deepEqual(await desk(), [
        {
          alertId,
          kind: 'allergy',
          name: 'Peanuts',
          instructions: 'Use the EpiPen',
          severe: true,
        },
      ]);
      done(await endAlert(alertId));
      assert.deepEqual(await desk(), []);
      done(await endMedicine(medicationId));
      assert.match(
        JSON.stringify((await dose(medicationId, randomUUID())).error),
        /does not cover this time|too soon/,
      );
      done(await retire(requirementId));
      assert.deepEqual(done(await student()).data?.immunizations, []);
      done(await remove(incidentId));
      assert.equal(done(await incidents()).data?.total, 0);
    } finally {
      await api?.close();
    }
  },
);
