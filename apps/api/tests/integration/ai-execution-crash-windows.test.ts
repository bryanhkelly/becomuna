import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createDatabase } from '../../src/foundation/database.js';
import {
  dispatchGeneration,
  type GenerationDispatchStore,
} from '../../src/modules/ai/generation-dispatch.js';
import { createGenerationDispatchRepository } from '../../src/modules/ai/generation-dispatch-repository.js';
import { renderPrivateTextCandidate } from '../../src/modules/instruction/text-candidate.js';
import { buildSyntheticLesson } from '../knowledge-to-product-fixture.js';
import {
  adminPsql,
  disposableRun,
  resetDisposableDatabase,
  RUNTIME_PASSWORD,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_ai_crash_windows';
const WORKER = 'becomuna_generation_worker_runtime';
const generationSeed = fileURLToPath(
  new URL(
    '../../../../packages/database/schema/fixtures/knowledge-generation-seed.sql',
    import.meta.url,
  ),
);
// The generation seed's asset carries its default source digest.
const organizationId = '00000000-0000-4000-8000-000000000001';
const budgetId = 'dc000000-0000-4000-8000-000000000001';
const actorId = '00000000-0000-4000-8000-00000000000c';
const assetId = 'dc000000-0000-4000-8000-000000000002';
const grantId = 'dc000000-0000-4000-8000-000000000003';
const connectionId = 'dc000000-0000-4000-8000-000000000004';

void test(
  '0066 crash windows preserve atomic intent and prevent blind restart retries',
  disposableRun,
  async (t) => {
    const lesson = buildSyntheticLesson();
    const guide = lesson.generation.find(
      ({ spec }) => spec.kind === 'study_guide',
    );
    assert.ok(guide);
    const connections: ReturnType<typeof createDatabase>[] = [];
    const stores: GenerationDispatchStore[] = [];
    try {
      const database = resetDisposableDatabase(DATABASE);
      const query = database.read;
      database.admin(`
        INSERT INTO public.organizations(id,name,legal_name,status)
        VALUES('${organizationId}','Generation crash fixture','Generation crash fixture','active');
        INSERT INTO public.persons(id,given_name,family_name,status)
        VALUES('${actorId}','Fixture','Author','active');
      `);
      adminPsql(DATABASE, '', generationSeed, {
        generation_source_digest: lesson.extraction.sourceDigest,
      });
      const reservationSql = (key: string, digest: string) => `
        SELECT becomuna_auth.reserve_generation_fixture(
          '${randomUUID()}','${key}','${organizationId}','${budgetId}',
          '${actorId}','${assetId}','${lesson.extraction.sourceDigest}',
          '${grantId}','${connectionId}','${digest}','v1',
          now()+interval '1 hour',10
        )
      `;
      const reserve = (key: string, digest: string) =>
        query(reservationSql(key, digest));
      const execution = (key: string) =>
        query(
          "SELECT state || ':' || revision || ':' || coalesce(artifact_digest,'') " +
            "FROM public.generation_executions WHERE operation_key='" +
            key +
            "'",
        );
      const reserved = () =>
        query(
          `SELECT reserved_micros FROM public.generation_budgets WHERE id='${budgetId}'`,
        );
      const receiptFor = (key: string, digest: string) => ({
        operationKey: key,
        requestDigest: digest,
        configurationRevision: 'v1',
        artifactDigest: renderPrivateTextCandidate(guide.spec, digest).digest,
      });

      // The generation worker has its own restricted login.
      database.admin(
        `DO $$ BEGIN
           CREATE ROLE ${WORKER} LOGIN PASSWORD '${RUNTIME_PASSWORD}'
             NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
         EXCEPTION WHEN duplicate_object THEN
           ALTER ROLE ${WORKER} PASSWORD '${RUNTIME_PASSWORD}';
         END $$;
         GRANT becomuna_generation_worker TO ${WORKER};
         GRANT CONNECT ON DATABASE ${DATABASE} TO ${WORKER};`,
      );
      const workerUrl = new URL(database.runtimeUrl);
      workerUrl.username = WORKER;
      workerUrl.password = RUNTIME_PASSWORD;
      const restartWorker = async (index: number) => {
        const previous = connections[index];
        if (previous) await previous.close();
        const connection = createDatabase({
          connectionString: workerUrl.toString(),
          databaseName: DATABASE,
          runtimeRole: WORKER,
          appRole: 'becomuna_generation_worker',
          poolMax: 1,
        });
        connections[index] = connection;
        const store = createGenerationDispatchRepository(connection);
        stores[index] = store;
        return store;
      };
      await restartWorker(0);

      await t.test(
        'CR-00 connection loss rolls back uncommitted admission',
        () => {
          const key = 'crash-admission-abort';
          const digest = guide.digest;
          // The administrator reserves inside a transaction and disconnects
          // without COMMIT, which injects connection loss.
          const [admitted, uncommitted] = adminPsql(
            DATABASE,
            `BEGIN;
             ${reservationSql(key, digest)};
             SELECT count(*) FROM public.generation_executions WHERE operation_key='${key}';`,
          )
            .trim()
            .split('\n')
            .filter((line) => line !== 'BEGIN');
          assert.equal(admitted, 't');
          assert.equal(uncommitted, '1');
          assert.equal(
            query(
              `SELECT count(*) FROM public.generation_executions WHERE operation_key='${key}'`,
            ),
            '0',
          );
          assert.equal(reserved(), '0');
          assert.equal(
            query(
              `SELECT count(*) FROM public.domain_events WHERE aggregate_type='generation_execution' AND payload->>'requestDigest'='${digest}'`,
            ),
            '0',
          );
        },
      );

      await t.test(
        'CR-01 restarted worker claims a committed reservation once',
        async () => {
          const key = 'crash-before-claim';
          const digest = guide.digest;
          assert.equal(reserve(key, digest), 't');
          let calls = 0;
          let store = await restartWorker(0);
          const receipt = await dispatchGeneration(store, key, digest, () => {
            calls += 1;
            return Promise.resolve(receiptFor(key, digest));
          });
          assert.equal(calls, 1);
          assert.equal(execution(key), `submitted:2:${receipt.artifactDigest}`);
          store = await restartWorker(0);
          await assert.rejects(
            dispatchGeneration(store, key, digest, () => {
              calls += 1;
              return Promise.resolve(receiptFor(key, digest));
            }),
            /denied/,
          );
          assert.equal(calls, 1);
          assert.equal(reserved(), '10');
        },
      );

      await t.test(
        'CR-02 post-claim loss cannot redispatch before reconciliation',
        async () => {
          const key = 'crash-after-claim';
          const digest = guide.digest;
          assert.equal(reserve(key, digest), 't');
          let store = await restartWorker(0);
          const claim = await store.claim(key, digest);
          assert.ok(claim);
          assert.equal(claim.state, 'submitted');
          assert.equal(execution(key), 'submitted:1:');
          store = await restartWorker(0);
          let calls = 0;
          await assert.rejects(
            dispatchGeneration(store, key, digest, () => {
              calls += 1;
              return Promise.resolve(receiptFor(key, digest));
            }),
            /denied/,
          );
          assert.equal(calls, 0);
          assert.equal(execution(key), 'submitted:1:');
          assert.equal(reserved(), '20');
        },
      );

      await t.test(
        'CR-03 possible provider submission remains uncertain after restart',
        async () => {
          const key = 'crash-after-possible-submit';
          const digest = guide.digest;
          assert.equal(reserve(key, digest), 't');
          let store = await restartWorker(0);
          let calls = 0;
          await assert.rejects(
            dispatchGeneration(store, key, digest, () => {
              calls += 1;
              return Promise.reject(
                new Error(
                  'synthetic connection loss after provider submission',
                ),
              );
            }),
            /requires reconciliation/,
          );
          assert.equal(execution(key), 'uncertain:2:');
          store = await restartWorker(0);
          await assert.rejects(
            dispatchGeneration(store, key, digest, () => {
              calls += 1;
              return Promise.resolve(receiptFor(key, digest));
            }),
            /denied/,
          );
          assert.equal(calls, 1);
          assert.equal(execution(key), 'uncertain:2:');
          assert.equal(reserved(), '30');
        },
      );

      await t.test(
        'CR-04 receipt survives consumer loss before native import',
        async () => {
          const key = 'crash-after-receipt-before-import';
          const digest = guide.digest;
          assert.equal(reserve(key, digest), 't');
          let store = await restartWorker(0);
          let calls = 0;
          const receipt = await dispatchGeneration(store, key, digest, () => {
            calls += 1;
            return Promise.resolve(receiptFor(key, digest));
          });
          // Consumer loss occurs after the durable receipt, before any native import.
          store = await restartWorker(0);
          await assert.rejects(
            dispatchGeneration(store, key, digest, () => {
              calls += 1;
              return Promise.resolve(receiptFor(key, digest));
            }),
            /denied/,
          );
          assert.equal(calls, 1);
          assert.equal(execution(key), `submitted:2:${receipt.artifactDigest}`);
          assert.equal(reserved(), '40');
          assert.equal(
            query(
              `SELECT count(*) FROM public.domain_events e JOIN public.generation_executions x ON x.id=e.aggregate_id WHERE x.operation_key='${key}' AND e.event_kind='generation.receipt_recorded'`,
            ),
            '1',
          );
        },
      );
    } finally {
      await Promise.all(connections.map((connection) => connection.close()));
    }
  },
);
