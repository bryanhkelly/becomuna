import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  createDatabase,
  type Database,
} from '../../src/foundation/database.js';
import { semanticDigest } from '../../src/foundation/semantic-identity.js';
import {
  createCanonicalAiJobRegistry,
  createDurableCanonicalTextProviderRegistry,
} from '../../src/ai-execution.js';
import {
  executeAdmittedAiJob,
  prepareAiJobAdmission,
} from '../../src/modules/ai/job-gateway.js';
import type { VerifiedAiJobAuthority } from '../../src/modules/ai/job-contracts.js';
import type { AiProvider } from '../../src/modules/ai/provider.js';
import { createGenerationDispatchRepository } from '../../src/modules/ai/generation-dispatch-repository.js';
import { createDurableGenerationDispatchRepository } from '../../src/modules/ai/durable-generation-dispatch-repository.js';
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
const organizationId = '75000000-0000-4000-8000-000000000001';
const actorId = '75000000-0000-4000-8000-000000000003';
const sessionId = '75000000-0000-4000-8000-000000000033';
const assetId = '75000000-0000-4000-8000-000000000040';
const rightsGrantId = '75000000-0000-4000-8000-000000000050';
const connectionId = '75000000-0000-4000-8000-000000000060';
const budgetId = '75000000-0000-4000-8000-000000000070';
const providerModelId = '75000000-0000-4000-8000-000000000080';
const tokenDigest = 'typed-runtime-fixture';

void test(
  '0074 typed gateway races, restart fences and provider evidence survive real workers',
  {
    skip: !disposable || !local ? 'local disposable database required' : false,
  },
  async () => {
    if (!admin) throw new Error('Explicit local admin URL required');
    const suffix = randomBytes(8).toString('hex');
    const name = 'becomuna_test_typed_runtime_' + suffix;
    const appRuntime = 'typed_app_' + suffix;
    const workerRuntime = 'typed_worker_' + suffix;
    const appPassword = randomBytes(24).toString('hex');
    const workerPassword = randomBytes(24).toString('hex');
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
    const lesson = buildSyntheticLesson();
    let createdDatabase = false;
    let createdAppRole = false;
    let createdWorkerRole = false;
    let application: Database | undefined;
    let workerA: Database | undefined;
    let workerB: Database | undefined;
    try {
      psql(maintenance, ['-c', 'CREATE DATABASE ' + name]);
      createdDatabase = true;
      psql(target, [
        '-q',
        '-f',
        fileURLToPath(new URL('packages/database/schema/schema.sql', root)),
      ]);
      query(`
        INSERT INTO public.organizations(id,name,legal_name,status)
        VALUES('${organizationId}','Typed runtime fixture','Typed runtime fixture','active');
        INSERT INTO public.persons(id,given_name,family_name,status)
        VALUES('${actorId}','Typed','Author','active');
        INSERT INTO public.entity_refs(id,organization_id,kind)
        VALUES('75000000-0000-4000-8000-000000000006','${organizationId}','organization');
        INSERT INTO public.permissions(id,code)
        VALUES('75000000-0000-4000-8000-000000000010','execute_generation_provider')
        ON CONFLICT(code) DO NOTHING;
        INSERT INTO public.roles(id,code,name)
        VALUES('75000000-0000-4000-8000-000000000008','fixture_typed_runtime','Typed runtime fixture');
        INSERT INTO public.role_permissions(id,role_id,permission_id)
        SELECT gen_random_uuid(),'75000000-0000-4000-8000-000000000008',id
        FROM public.permissions WHERE code='execute_generation_provider';
        INSERT INTO public.role_assignments(id,person_id,role_id,scope_id,valid_from)
        VALUES(gen_random_uuid(),'${actorId}','75000000-0000-4000-8000-000000000008',
          '75000000-0000-4000-8000-000000000006',now()-interval '1 day');
        INSERT INTO public.accounts(id,status)
        VALUES('75000000-0000-4000-8000-000000000013','active');
        INSERT INTO public.account_person_grants(id,account_id,person_id,grant_kind,valid_from)
        VALUES('75000000-0000-4000-8000-000000000023','75000000-0000-4000-8000-000000000013',
          '${actorId}','self',now()-interval '1 hour');
        INSERT INTO public.auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
        VALUES('${sessionId}','75000000-0000-4000-8000-000000000013','${tokenDigest}',
          now()+interval '1 hour','${actorId}','75000000-0000-4000-8000-000000000023',
          now()-interval '1 minute',now(),'password');
        INSERT INTO public.auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
        VALUES(gen_random_uuid(),'${sessionId}','75000000-0000-4000-8000-000000000013','${actorId}',
          '75000000-0000-4000-8000-000000000023','self','self',now()-interval '1 minute');
        INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state)
        VALUES('${assetId}','${organizationId}','fixture/typed/source.txt','text/plain',
          '${lesson.extraction.sourceDigest}','restricted');
        INSERT INTO public.asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from)
        VALUES('${rightsGrantId}','${assetId}','${organizationId}','instruction',now()-interval '1 day');
        INSERT INTO public.provider_connections(id,owner_id,provider,account_key,credential_reference,state,scopes,authorized_by,authorized_at,
          generation_policy_revision,generation_concurrency_limit,generation_interactive_reserved,generation_backlog_limit)
        VALUES('${connectionId}','${organizationId}','gloo','typed-account','secret-ref-only','active',
          '["generation:text"]','${actorId}',now()-interval '1 hour','policy-v1',2,0,100);
        INSERT INTO public.generation_budgets(id,organization_id,limit_micros)
        VALUES('${budgetId}','${organizationId}',1000);
        SELECT becomuna_auth.configure_generation_provider_model(
          '${providerModelId}','${connectionId}','gloo-test',ARRAY['gloo-test'],
          'gloo-responses/v1','cfg-v1',ARRAY['knowledge/v1','instruction-spec/v1'],ARRAY['synchronous'],
          'https://platform.ai.gloo.com',ARRAY['us'],true,true,'healthy',now(),12000,128000,2,0,'price-v1');
      `);
      psql(maintenance, [
        '-c',
        `CREATE ROLE ${appRuntime} LOGIN PASSWORD '${appPassword}' NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE`,
      ]);
      createdAppRole = true;
      psql(maintenance, [
        '-c',
        `CREATE ROLE ${workerRuntime} LOGIN PASSWORD '${workerPassword}' NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE`,
      ]);
      createdWorkerRole = true;
      query(`GRANT becomuna_app TO ${appRuntime};
        GRANT becomuna_generation_worker TO ${workerRuntime};
        GRANT CONNECT ON DATABASE ${name} TO ${appRuntime},${workerRuntime};`);
      const appUrl = new URL(target);
      appUrl.username = appRuntime;
      appUrl.password = appPassword;
      const workerUrl = new URL(target);
      workerUrl.username = workerRuntime;
      workerUrl.password = workerPassword;
      application = createDatabase({
        connectionString: appUrl.toString(),
        databaseName: name,
        runtimeRole: appRuntime,
        appRole: 'becomuna_app',
        poolMax: 2,
      });
      const openWorker = () =>
        createDatabase({
          connectionString: workerUrl.toString(),
          databaseName: name,
          runtimeRole: workerRuntime,
          appRole: 'becomuna_generation_worker',
          poolMax: 1,
        });
      workerA = openWorker();
      workerB = openWorker();
      const principal = {
        actorId,
        sessionId,
        tokenDigest,
        organizationId,
      };
      let calls = 0;
      let fail = false;
      const provider: AiProvider = {
        name: 'gloo',
        complete() {
          calls += 1;
          if (fail)
            return Promise.reject(new Error('synthetic unknown transport'));
          return Promise.resolve({
            provider: 'gloo',
            model: 'gloo-test',
            reference: 'typed-provider-reference',
            text: JSON.stringify(lesson.knowledge.candidate),
            usage: {
              inputTokens: 10,
              outputTokens: 5,
              totalTokens: 15,
              status: 'actual',
            },
          });
        },
      };
      const providers = await createDurableCanonicalTextProviderRegistry(
        application,
        principal,
        [provider],
      );
      assert.equal(providers.list().length, 1);
      assert.equal(providers.list()[0]?.providerModelId, providerModelId);
      assert.doesNotMatch(JSON.stringify(providers.list()), /secret-ref-only/);
      const policy = {
        version: 'routing-v1',
        platformProviders: ['gloo'],
        jobProviderOrder: { 'knowledge.enrichment/v1': ['gloo'] },
        approvedRegions: ['us'],
      } as const;
      const durableA = createDurableGenerationDispatchRepository({
        application,
        worker: workerA,
        workerId: 'typed-worker-a',
        leaseSeconds: 60,
      });
      const durableB = createDurableGenerationDispatchRepository({
        application,
        worker: workerB,
        workerId: 'typed-worker-b',
        leaseSeconds: 60,
      });
      const environment = (
        durableStore: typeof durableA,
        worker: Database,
      ) => ({
        jobs: createCanonicalAiJobRegistry(),
        providers,
        policy,
        dispatchStore: createGenerationDispatchRepository(worker),
        durableStore,
        now: () => Date.now(),
      });
      const authority: VerifiedAiJobAuthority = {
        actorId,
        organizationId,
        purpose: 'external_generation',
        permissions: ['execute_generation_provider'],
        allowedDestinations: ['https://platform.ai.gloo.com'],
        approvedRegions: ['us'],
        grantRevision: '1',
        expiresAt: Date.now() + 3_600_000,
        now: Date.now(),
        durable: {
          sessionId,
          tokenDigest,
          budgetId,
          sourceAssetId: assetId,
          sourceDigest: lesson.extraction.sourceDigest,
          rightsGrantId,
          reservedMicros: 10,
          organizationConcurrencyLimit: 2,
          organizationBacklogLimit: 20,
        },
        domain: {
          grant: {
            grantId: rightsGrantId,
            revision: '1',
            organizationId,
            sourceDigest: lesson.extraction.sourceDigest,
            status: 'active',
            expiresAt: Date.now() + 3_600_000,
            maximumProfile: 'preserve',
            purposes: ['local_production', 'external_generation'],
            destinations: ['https://platform.ai.gloo.com'],
          },
          organizationId,
          now: Date.now(),
        },
      };
      const submission = (idempotencyKey: string) => ({
        type: 'knowledge.enrichment',
        version: 'v1',
        input: {
          extraction: lesson.extraction,
          chunk: {
            sourceDigest: lesson.extraction.sourceDigest,
            extractionDigest: lesson.extraction.digest,
            ...lesson.extraction.sections[0]!,
          },
          profile: 'preserve' as const,
        },
        idempotencyKey,
      });
      const environmentA = environment(durableA, workerA);
      const environmentB = environment(durableB, workerB);
      const admission = await prepareAiJobAdmission(
        environmentA,
        submission('typed-race'),
        authority,
      );
      const unrelated = await prepareAiJobAdmission(
        environmentA,
        submission('typed-unrelated'),
        authority,
      );
      assert.ok(admission.durable);
      assert.ok(unrelated.durable);
      const raced = await Promise.allSettled([
        executeAdmittedAiJob(environmentA, admission),
        executeAdmittedAiJob(environmentB, admission),
      ]);
      const fulfilled = raced.filter((result) => result.status === 'fulfilled');
      assert.equal(fulfilled.length, 1);
      assert.equal(calls, 1);
      const winner = fulfilled[0]?.value;
      assert.ok(winner?.durable);
      assert.equal(
        (winner.output as typeof lesson.knowledge).digest,
        lesson.knowledge.digest,
      );
      assert.equal(winner.provenance.usage?.totalTokens, 15);
      assert.equal(winner.approved, false);
      assert.equal(winner.readyForRelease, false);
      assert.equal(
        query(`SELECT r.work_state || ':' || r.revision || ':' || a.state || ':' || a.actual_model || ':' || a.price_revision || ':' || a.usage_status
          FROM public.generation_runs r JOIN public.generation_execution_attempts a ON a.run_id=r.id
          WHERE r.id='${admission.durable.runId}'`),
        'accepted:5:accepted:gloo-test:price-v1:actual',
      );
      assert.equal(
        query(`SELECT r.work_state || ':' || (SELECT count(*) FROM public.generation_execution_attempts a WHERE a.run_id=r.id)
          FROM public.generation_runs r WHERE r.id='${unrelated.durable.runId}'`),
        'queued:0',
      );
      assert.equal(
        query(
          `SELECT count(*) FROM public.domain_events WHERE aggregate_type='generation_run' AND aggregate_id='${admission.durable.runId}'`,
        ),
        '5',
      );

      fail = true;
      const uncertain = await prepareAiJobAdmission(
        environmentA,
        submission('typed-uncertain'),
        authority,
      );
      await assert.rejects(
        executeAdmittedAiJob(environmentA, uncertain),
        /requires reconciliation/,
      );
      assert.equal(calls, 2);
      assert.equal(
        query(`SELECT r.work_state || ':' || e.state FROM public.generation_runs r
          JOIN public.generation_executions e ON e.run_id=r.id WHERE r.id='${uncertain.durable?.runId}'`),
        'reconciling:uncertain',
      );
      await workerA.close();
      workerA = openWorker();
      const restarted = createDurableGenerationDispatchRepository({
        application,
        worker: workerA,
        workerId: 'typed-worker-a',
        leaseSeconds: 60,
      });
      await assert.rejects(
        executeAdmittedAiJob(environment(restarted, workerA), uncertain),
        /denied/,
      );
      assert.equal(calls, 2);

      fail = false;
      const receipted = await prepareAiJobAdmission(
        environment(restarted, workerA),
        submission('typed-receipt-restart'),
        authority,
      );
      const claimed = await restarted.claim(
        receipted.operationKey,
        receipted.prepared.requestDigest,
      );
      assert.ok(claimed);
      const artifactDigest = semanticDigest(
        'ai-job-output/v1',
        [receipted.prepared.requestDigest],
        { text: JSON.stringify(lesson.knowledge.candidate) },
      );
      const receipt = {
        operationKey: receipted.operationKey,
        requestDigest: receipted.prepared.requestDigest,
        configurationRevision: 'cfg-v1',
        artifactDigest,
        validationDigest: semanticDigest(
          'ai-job-validation/v1',
          [receipted.definition.definitionDigest, artifactDigest],
          {
            jobType: receipted.definition.type,
            jobVersion: receipted.definition.version,
            requestDigest: receipted.prepared.requestDigest,
            outputProfile: receipted.definition.requirements.outputProfile,
          },
        ),
        providerReference: 'restart-reference',
        actualModel: 'gloo-test',
        priceRevision: 'price-v1',
        usage: { status: 'unknown' as const },
      };
      const receiptedClaim = await restarted.recordReceipt(claimed, receipt);
      await workerA.close();
      workerA = openWorker();
      const afterReceiptRestart = createDurableGenerationDispatchRepository({
        application,
        worker: workerA,
        workerId: 'typed-worker-a',
        leaseSeconds: 60,
      });
      assert.equal(
        await afterReceiptRestart.claim(
          receipted.operationKey,
          receipted.prepared.requestDigest,
        ),
        null,
      );
      assert.equal(
        query(`SELECT r.work_state || ':' || a.provider_reference FROM public.generation_runs r
          JOIN public.generation_execution_attempts a ON a.run_id=r.id WHERE r.id='${receipted.durable?.runId}'`),
        'validating:restart-reference',
      );
      await afterReceiptRestart.accept(receiptedClaim, receipt);
      assert.equal(
        query(
          `SELECT work_state || ':' || output_digest FROM public.generation_runs WHERE id='${receipted.durable?.runId}'`,
        ),
        'accepted:' + artifactDigest,
      );
      assert.equal(
        query(
          `SELECT reserved_micros || ':' || committed_micros FROM public.generation_budgets WHERE id='${budgetId}'`,
        ),
        '40:0',
      );
    } finally {
      for (const connection of [application, workerA, workerB]) {
        await connection?.close();
      }
      if (createdDatabase) {
        psql(maintenance, ['-c', 'DROP DATABASE ' + name + ' WITH (FORCE)']);
      }
      if (createdAppRole) psql(maintenance, ['-c', 'DROP ROLE ' + appRuntime]);
      if (createdWorkerRole) {
        psql(maintenance, ['-c', 'DROP ROLE ' + workerRuntime]);
      }
    }
  },
);
