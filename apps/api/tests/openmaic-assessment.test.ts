import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractPlainText } from '../src/modules/content-intelligence/extraction.js';
import { assembleLocalKnowledgePackage } from '../src/modules/content-intelligence/knowledge-package.js';
import {
  generateAssessmentWithOpenMaic,
  OPENMAIC_GENERATION_VERSION,
} from '../src/modules/instruction/openmaic-assessment.js';
import { validateProductionRequirements } from '../src/modules/instruction/production-requirements.js';

/* Adapter acceptance with a controlled provider: the real pinned OpenMAIC
 * package builds prompts and checks options, but replies are authored here.
 * This is not evidence of live generation quality. */

const source =
  '# Practice\n\nIn this example practice is not a graded assessment.\n\n' +
  '# Routine\n\nA daily routine uses a regular time and a quiet place.\n';
const extraction = extractPlainText(Buffer.from(source));
const knowledge = assembleLocalKnowledgePackage(
  {
    organizationId: 'fixture-org',
    packageId: 'fixture-package',
    revision: 1,
    now: 1000,
    profile: 'preserve',
  },
  {
    assetId: 'fixture-source',
    extraction,
    grant: {
      grantId: 'grant-1',
      revision: '1',
      organizationId: 'fixture-org',
      sourceDigest: extraction.sourceDigest,
      status: 'active',
      expiresAt: 2000,
      maximumProfile: 'preserve',
      purposes: ['local_production'],
      destinations: [],
    },
  },
  [],
  [],
);
const [first, second] = knowledge.candidate.blocks;
const teach = (objective: string, block: string, id: string) => ({
  id,
  objectiveIds: [objective],
  knowledgeBlockIds: [block],
  text: 'Teach ' + objective,
});
const draft = {
  schema: 'instruction-spec/v1',
  knowledgeDigest: knowledge.digest,
  audience: 'Adult learners',
  objectives: [
    { id: 'obj-practice', statement: 'Distinguish practice from grading.' },
    { id: 'obj-routine', statement: 'Describe a daily routine.' },
  ],
  instruction: [
    teach('obj-practice', first!.id, 'instruction-1'),
    teach('obj-routine', second!.id, 'instruction-2'),
  ],
  practice: [
    teach('obj-practice', first!.id, 'practice-1'),
    teach('obj-routine', second!.id, 'practice-2'),
  ],
  assessment: [],
};
const plan = {
  objectiveIds: ['obj-practice', 'obj-routine'],
  items: { min: 2, target: 2, max: 2 },
};

const question = (text: string, answer = 'B') => ({
  id: 'q1',
  type: 'single',
  question: text,
  options: [
    { label: 'Yes', value: 'A' },
    { label: 'No', value: 'B' },
  ],
  answer: [answer],
  analysis: 'The source states this directly.',
  points: 1,
});

function provider(replies: string[]) {
  const prompts: string[] = [];
  return {
    prompts,
    complete: (input: { instructions: string; input: string }) => {
      prompts.push(input.input);
      const text = replies.shift();
      if (text === undefined) throw new Error('unexpected call');
      return Promise.resolve({
        provider: 'controlled',
        model: 'fixture',
        reference: 'call-' + prompts.length,
        text,
      });
    },
  };
}

const run = (
  replies: string[],
  extra: Partial<Parameters<typeof generateAssessmentWithOpenMaic>[0]> = {},
) => {
  const controlled = provider(replies);
  return {
    controlled,
    result: generateAssessmentWithOpenMaic({
      knowledge,
      draft,
      plan,
      provider: controlled,
      maxOutputTokens: 2000,
      ...extra,
    }),
  };
};

void test('OS-01: pinned OpenMAIC output maps to validated native assessment', async () => {
  const { controlled, result } = run([
    JSON.stringify([question('Is practice graded in this example?')]),
    '```json\n' +
      JSON.stringify([question('Does a routine use a regular time?', 'A')]) +
      '\n```',
  ]);
  const generated = await result;
  assert.equal(generated.status, 'generated');
  if (generated.status !== 'generated') return;
  assert.equal(generated.evidence.engine.version, OPENMAIC_GENERATION_VERSION);
  assert.equal(generated.evidence.requests.length, 2);
  assert.match(controlled.prompts[0]!, /practice is not a graded assessment/);
  const items = generated.design.assessment;
  assert.deepEqual(
    items.map((item) => [item.objectiveIds[0], item.correctChoiceId]),
    [
      ['obj-practice', 'B'],
      ['obj-routine', 'A'],
    ],
  );
  assert.deepEqual(items[0]!.knowledgeBlockIds, [first!.id]);
  assert.ok(
    generated.instruction.alignment.every((a) => a.state === 'complete'),
  );
  // The generated design satisfies the existing typed requirement contract.
  const requirement = validateProductionRequirements(
    {
      schema: 'production-requirements/v1',
      packageDigest: knowledge.digest,
      instructionDigest: generated.instruction.digest,
      productProfile: 'lesson',
      deliveryProfile: 'audio_first',
      language: 'en-US',
      audience: 'Adult learners',
      objectiveIds: plan.objectiveIds,
      conceptIds: [first!.id, second!.id],
      mandatoryItemIds: items.map(({ id }) => id),
      qualityPolicy: 'native-lesson-review/v1',
      kind: 'assessment',
      items: plan.items,
      rationaleRequired: true,
    },
    generated.instruction,
  );
  assert.equal(requirement.requirements.kind, 'assessment');
});

void test('OS-01: removed, broken or drifted OpenMAIC is explicitly unavailable', async () => {
  for (const load of [
    () => Promise.reject(new Error('Cannot find package @openmaic/generation')),
    () =>
      Promise.resolve({
        module: {
          generateSceneContent: () => Promise.reject(new Error('broken')),
        },
        version: '0.4.0',
      }),
  ]) {
    const { controlled, result } = run([], { load });
    const outcome = await result;
    assert.equal(outcome.status, 'unavailable');
    assert.equal(controlled.prompts.length, 0);
  }
  const broken = await run([], {
    load: () =>
      Promise.resolve({
        module: {
          generateSceneContent: () => Promise.reject(new Error('broken')),
        },
        version: OPENMAIC_GENERATION_VERSION,
      }),
  }).result;
  assert.equal(broken.status, 'failed');
  assert.ok(broken.findings.every(({ code }) => code === 'provider_error'));
});

void test('OS-01: repaired, short, malformed or unsupported output fails explicitly', async () => {
  const valid = JSON.stringify([question('Is practice graded?')]);
  const cases: [string[], string][] = [
    // Truncated JSON that upstream repair would complete is rejected.
    [[valid.slice(0, -10), valid], 'invalid_model_output'],
    // Upstream accepts an empty quiz; the adapter's count check does not.
    [[JSON.stringify([]), valid], 'question_count_mismatch'],
    [
      [JSON.stringify([question('One?'), question('Two?')]), valid],
      'question_count_mismatch',
    ],
    [
      [JSON.stringify([{ ...question('No rationale?'), analysis: '' }]), valid],
      'invalid_question',
    ],
    [
      [
        JSON.stringify([
          { ...question('Two answers?'), type: 'multiple', answer: ['A', 'B'] },
        ]),
        valid,
      ],
      'invalid_question',
    ],
  ];
  for (const [replies, code] of cases) {
    const outcome = await run(replies).result;
    assert.equal(outcome.status, 'failed', code);
    assert.ok(
      outcome.findings.some((finding) => finding.code === code),
      code + ': ' + JSON.stringify(outcome.findings),
    );
  }
  await assert.rejects(
    run([], { plan: { ...plan, items: { min: 1, target: 1, max: 1 } } }).result,
    /Invalid assessment plan/,
  );
  await assert.rejects(
    run([], {
      plan: { ...plan, objectiveIds: ['obj-practice', 'obj-unknown'] },
    }).result,
    /Untaught assessment objective/,
  );
});
