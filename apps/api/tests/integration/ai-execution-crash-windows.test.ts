import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from 'pg';
import { createDatabase } from '../../src/foundation/database.js';
import { sha256 } from '../../src/foundation/semantic-identity.js';
import {
  dispatchGeneration,
  type GenerationDispatchStore,
} from '../../src/modules/ai/generation-dispatch.js';
import { createGenerationDispatchRepository } from '../../src/modules/ai/generation-dispatch-repository.js';
import { renderPrivateTextCandidate } from '../../src/modules/instruction/text-candidate.js';
import { buildSyntheticLesson } from '../knowledge-to-product-fixture.js';

const admin = process.env['BECOMUNA_ADMIN_URL'];
const disposable = process.env['BECOMUNA_DISPOSABLE'] === '1';
const local = Boolean(
  admin &&
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(admin).hostname),
);

if (process.env['CI'] === 'true' && (!disposable || !local)) {
  throw new Error('CI requires a local disposable generation database.');
}

const root = new URL('../../../../', import.meta.url);
const organizationId = '00000000-0000-4000-8000-000000000001';
const budgetId = 'dc000000-0000-4000-8000-000000000001';
const actorId = '00000000-0000-4000-8000-00000000000c';
const assetId = 'dc000000-0000-4000-8000-000000000002';
const grantId = 'dc000000-0000-4000-8000-000000000003';
const connectionId = 'dc000000-0000-4000-8000-000000000004';

void test(
  '0066 crash windows preserve atomic intent and prevent blind restart retries',
  {
    skip: !disposable || !local ? 'local disposable database required' : false,
  },
  async (t) => {
    if (!admin) throw new Error('Explicit local admin URL required');
    const suffix = randomBytes(8).toString('hex');
    const name = 'becomuna_test_ai_crash_' + suffix;
    const runtime = 'generation_crash_' + suffix;
    const password = randomBytes(24).toString('hex');
    const target = new URL(admin);
    const maintenance = new URL(admin);
    maintenance.pathname = '/postgres';
    target.pathname = '/' + name;
    const psql = (url: URL, args: string[]) =>
      execFileSync(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-d', url.toString(), ...args],
        { encoding: 'utf8' },
      ).trim();
    const query = (sql: string) => psql(target, ['-Atq', '-c', sql]);
    const file = (path: string, variables: string[] = []) =>
      psql(target, [...variables, '-f', fileURLToPath(new URL(path, root))]);

    const lesson = buildSyntheticLesson();
    const guide = lesson.generation.find(
      ({ spec }) => spec.kind === 'study_guide',
    );
    assert.ok(guide);
    let createdDatabase = false;
    let createdRole = false;
    const connections: ReturnType<typeof createDatabase>[] = [];
    const stores: GenerationDispatchStore[] = [];
    try {
      psql(maintenance, ['-c', 'CREATE DATABASE ' + name]);
      createdDatabase = true;
      file('packages/database/schema/schema.sql');
      query(`
        INSERT INTO public.organizations(id,name,legal_name,status)
        VALUES('${organizationId}','Generation crash fixture','Generation crash fixture','active');
        INSERT INTO public.persons(id,given_name,family_name,status)
        VALUES('${actorId}','Fixture','Author','active');
      `);
      file('packages/database/schema/fixtures/knowledge-generation-seed.sql', [
        '-v',
        'generation_source_digest=' + lesson.extraction.sourceDigest,
      ]);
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

      psql(maintenance, [
        '-c',
        `CREATE ROLE ${runtime} LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE`,
      ]);
      createdRole = true;
      query(`GRANT becomuna_generation_worker TO ${runtime};
        GRANT CONNECT ON DATABASE ${name} TO ${runtime};`);
      const workerUrl = new URL(target);
      workerUrl.username = runtime;
      workerUrl.password = password;
      const restartWorker = async (index: number) => {
        const previous = connections[index];
        if (previous) await previous.close();
        const connection = createDatabase({
          connectionString: workerUrl.toString(),
          databaseName: name,
          runtimeRole: runtime,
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
        async () => {
          const key = 'crash-admission-abort';
          const digest = sha256(key);
          const admission = new Client({ connectionString: target.toString() });
          await admission.connect();
          try {
            await admission.query('BEGIN');
            const result = await admission.query<{
              reserve_generation_fixture: boolean;
            }>(reservationSql(key, digest));
            assert.equal(result.rows[0]?.reserve_generation_fixture, true);
            const uncommitted = await admission.query<{
              operation_key: string;
            }>(
              `SELECT operation_key FROM public.generation_executions WHERE operation_key='${key}'`,
            );
            assert.equal(uncommitted.rows.length, 1);
            // Closing an idle transaction without COMMIT injects connection loss.
          } finally {
            await admission.end();
          }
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
          const digest = sha256(key);
          assert.equal(reserve(key, digest), 't');
          let calls = 0;
          let store = await restartWorker(0);
          const claim = await store.claim(key, digest);
          assert.ok(claim);
          assert.equal(claim.revision, 1);
          calls += 1;
          const receipt = receiptFor(key, digest);
          await store.recordReceipt(claim, receipt);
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
          const digest = sha256(key);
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
          const digest = sha256(key);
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
          const digest = sha256(key);
          assert.equal(reserve(key, digest), 't');
          let store = await restartWorker(0);
          let calls = 0;
          const claim = await store.claim(key, digest);
          assert.ok(claim);
          assert.equal(claim.revision, 1);
          calls += 1;
          const receipt = receiptFor(key, digest);
          await store.recordReceipt(claim, receipt);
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
      if (createdDatabase) {
        psql(maintenance, ['-c', 'DROP DATABASE ' + name + ' WITH (FORCE)']);
      }
      if (createdRole) {
        psql(maintenance, ['-c', 'DROP ROLE ' + runtime]);
      }
    }
  },
);
