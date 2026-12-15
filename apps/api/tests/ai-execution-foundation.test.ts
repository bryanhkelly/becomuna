import assert from 'node:assert/strict';
import test from 'node:test';
import {
  executeInstructionDesign,
  executeKnowledgeEnrichment,
  createCanonicalAiJobRegistry,
  createCanonicalTextProviderRegistry,
} from '../src/ai-execution.js';
import type { AiJobExecutionEnvironment } from '../src/modules/ai/job-gateway.js';
import {
  executeAdmittedAiJob,
  executeAiJob,
  prepareAiJobAdmission,
  rerouteAiJob,
} from '../src/modules/ai/job-gateway.js';
import {
  AiJobError,
  type VerifiedAiJobAuthority,
} from '../src/modules/ai/job-contracts.js';
import type { GenerationDispatchStore } from '../src/modules/ai/generation-dispatch.js';
import type { GenerationExecution } from '../src/modules/ai/generation-execution.js';
import type { AiProvider } from '../src/modules/ai/provider.js';
import { buildSyntheticLesson } from './knowledge-to-product-fixture.js';

class FixtureDispatchStore implements GenerationDispatchStore {
  readonly executions = new Map<string, GenerationExecution>();
  readonly receipts = new Map<string, string>();
  uncertain = 0;
  claim(operationKey: string, requestDigest: string) {
    if (this.executions.has(operationKey)) return Promise.resolve(null);
    const claim: GenerationExecution = {
      operationKey,
      requestDigest,
      configurationRevision: 'route-v1',
      currency: 'USD',
      reservedMicros: 25,
      state: 'submitted',
      revision: 1,
      actualMicros: null,
    };
    this.executions.set(operationKey, claim);
    return Promise.resolve(claim);
  }
  markUncertain(claim: Readonly<GenerationExecution>) {
    this.uncertain += 1;
    this.executions.set(claim.operationKey, {
      ...claim,
      state: 'uncertain',
      revision: claim.revision + 1,
    });
    return Promise.resolve();
  }
  recordReceipt(
    claim: Readonly<GenerationExecution>,
    receipt: { artifactDigest: string },
  ) {
    if (this.receipts.has(claim.operationKey))
      return Promise.reject(new Error('duplicate receipt'));
    this.receipts.set(claim.operationKey, receipt.artifactDigest);
    return Promise.resolve();
  }
}

function authority(
  lesson: ReturnType<typeof buildSyntheticLesson>,
  overrides: Partial<VerifiedAiJobAuthority> = {},
): VerifiedAiJobAuthority {
  return {
    actorId: 'synthetic-actor',
    organizationId: 'synthetic-org',
    purpose: 'external_generation',
    permissions: ['execute_generation_provider'],
    allowedDestinations: [
      'https://platform.ai.gloo.com',
      'https://api.openai.com',
    ],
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
        destinations: [
          'https://platform.ai.gloo.com',
          'https://api.openai.com',
        ],
      },
      organizationId: 'synthetic-org',
      now: 1000,
    },
    ...overrides,
  };
}

function fixture(
  output: unknown,
  name: 'gloo' | 'openai',
  calls: Map<string, number>,
): AiProvider {
  return {
    name,
    complete() {
      calls.set(name, (calls.get(name) ?? 0) + 1);
      return Promise.resolve({
        provider: name,
        model: name + '-model',
        reference: name + '-reference',
        text: JSON.stringify(output),
      });
    },
  };
}

function createEnvironment(
  outputs: { gloo: unknown; openai: unknown },
  order: readonly string[] = ['gloo', 'openai'],
) {
  const calls = new Map<string, number>();
  const providers = createCanonicalTextProviderRegistry([
    {
      provider: fixture(outputs.gloo, 'gloo', calls),
      connectionId: 'gloo-connection',
      accountId: 'gloo-account',
      model: 'gloo-model',
      configurationRevision: 'route-v1',
      organizationIds: ['synthetic-org'],
      regions: ['US'],
      destination: 'https://platform.ai.gloo.com',
      active: true,
      healthy: true,
      credentialsConfigured: true,
      preference: 0,
    },
    {
      provider: fixture(outputs.openai, 'openai', calls),
      connectionId: 'openai-connection',
      accountId: 'openai-account',
      model: 'openai-model',
      configurationRevision: 'route-v1',
      organizationIds: ['synthetic-org'],
      regions: ['US'],
      destination: 'https://api.openai.com',
      active: true,
      healthy: true,
      credentialsConfigured: true,
      preference: 1,
    },
  ]);
  const store = new FixtureDispatchStore();
  const environment: AiJobExecutionEnvironment = {
    jobs: createCanonicalAiJobRegistry(),
    providers,
    policy: {
      version: 'routing-v1',
      platformProviders: ['gloo', 'openai'],
      jobProviderOrder: {
        'knowledge.enrichment/v1': order,
        'instruction.design/v1': order,
      },
      approvedRegions: ['US'],
    },
    dispatchStore: store,
    now: () => 1000,
  };
  return { environment, calls, store };
}

function knowledgeSubmission(lesson: ReturnType<typeof buildSyntheticLesson>) {
  return {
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
    idempotencyKey: 'knowledge-fixture',
  };
}

void test('AEF-01 registered input is admitted; overrides, unknown jobs and invalid input fail before egress', async () => {
  const lesson = buildSyntheticLesson();
  const { environment, calls } = createEnvironment({
    gloo: lesson.knowledge.candidate,
    openai: lesson.knowledge.candidate,
  });
  const auth = authority(lesson);
  const submission = knowledgeSubmission(lesson);
  await assert.rejects(
    executeAiJob(environment, { ...submission, provider: 'openai' }, auth),
    { code: 'untrusted_provider_override' },
  );
  await assert.rejects(
    executeAiJob(environment, { ...submission, type: 'unknown.job' }, auth),
    { code: 'unknown_job' },
  );
  await assert.rejects(
    executeAiJob(
      environment,
      { ...submission, input: { ...submission.input, profile: 'invent' } },
      auth,
    ),
    { code: 'invalid_job_input' },
  );
  assert.equal(calls.size, 0);
  const result = await executeKnowledgeEnrichment(
    environment,
    {
      ...submission.input,
      idempotencyKey: submission.idempotencyKey,
    },
    auth,
  );
  assert.equal(result.status, 'accepted');
  assert.equal(result.output.digest, lesson.knowledge.digest);
  assert.equal(result.approved, false);
  assert.equal(result.readyForRelease, false);
  assert.equal(result.provenance.reservedMicros, 25);
  assert.doesNotMatch(
    JSON.stringify(result.telemetry),
    /Practice|synthetic-org|synthetic-generation/,
  );
  assert.equal(calls.get('gloo'), 1);
});

void test('AEF-02 job requirements select different providers without consumer changes', async () => {
  const lesson = buildSyntheticLesson();
  const first = createEnvironment(
    { gloo: lesson.knowledge.candidate, openai: lesson.knowledge.candidate },
    ['gloo', 'openai'],
  );
  const second = createEnvironment(
    { gloo: lesson.instruction.spec, openai: lesson.instruction.spec },
    ['openai', 'gloo'],
  );
  const knowledge = await executeKnowledgeEnrichment(
    first.environment,
    {
      ...knowledgeSubmission(lesson).input,
      idempotencyKey: 'route-knowledge',
    },
    authority(lesson),
  );
  const instruction = await executeInstructionDesign(
    second.environment,
    {
      knowledge: lesson.knowledge,
      audience: lesson.instruction.spec.audience,
      idempotencyKey: 'route-instruction',
    },
    authority(lesson),
  );
  assert.equal(knowledge.route.selected.providerId, 'gloo');
  assert.equal(instruction.route.selected.providerId, 'openai');
  assert.equal(instruction.output.digest, lesson.instruction.digest);
});

void test('AEF-03 identical job and consumer accept equivalent output through both providers', async () => {
  const lesson = buildSyntheticLesson();
  const input = {
    ...knowledgeSubmission(lesson).input,
    idempotencyKey: 'portable-job',
  };
  const gloo = createEnvironment(
    { gloo: lesson.knowledge.candidate, openai: lesson.knowledge.candidate },
    ['gloo', 'openai'],
  );
  const openai = createEnvironment(
    { gloo: lesson.knowledge.candidate, openai: lesson.knowledge.candidate },
    ['openai', 'gloo'],
  );
  const left = await executeKnowledgeEnrichment(
    gloo.environment,
    input,
    authority(lesson),
  );
  const right = await executeKnowledgeEnrichment(
    openai.environment,
    input,
    authority(lesson),
  );
  assert.equal(left.output.digest, right.output.digest);
  assert.equal(left.requestDigest, right.requestDigest);
  assert.equal(left.provenance.provider, 'gloo');
  assert.equal(right.provenance.provider, 'openai');
});

void test('AEF-04 expired, unauthorized, destination, region and tenant denials cause no network call', async () => {
  const lesson = buildSyntheticLesson();
  for (const overrides of [
    { expiresAt: 1000 },
    { permissions: [] },
    { allowedDestinations: [] },
    { approvedRegions: [] },
    { organizationId: 'other-org' },
  ]) {
    const { environment, calls } = createEnvironment({
      gloo: lesson.knowledge.candidate,
      openai: lesson.knowledge.candidate,
    });
    await assert.rejects(
      executeKnowledgeEnrichment(
        environment,
        {
          ...knowledgeSubmission(lesson).input,
          idempotencyKey: 'denied-' + JSON.stringify(overrides),
        },
        authority(lesson, overrides),
      ),
      AiJobError,
    );
    assert.equal(calls.size, 0);
  }
});

void test('AEF-06 explicit failed-operation reroute is linked; uncertainty blocks reroute', async () => {
  const lesson = buildSyntheticLesson();
  const { environment, calls } = createEnvironment(
    { gloo: lesson.knowledge.candidate, openai: lesson.knowledge.candidate },
    ['openai', 'gloo'],
  );
  const result = await rerouteAiJob(
    environment,
    {
      operationKey: 'ai-prior',
      disposition: 'failed',
      failedProviderId: 'gloo',
    },
    { explicitlyAuthorized: true, reason: 'definitive provider refusal' },
    knowledgeSubmission(lesson),
    authority(lesson),
  );
  assert.equal(result.provenance.provider, 'openai');
  assert.match(result.operationKey, /^ai-prior-reroute-/);
  assert.equal(calls.get('openai'), 1);
  await assert.rejects(
    rerouteAiJob(
      environment,
      {
        operationKey: 'ai-uncertain',
        disposition: 'uncertain',
        failedProviderId: 'gloo',
      },
      { explicitlyAuthorized: true, reason: 'unsafe repeat' },
      knowledgeSubmission(lesson),
      authority(lesson),
    ),
    { code: 'uncertain_prior_execution' },
  );
  assert.equal(calls.get('openai'), 1);
});

void test('AEF-07 duplicate concurrent submissions produce one provider call and one canonical receipt', async () => {
  const lesson = buildSyntheticLesson();
  const { environment, calls, store } = createEnvironment({
    gloo: lesson.knowledge.candidate,
    openai: lesson.knowledge.candidate,
  });
  const input = {
    ...knowledgeSubmission(lesson).input,
    idempotencyKey: 'duplicate-fixture',
  };
  const results = await Promise.allSettled([
    executeKnowledgeEnrichment(environment, input, authority(lesson)),
    executeKnowledgeEnrichment(environment, input, authority(lesson)),
  ]);
  assert.equal(
    results.filter((result) => result.status === 'fulfilled').length,
    1,
  );
  assert.equal(calls.get('gloo'), 1);
  assert.equal(store.receipts.size, 1);
});

void test('AEF-02/AEF-04 incompatible capability and missing credentials have stable routing denials', async () => {
  const lesson = buildSyntheticLesson();
  for (const reason of ['capability', 'credentials'] as const) {
    const fixtureEnvironment = createEnvironment({
      gloo: lesson.knowledge.candidate,
      openai: lesson.knowledge.candidate,
    });
    const registrations = fixtureEnvironment.environment.providers
      .list()
      .map((provider) => ({
        ...provider,
        ...(reason === 'credentials' ? { credentialsConfigured: false } : {}),
        capabilities: provider.capabilities.map((capability) => ({
          ...capability,
          outputProfiles:
            reason === 'capability'
              ? ['unrelated/v1']
              : capability.outputProfiles,
        })),
      }));
    const deniedEnvironment = {
      ...fixtureEnvironment.environment,
      providers: { list: () => registrations },
    };
    await assert.rejects(
      executeKnowledgeEnrichment(
        deniedEnvironment,
        {
          ...knowledgeSubmission(lesson).input,
          idempotencyKey: 'routing-denial-' + reason,
        },
        authority(lesson),
      ),
      (error: unknown) => {
        assert.ok(error instanceof AiJobError);
        assert.equal(error.code, 'no_eligible_provider');
        const exclusions = error.details?.['exclusions'];
        assert.ok(Array.isArray(exclusions));
        assert.equal(exclusions.length, 2);
        return true;
      },
    );
    assert.equal(fixtureEnvironment.calls.size, 0);
  }
});

void test('AEF-05 provider failure does not fall back to the other eligible provider', async () => {
  const lesson = buildSyntheticLesson();
  const fixtureEnvironment = createEnvironment({
    gloo: lesson.knowledge.candidate,
    openai: lesson.knowledge.candidate,
  });
  let glooCalls = 0;
  const registrations = fixtureEnvironment.environment.providers
    .list()
    .map((provider) =>
      provider.providerId === 'gloo'
        ? {
            ...provider,
            adapter: {
              providerId: 'gloo',
              execute() {
                glooCalls += 1;
                return Promise.reject(new Error('synthetic upstream failure'));
              },
            },
          }
        : provider,
    );
  await assert.rejects(
    executeKnowledgeEnrichment(
      {
        ...fixtureEnvironment.environment,
        providers: { list: () => registrations },
      },
      {
        ...knowledgeSubmission(lesson).input,
        idempotencyKey: 'no-hidden-fallback',
      },
      authority(lesson),
    ),
    /requires reconciliation/,
  );
  assert.equal(glooCalls, 1);
  assert.equal(fixtureEnvironment.calls.get('openai') ?? 0, 0);
  assert.equal(fixtureEnvironment.store.uncertain, 1);
});

void test('durable jobs cannot fall back to non-durable dispatch', async () => {
  const lesson = buildSyntheticLesson();
  const { environment, calls, store } = createEnvironment({
    gloo: lesson.knowledge.candidate,
    openai: lesson.knowledge.candidate,
  });
  const submission = knowledgeSubmission(lesson);
  const durable = {
    sessionId: 'session',
    tokenDigest: 'a'.repeat(64),
    budgetId: 'budget',
    sourceAssetId: 'asset',
    sourceDigest: lesson.extraction.sourceDigest,
    rightsGrantId: 'grant',
    reservedMicros: 25,
    organizationConcurrencyLimit: 1,
    organizationBacklogLimit: 1,
  };
  await assert.rejects(
    prepareAiJobAdmission(
      environment,
      submission,
      authority(lesson, { durable }),
    ),
    { code: 'invalid_submission' },
  );
  const admission = await prepareAiJobAdmission(
    environment,
    submission,
    authority(lesson),
  );
  await assert.rejects(
    executeAdmittedAiJob(environment, {
      ...admission,
      durable: { runId: 'run', executionId: 'execution' },
    }),
    { code: 'invalid_submission' },
  );
  assert.equal(calls.size, 0);
  assert.equal(store.executions.size, 0);
});
