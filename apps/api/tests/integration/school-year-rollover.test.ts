import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { contextHeaders } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const organizationId = 'f1000000-0000-4000-8000-000000000002';
const operationId = 'f1000000-0000-4000-8000-000000000007';
const enrollmentId = 'f1000000-0000-4000-8000-000000000034';
const learnerId = 'f1000000-0000-4000-8000-000000000023';

const day = (from: number) =>
  new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);

// Retaining, graduating, open classes, changed students and the exact state
// after an undo are proven in scenarios/school_year_rollover.sql.
void test(
  'A registrar rolls a grade over to next year and can take it back',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_school_year_rollover',
      });
      const { client, signIn } = api;
      const headers = contextHeaders(organizationId, operationId);
      // Uma administers this school, and reviews its official records.
      await signIn('outsider');
      const kept = await client.PUT(
        '/api/v1/organizations/{organizationId}/official-records/{operationId}',
        {
          headers,
          params: { path: { organizationId, operationId } },
          body: {
            enabled: true,
            reviewerName: 'Dr Lee',
            reviewerRole: 'Registrar',
            reviewedOn: '2026-01-15',
            idempotencyKey: randomUUID(),
          },
        },
      );
      assert.equal(kept.response.status, 200, JSON.stringify(kept.error));
      await signIn('teacher-b');
      const year = async (name: string, startsOn: string, endsOn: string) => {
        const made = await client.POST('/api/v1/academic-years', {
          headers,
          body: {
            operationId,
            name,
            startsOn,
            endsOn,
            idempotencyKey: randomUUID(),
          },
        });
        assert.ok(made.response.ok, JSON.stringify(made.error));
        return made.data!.academicYearId;
      };
      const fromYearId = await year('This year', day(-100), day(100));
      const toYearId = await year('Next year', day(160), day(400));
      const record = await client.POST('/api/v1/academic-students', {
        headers,
        body: {
          operationId,
          personId: learnerId,
          studentNumber: 'ROLL-1',
          idempotencyKey: randomUUID(),
        },
      });
      assert.ok(record.response.ok, JSON.stringify(record.error));
      const placed = await client.POST('/api/v1/academic-placements', {
        headers,
        body: {
          studentRecordId: record.data!.studentRecordId,
          enrollmentId,
          academicYearId: fromYearId,
          gradeLevel: '5',
          validFrom: new Date(Date.now() - 86_400_000).toISOString(),
          idempotencyKey: randomUUID(),
        },
      });
      assert.ok(placed.response.ok, JSON.stringify(placed.error));

      const preview = () =>
        client.GET('/api/v1/school-year-rollovers/preview', {
          headers,
          params: { query: { operationId, fromYearId, toYearId } },
        });
      const list = () =>
        client.GET('/api/v1/school-year-rollovers', {
          headers,
          params: { query: { operationId } },
        });
      const roll = (toGradeLevel: string, idempotencyKey: string) =>
        client.POST('/api/v1/school-year-rollovers', {
          headers,
          body: {
            operationId,
            fromYearId,
            toYearId,
            entries: [
              {
                enrollmentId,
                gradeLevel: '5',
                action: 'promote',
                toGradeLevel,
              },
            ],
            idempotencyKey,
          },
        });
      const undo = (rolloverId: string) =>
        client.POST('/api/v1/school-year-rollovers/{rolloverId}/undo', {
          headers,
          params: { path: { rolloverId } },
        });

      const seen = await preview();
      assert.equal(seen.response.status, 200, JSON.stringify(seen.error));
      assert.deepEqual(
        seen.data?.items.map((row) => [
          row.enrollmentId,
          row.gradeLevel,
          row.alreadyPlaced,
        ]),
        [[enrollmentId, '5', false]],
      );
      const key = randomUUID();
      const [first, again] = await Promise.all([
        roll('6', key),
        roll('6', key),
      ]);
      assert.equal(first.response.status, 200, JSON.stringify(first.error));
      assert.deepEqual(again.data, first.data);
      assert.equal((await roll('7', key)).response.status, 409);
      const twice = await roll('6', randomUUID());
      assert.equal(twice.response.status, 422);
      assert.match(twice.error?.message ?? '', /Nobody was moved/);
      assert.equal((await preview()).data?.items[0]?.alreadyPlaced, true);
      const rolloverId = first.data?.rolloverId ?? '';
      assert.deepEqual(
        (await list()).data?.items.map((row) => [
          row.rolloverId,
          row.promoted,
          row.undoProblem,
        ]),
        [[rolloverId, 1, null]],
      );

      // Nobody else sees the students, moves them or takes it back.
      for (const subject of [
        'staff-a',
        'guardian-a',
        'finance-a',
        'outsider',
      ]) {
        await signIn(subject);
        for (const answer of [
          await preview(),
          await list(),
          await roll('6', randomUUID()),
          await undo(rolloverId),
        ])
          assert.ok(
            [403, 404].includes(answer.response.status),
            `${subject} ${answer.response.url} ${answer.response.status}`,
          );
      }

      await signIn('teacher-b');
      assert.ok(
        [403, 404].includes((await undo(randomUUID())).response.status),
      );
      assert.equal((await undo(rolloverId)).response.status, 200);
      assert.equal((await undo(rolloverId)).response.status, 200);
      assert.equal((await preview()).data?.items[0]?.alreadyPlaced, false);
      assert.equal((await list()).data?.items[0]?.undoProblem, 'undone');
      assert.equal((await roll('6', randomUUID())).response.status, 200);
    } finally {
      await api?.close();
    }
  },
);
