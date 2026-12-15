import assert from 'node:assert/strict';
import test from 'node:test';
import { createCanonicalAiJobRegistry } from '../src/ai-execution.js';
import { sha256 } from '../src/foundation/semantic-identity.js';
import type { VerifiedAiJobAuthority } from '../src/modules/ai/job-contracts.js';
import { launchIntelligenceSubmission } from '../src/launch-ai-job.js';
import type { LaunchIntelligenceContext } from '../src/modules/launch/intelligence-task.js';

const org = '10000000-0000-4000-8000-000000000001';
const actor = '10000000-0000-4000-8000-000000000002';
const launch = '10000000-0000-4000-8000-000000000003';
const source = '10000000-0000-4000-8000-000000000004';
const asset = '10000000-0000-4000-8000-000000000005';
const grant = '10000000-0000-4000-8000-000000000006';
const destination = 'https://api.openai.com';
const text = '🎓 Harbor Institute offers bookkeeping.';
const sourceDigest = sha256(text);

function fixture(workstream: LaunchIntelligenceContext['workstream']) {
  const context: LaunchIntelligenceContext = {
    launchId: launch,
    workstream,
    baseBriefRevision: 1,
    fields: {},
    decidedPaths: [],
    intent: 'Identify an evidenced name or program.',
    passages: [{ inputId: source, start: 0, text }],
  };
  const domain = {
    organizationId: org,
    actorId: actor,
    operationId: '10000000-0000-4000-8000-000000000007',
    siteId: '10000000-0000-4000-8000-000000000008',
    grantRevision: '1',
    destinations: [destination],
    source: {
      inputId: source,
      assetId: asset,
      text,
      digest: sourceDigest,
      grant: {
        grantId: grant,
        revision: '1',
        sourceDigest,
        organizationId: org,
        status: 'active',
        expiresAt: 2000,
        maximumProfile: 'enrich',
        purposes: ['external_generation'],
        destinations: [destination],
      },
    },
    context,
  };
  const authority: VerifiedAiJobAuthority = {
    actorId: actor,
    organizationId: org,
    purpose: 'external_generation',
    permissions: ['execute_generation_provider'],
    allowedDestinations: [destination],
    approvedRegions: ['US'],
    grantRevision: '1',
    expiresAt: 2000,
    now: 1000,
    durable: {
      sessionId: 'fixture-session',
      tokenDigest: 'fixture-token',
      budgetId: 'fixture-budget',
      sourceAssetId: asset,
      sourceDigest,
      rightsGrantId: grant,
      reservedMicros: 25,
      organizationConcurrencyLimit: 1,
      organizationBacklogLimit: 2,
    },
    domain,
  };
  return {
    context,
    domain,
    authority,
    input: launchIntelligenceSubmission(context),
  };
}

void test('canonical registry prepares one evidence-bound task for website and programs', async () => {
  const definition = createCanonicalAiJobRegistry().resolve(
    'launch.proposal',
    'v1',
  );
  for (const workstream of ['website_brand', 'programs_curriculum'] as const) {
    const { input, authority } = fixture(workstream);
    const job = await definition.prepare(definition.parseInput(input), {
      authority,
      destination,
    });
    assert.equal(job.requestDigest, input.taskDigest);
    const path =
      workstream === 'website_brand' ? 'institution.name' : 'program.title';
    const value =
      workstream === 'website_brand' ? 'Harbor Institute' : 'bookkeeping';
    const start = workstream === 'website_brand' ? 2 : 26;
    const result = await job.validate(
      JSON.stringify({
        schema: 'launch-intelligence-proposal/v1',
        taskDigest: input.taskDigest,
        changes: {
          set: {
            [path]: {
              state: 'known',
              basis: 'source',
              value,
              evidence: [{ inputId: source, start, end: start + value.length }],
            },
          },
          clear: [],
        },
        findings: [],
      }),
    );
    assert.equal((result as { kind: string }).kind, 'proposal');
  }
});

void test('launch job rejects changed scope, source, rights and snapshot before execution', async () => {
  const definition = createCanonicalAiJobRegistry().resolve(
    'launch.proposal',
    'v1',
  );
  const { input, authority, domain } = fixture('website_brand');
  const parsed = definition.parseInput(input);
  const altered = [
    { ...authority, organizationId: actor },
    {
      ...authority,
      domain: { ...domain, source: { ...domain.source, text: 'changed' } },
    },
    {
      ...authority,
      domain: {
        ...domain,
        source: {
          ...domain.source,
          grant: { ...domain.source.grant, status: 'revoked' },
        },
      },
    },
    {
      ...authority,
      domain: {
        ...domain,
        context: { ...domain.context, baseBriefRevision: 2 },
      },
    },
    {
      ...authority,
      domain: {
        ...domain,
        context: {
          ...domain.context,
          passages: [{ inputId: source, start: 1, text }],
        },
      },
    },
    {
      ...authority,
      domain: {
        ...domain,
        context: { ...domain.context, intent: 'different request' },
      },
    },
  ];
  for (const candidate of altered) {
    await assert.rejects(async () =>
      definition.prepare(parsed, { authority: candidate, destination }),
    );
  }
  await assert.rejects(async () =>
    definition.prepare(parsed, {
      authority,
      destination: 'https://other.example',
    }),
  );
  assert.throws(() => definition.parseInput({ ...input, passages: [] }));
});
