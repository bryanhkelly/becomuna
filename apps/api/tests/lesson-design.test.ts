import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256 } from '../src/foundation/semantic-identity.js';
import {
  assessLessonIssues,
  designLesson,
  requireReleaseIssuesSettled,
} from '../src/lesson-design.js';
import type { AiProvider, AiRequest } from '../src/modules/ai/provider.js';
import { extractPlainText } from '../src/modules/content-intelligence/extraction.js';
import type { ReportedIssue } from '../src/modules/content-intelligence/issue-register.js';
import { assembleLocalKnowledgePackage } from '../src/modules/content-intelligence/knowledge-package.js';

/** Invented content and controlled replies. No provider is contacted. */
const audience = 'New gardeners';
const bytes = Buffer.from(
  [
    '# Notices',
    '© 2026 Fern Adeyemi. All Rights Reserved.',
    'In a crisis, call 988.',
    '# Watering',
    'Water the beds in the morning.',
    '# Figures',
    'In 2024, 40 percent of beds failed.',
  ].join('\n'),
);
const grant = (external: boolean) => ({
  grantId: 'grant',
  revision: '1',
  organizationId: 'fixture-org',
  sourceDigest: sha256(bytes),
  status: 'active',
  expiresAt: 2000,
  maximumProfile: 'preserve',
  purposes: external
    ? ['local_production', 'external_generation']
    : ['local_production'],
  destinations: external ? ['controlled'] : [],
});

function build(external = true, reported: readonly ReportedIssue[] = []) {
  const knowledge = assembleLocalKnowledgePackage(
    {
      organizationId: 'fixture-org',
      packageId: 'garden',
      revision: 1,
      now: 1000,
      profile: 'preserve',
    },
    {
      assetId: 'workbook',
      extraction: extractPlainText(bytes),
      grant: grant(external),
    },
    [],
    [],
    reported,
  );
  const block = (phrase: string) =>
    knowledge.candidate.blocks.find(({ text }) => text.includes(phrase))!.id;
  return { knowledge, block };
}

const objective = { id: 'o1', statement: 'Choose a good time to water.' };
const item = (id: string, text: string, blockId: string) => ({
  id,
  text,
  objectiveIds: ['o1'],
  knowledgeBlockIds: [blockId],
});
const question = (id: string, text: string, blockId: string) => ({
  ...item(id, text, blockId),
  choices: [
    { id: 'a', label: 'Morning' },
    { id: 'b', label: 'Midday' },
  ],
  correctChoiceId: 'a',
  rationale: 'The source says morning.',
});

function controlled(reply: (request: AiRequest) => object) {
  const requests: AiRequest[] = [];
  const provider: AiProvider = {
    name: 'controlled',
    complete(request) {
      requests.push(request);
      return Promise.resolve({
        provider: 'controlled',
        model: 'fixture',
        reference: 'reply-1',
        text: JSON.stringify(reply(request)),
      });
    },
  };
  return { provider, requests };
}

const authority = (external = true) => ({
  organizationId: 'fixture-org',
  now: 1000,
  grants: [grant(external)],
});

void test('LD-01: a reply completes a lesson around fixed authored content', async () => {
  const { knowledge, block } = build();
  const water = block('Water the beds');
  const authored = {
    objectives: [objective],
    assessment: [question('author-q', 'When should you water?', water)],
  };
  const proposal = {
    schema: 'instruction-spec/v1',
    knowledgeDigest: knowledge.digest,
    audience,
    objectives: [objective],
    instruction: [item('teach-1', 'Water early in the day.', water)],
    practice: [item('practice-1', 'Plan your watering week.', water)],
    assessment: [],
  };
  const lesson = { audience, blockIds: [water], authored };
  const { provider, requests } = controlled(() => proposal);
  const result = await designLesson(knowledge, lesson, authority(), provider);
  assert.deepEqual(result.instruction.spec.assessment, authored.assessment);
  assert.equal(result.instruction.alignment[0]!.state, 'complete');
  assert.deepEqual(result.instruction.provenance, {
    objectives: 'authored',
    authoredItemIds: ['author-q'],
    generatedItemIds: ['teach-1', 'practice-1'],
  });
  assert.equal(result.generatedBy.reference, 'reply-1');
  assert.equal(result.readyForRelease, false);
  // Only the selected block is sent.
  assert.equal(requests.length, 1);
  assert.ok(!requests[0]!.input.includes('40 percent'));

  const rejects = (change: object, message: RegExp) =>
    assert.rejects(
      designLesson(
        knowledge,
        lesson,
        authority(),
        controlled(() => ({ ...proposal, ...change })).provider,
      ),
      message,
    );
  await rejects(
    { objectives: [{ ...objective, statement: 'Something else.' }] },
    /Authored objectives were changed/,
  );
  await rejects(
    { objectives: [objective, { id: 'o2', statement: 'Extra.' }] },
    /Authored objectives were changed/,
  );
  await rejects(
    { assessment: [question('author-q', 'A replacement?', water)] },
    /Duplicate instructional item/,
  );
  await rejects(
    { assessment: [question('new-q', 'When should you  WATER?', water)] },
    /duplicates authored content/,
  );
  await rejects(
    { instruction: [item('teach-1', 'Beds fail.', block('40 percent'))] },
    /unprovided block/,
  );
});

void test('LD-02: open rights issues stop the request before anything is sent', async () => {
  const { provider, requests } = controlled(() => ({}));
  const attempt = (
    { knowledge, block }: ReturnType<typeof build>,
    external = true,
  ) =>
    designLesson(
      knowledge,
      { audience, blockIds: [block('Water the beds')] },
      authority(external),
      provider,
    );
  await assert.rejects(attempt(build(false)), /block external use: 1/);
  await assert.rejects(
    attempt(
      build(true, [
        {
          code: 'provider_terms_unconfirmed',
          tags: ['rights'],
          effect: 'blocks_external_use',
          owner: 'rights_owner',
          summary: 'Confirm the provider terms.',
          assetIds: ['workbook'],
        },
      ]),
    ),
    /block external use: 1/,
  );
  // Permission withdrawn after the package was built.
  await assert.rejects(attempt(build(true), false), /Source rights denied/);
  assert.equal(requests.length, 0);
});

void test('LD-03: release waits for rights and for issues in the passages used', () => {
  const { knowledge, block } = build();
  const water = [block('Water the beds')];
  const codes = (ids: readonly string[]) =>
    knowledge.issues.issues
      .filter(({ id }) => ids.includes(id))
      .map(({ code }) => code);
  const lesson = assessLessonIssues(knowledge, water);
  // The rights and crisis passages are elsewhere in the source but still apply.
  assert.deepEqual(codes(lesson.blocksRelease), ['rights_reserved']);
  assert.deepEqual(codes(lesson.preserve), ['crisis_contact']);
  assert.ok(!codes(lesson.open).includes('dated_statistic'));
  assert.ok(
    codes(assessLessonIssues(knowledge, [block('40 percent')]).open).includes(
      'dated_statistic',
    ),
  );

  assert.throws(
    () => requireReleaseIssuesSettled(knowledge, water),
    /block release: 1/,
  );
  requireReleaseIssuesSettled(knowledge, water, [
    {
      issueId: lesson.blocksRelease[0]!,
      outcome: 'resolved',
      decidedBy: 'reviewer',
      rationale: 'Permission recorded.',
      evidence: 'permission-letter-1',
    },
  ]);
  // Removing issues from the register does not clear the package.
  assert.throws(
    () =>
      assessLessonIssues(
        { ...knowledge, issues: { ...knowledge.issues, issues: [] } },
        water,
      ),
    /identity mismatch/,
  );
});

void test('LD-04: unsettled issues reach the model as cautions', async () => {
  const { knowledge, block } = build();
  const figures = block('40 percent');
  const { provider, requests } = controlled(() => ({
    schema: 'instruction-spec/v1',
    knowledgeDigest: knowledge.digest,
    audience,
    objectives: [objective],
    instruction: [item('teach-1', 'Some beds fail.', figures)],
    practice: [],
    assessment: [],
  }));
  const result = await designLesson(
    knowledge,
    { audience, blockIds: [figures] },
    authority(),
    provider,
  );
  assert.match(requests[0]!.input, /Check that it is still current/);
  assert.equal(result.instruction.provenance.objectives, 'generated');
  assert.equal(result.instruction.alignment[0]!.state, 'missing');
});
