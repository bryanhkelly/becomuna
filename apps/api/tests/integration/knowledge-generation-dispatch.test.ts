import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { createDatabase } from '../../src/foundation/database.js';
import {
  createCanonicalAiJobRegistry,
  createCanonicalTextProviderRegistry,
} from '../../src/ai-execution.js';
import {
  executeAdmittedAiJob,
  prepareAiJobAdmission,
  type AiJobExecutionEnvironment,
} from '../../src/modules/ai/job-gateway.js';
import type { VerifiedAiJobAuthority } from '../../src/modules/ai/job-contracts.js';
import type { AiProvider } from '../../src/modules/ai/provider.js';
import { dispatchGeneration } from '../../src/modules/ai/generation-dispatch.js';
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
const execFileAsync = promisify(execFile);

void test(
  'generation dispatch fences concurrent execution and atomically contends for budget',
  {
    skip: !disposable || !local ? 'local disposable database required' : false,
  },
  async () => {
    if (!admin) throw new Error('Explicit local admin URL required');
    const suffix = randomBytes(8).toString('hex');
    const name = 'becomuna_test_generation_' + suffix;
    const runtime = 'generation_fixture_' + suffix;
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
    const psqlAsync = async (url: URL, args: string[]) => {
      const { stdout } = await execFileAsync(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-d', url.toString(), ...args],
        { encoding: 'utf8' },
      );
      return stdout.trim();
    };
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
    try {
      psql(maintenance, ['-c', 'CREATE DATABASE ' + name]);
      createdDatabase = true;
      // Migration 0066 tables and restricted commands are part of schema.sql.
      file('packages/database/schema/schema.sql');
      query(`
        INSERT INTO public.organizations(id,name,legal_name,status)
        VALUES('00000000-0000-4000-8000-000000000001','Generation fixture','Generation fixture','active');
        INSERT INTO public.persons(id,given_name,family_name,status)
        VALUES('00000000-0000-4000-8000-00000000000c','Fixture','Author','active');
      `);
      file('packages/database/schema/fixtures/knowledge-generation-seed.sql', [
        '-v',
        'generation_source_digest=' + lesson.extraction.sourceDigest,
      ]);
      const reserve = (key: string, digest: string, amount: number) =>
        query(`
          SELECT becomuna_auth.reserve_generation_fixture(
            '${randomUUID()}','${key}',
            '00000000-0000-4000-8000-000000000001',
            'dc000000-0000-4000-8000-000000000001',
            '00000000-0000-4000-8000-00000000000c',
            'dc000000-0000-4000-8000-000000000002',
            '${lesson.extraction.sourceDigest}',
            'dc000000-0000-4000-8000-000000000003',
            'dc000000-0000-4000-8000-000000000004',
            '${digest}','v1',now()+interval '1 hour',${amount}
          )
        `);
      assert.equal(reserve('generation-guide', guide.digest, 80), 't');
      assert.equal(reserve('generation-over-budget', guide.digest, 21), 'f');
      const contentionBudget = randomUUID();
      query(`
        INSERT INTO public.generation_budgets(id,organization_id,limit_micros)
        VALUES('${contentionBudget}','00000000-0000-4000-8000-000000000001',100)
      `);
      const reserveContention = (key: string, digest: string) =>
        psqlAsync(target, [
          '-Atq',
          '-c',
          `SELECT becomuna_auth.reserve_generation_fixture(
            '${randomUUID()}','${key}',
            '00000000-0000-4000-8000-000000000001','${contentionBudget}',
            '00000000-0000-4000-8000-00000000000c',
            'dc000000-0000-4000-8000-000000000002',
            '${lesson.extraction.sourceDigest}',
            'dc000000-0000-4000-8000-000000000003',
            'dc000000-0000-4000-8000-000000000004',
            '${digest}','v1',now()+interval '1 hour',60
          )`,
        ]);
      const contentionResults = await Promise.all([
        reserveContention('generation-contention-a', guide.digest),
        reserveContention('generation-contention-b', lesson.knowledge.digest),
      ]);
      assert.deepEqual(contentionResults.sort(), ['f', 't']);
      assert.equal(
        query(
          "SELECT reserved_micros FROM public.generation_budgets WHERE id='" +
            contentionBudget +
            "'",
        ),
        '60',
      );
      assert.equal(
        query(
          "SELECT count(*) FROM public.generation_executions WHERE budget_id='" +
            contentionBudget +
            "'",
        ),
        '1',
      );
      psql(maintenance, [
        '-c',
        `CREATE ROLE ${runtime} LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE`,
      ]);
      createdRole = true;
      query(`GRANT becomuna_generation_worker TO ${runtime};
        GRANT CONNECT ON DATABASE ${name} TO ${runtime};`);
      const url = new URL(target);
      url.username = runtime;
      url.password = password;
      for (let index = 0; index < 2; index++) {
        connections.push(
          createDatabase({
            connectionString: url.toString(),
            databaseName: name,
            runtimeRole: runtime,
            appRole: 'becomuna_generation_worker',
            poolMax: 1,
          }),
        );
      }
      const stores = connections.map(createGenerationDispatchRepository);
      let calls = 0;
      let artifactDigest = '';
      const results = await Promise.allSettled(
        stores.map((store) =>
          dispatchGeneration(
            store,
            'generation-guide',
            guide.digest,
            (claim) => {
              calls++;
              // Independent connection proves the claim committed before work.
              assert.equal(
                query(
                  "SELECT state FROM public.generation_executions WHERE operation_key='generation-guide'",
                ),
                'submitted',
              );
              assert.equal(claim.configurationRevision, 'v1');
              const artifact = renderPrivateTextCandidate(
                guide.spec,
                claim.requestDigest,
              );
              assert.equal(artifact.readyForRelease, false);
              assert.match(
                artifact.html,
                /practice exercise is not a graded assessment/,
              );
              artifactDigest = artifact.digest;
              return Promise.resolve({
                operationKey: claim.operationKey,
                requestDigest: claim.requestDigest,
                configurationRevision: claim.configurationRevision,
                artifactDigest,
              });
            },
          ),
        ),
      );
      assert.equal(calls, 1);
      assert.equal(
        results.filter((result) => result.status === 'fulfilled').length,
        1,
      );
      assert.equal(
        query(
          "SELECT artifact_digest FROM public.generation_executions WHERE operation_key='generation-guide'",
        ),
        artifactDigest,
      );
      assert.equal(
        query(
          "SELECT reserved_micros FROM public.generation_budgets WHERE id='dc000000-0000-4000-8000-000000000001'",
        ),
        '80',
      );
      const settlementResults = await Promise.all(
        [0, 1].map(() =>
          psqlAsync(target, [
            '-Atq',
            '-c',
            "SELECT becomuna_auth.settle_generation_fixture('generation-guide',2,10)",
          ]),
        ),
      );
      assert.deepEqual(settlementResults.sort(), ['f', 't']);
      assert.equal(
        query(
          "SELECT committed_micros || ':' || reserved_micros FROM public.generation_budgets WHERE id='dc000000-0000-4000-8000-000000000001'",
        ),
        '10:0',
      );
      assert.equal(reserve('generation-uncertain', guide.digest, 30), 't');
      const store = stores[0];
      assert.ok(store);
      await assert.rejects(
        dispatchGeneration(store, 'generation-uncertain', guide.digest, () =>
          Promise.reject(new Error('synthetic provider uncertainty')),
        ),
        /requires reconciliation/,
      );
      assert.equal(
        query(
          "SELECT state FROM public.generation_executions WHERE operation_key='generation-uncertain'",
        ),
        'uncertain',
      );
      assert.equal(
        query(
          "SELECT reserved_micros FROM public.generation_budgets WHERE id='dc000000-0000-4000-8000-000000000001'",
        ),
        '30',
      );
      assert.equal(
        query(
          "SELECT count(*) FROM public.domain_events e JOIN public.generation_executions g ON g.id=e.aggregate_id WHERE e.aggregate_type='generation_execution' AND g.operation_key='generation-guide'",
        ),
        '4',
      );
      const gatewayAuthority: VerifiedAiJobAuthority = {
        actorId: 'synthetic-actor',
        organizationId: 'synthetic-org',
        purpose: 'external_generation',
        permissions: ['execute_generation_provider'],
        allowedDestinations: ['https://platform.ai.gloo.com'],
        approvedRegions: ['US'],
        grantRevision: '1',
        expiresAt: 2000,
        now: 1000,
        domain: {
          grant: {
            grantId: 'synthetic-generation',
            revision: '1',
            organizationId: 'synthetic-org',
            sourceDigest: lesson.extraction.sourceDigest,
            status: 'active',
            expiresAt: 2000,
            maximumProfile: 'preserve',
            purposes: ['local_production', 'external_generation'],
            destinations: ['https://platform.ai.gloo.com'],
          },
          organizationId: 'synthetic-org',
          now: 1000,
        },
      };
      let gatewayCalls = 0;
      const gatewayProvider: AiProvider = {
        name: 'gloo',
        complete() {
          gatewayCalls += 1;
          return Promise.resolve({
            provider: 'gloo',
            model: 'gloo-model',
            reference: 'restricted-fixture',
            text: JSON.stringify(lesson.knowledge.candidate),
          });
        },
      };
      const gatewayEnvironment: AiJobExecutionEnvironment = {
        jobs: createCanonicalAiJobRegistry(),
        providers: createCanonicalTextProviderRegistry([
          {
            provider: gatewayProvider,
            connectionId: 'dc000000-0000-4000-8000-000000000004',
            accountId: 'synthetic-account',
            model: 'gloo-model',
            configurationRevision: 'v1',
            organizationIds: ['synthetic-org'],
            regions: ['US'],
            destination: 'https://platform.ai.gloo.com',
            active: true,
            healthy: true,
            credentialsConfigured: true,
            preference: 0,
          },
        ]),
        policy: {
          version: 'routing-v1',
          platformProviders: ['gloo'],
          jobProviderOrder: { 'knowledge.enrichment/v1': ['gloo'] },
          approvedRegions: ['US'],
        },
        dispatchStore: store,
        now: () => 1000,
      };
      const admission = await prepareAiJobAdmission(
        gatewayEnvironment,
        {
          type: 'knowledge.enrichment',
          version: 'v1',
          input: {
            extraction: lesson.extraction,
            chunk: {
              sourceDigest: lesson.extraction.sourceDigest,
              extractionDigest: lesson.extraction.digest,
              ...lesson.extraction.sections[0]!,
            },
            profile: 'preserve',
          },
          idempotencyKey: 'restricted-gateway-fixture',
        },
        gatewayAuthority,
      );
      assert.equal(
        reserve(admission.operationKey, admission.prepared.requestDigest, 20),
        't',
      );
      const gatewayResult = await executeAdmittedAiJob(
        gatewayEnvironment,
        admission,
      );
      assert.equal(
        (gatewayResult.output as typeof lesson.knowledge).digest,
        lesson.knowledge.digest,
      );
      assert.equal(gatewayResult.readyForRelease, false);
      assert.equal(gatewayCalls, 1);
      assert.equal(
        query(
          "SELECT artifact_digest FROM public.generation_executions WHERE operation_key='" +
            admission.operationKey +
            "'",
        ),
        gatewayResult.artifactDigest,
      );
      await assert.rejects(
        executeAdmittedAiJob(gatewayEnvironment, admission),
        /denied/,
      );
      assert.equal(gatewayCalls, 1);
      const connection = connections[0];
      assert.ok(connection);
      await assert.rejects(
        connection.run({ readOnly: true }, (sql) =>
          sql.query('SELECT * FROM public.generation_executions'),
        ),
        { code: 'not_found' },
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
