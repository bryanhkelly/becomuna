import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canonicalJson,
  semanticDigest,
  sha256,
} from '../src/foundation/semantic-identity.js';
import {
  launchIntelligenceJob,
  launchIntelligenceSubmission,
} from '../src/launch-ai-job.js';
import { validateAcceptedLaunchOutput } from '../src/launch-ai-persistence.js';
import type { LaunchIntelligenceContext } from '../src/modules/launch/intelligence-task.js';

const id = (suffix: string) =>
  '10000000-0000-4000-8000-' + suffix.padStart(12, '0');
const organizationId = id('1');
const runId = id('2');
const assetId = id('3');
const context: LaunchIntelligenceContext = {
  launchId: id('4'),
  workstream: 'website_brand',
  baseBriefRevision: 2,
  fields: {},
  decidedPaths: [],
  intent: 'Identify the institution.',
  passages: [{ inputId: id('5'), start: 0, text: 'Harbor Institute' }],
};
const submission = launchIntelligenceSubmission(context);
const raw = {
  schema: 'launch-intelligence-proposal/v1',
  taskDigest: submission.taskDigest,
  changes: {
    set: {
      'institution.name': {
        state: 'known',
        basis: 'source',
        value: 'Harbor Institute',
        evidence: [{ inputId: id('5'), start: 0, end: 16 }],
      },
    },
    clear: [],
  },
  findings: [],
};
function fixture(text = JSON.stringify(raw)) {
  const artifact = canonicalJson({
    schema: 'ai-job-output/v1',
    parents: [submission.taskDigest],
    content: { text },
  });
  const outputDigest = sha256(artifact);
  const run = {
    id: runId,
    organizationId,
    jobType: 'launch.proposal',
    jobVersion: 'v1',
    inputDigest: semanticDigest(
      'ai-job-input/v1',
      [launchIntelligenceJob.definitionDigest],
      submission,
    ),
    contractDigest: launchIntelligenceJob.definitionDigest,
    workState: 'accepted',
    outputDigest,
    artifactAssetId: assetId,
    attempts: [
      {
        id: id('6'),
        state: 'accepted',
        provider: 'gloo',
        actualModel: 'fixture',
        artifactDigest: outputDigest,
      },
    ],
  };
  return { organizationId, runId, assetId, context, run, artifact };
}
void test('accepted artifact is bound to exact input, provider and proposal', () => {
  const verified = validateAcceptedLaunchOutput(fixture());
  assert.equal(verified.output.kind, 'proposal');
  assert.deepEqual(verified.generator, {
    provider: 'gloo',
    model: 'fixture',
    task: 'launch.proposal/v1',
    inputDigest: submission.taskDigest,
  });
  assert.deepEqual(
    verified.output.kind === 'proposal' && verified.output.changes,
    raw.changes,
  );
});

void test('wrong tenant, run, asset, revision, bytes and attempt cannot be promoted', () => {
  const input = fixture();
  for (const candidate of [
    { ...input, organizationId: id('9') },
    { ...input, assetId: id('9') },
    { ...input, runId: id('9') },
    { ...input, artifact: input.artifact + ' ' },
    { ...input, context: { ...context, baseBriefRevision: 3 } },
    { ...input, run: { ...input.run, workState: 'validating' } },
    { ...input, run: { ...input.run, attempts: [] } },
    { ...input, run: { ...input.run, artifactAssetId: null } },
  ]) {
    assert.throws(() => validateAcceptedLaunchOutput(candidate));
  }
});

void test('accepted but malformed provider output cannot become a proposal', () => {
  assert.throws(() =>
    validateAcceptedLaunchOutput(
      fixture(
        JSON.stringify({
          ...raw,
          changes: {
            set: {
              'institution.name': {
                state: 'known',
                value: 'Invented',
                basis: 'user_confirmed',
              },
            },
            clear: [],
          },
        }),
      ),
    ),
  );
});

void test('findings-only response never becomes a fake change', () => {
  const verified = validateAcceptedLaunchOutput(
    fixture(
      JSON.stringify({
        ...raw,
        changes: { set: {}, clear: [] },
        findings: [
          {
            kind: 'question',
            path: 'audience.primary',
            message: 'Who is the audience?',
          },
        ],
      }),
    ),
  );
  assert.equal(verified.output.kind, 'findings_only');
});
