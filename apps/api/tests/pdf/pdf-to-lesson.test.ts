import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256 } from '../../src/foundation/semantic-identity.js';
import { producePrivateLessonCandidate } from '../../src/knowledge-production-candidate.js';
import { ingestLocalPdfDocumentKnowledge } from '../../src/modules/content-intelligence/knowledge-package.js';
import { generateAssessmentWithOpenMaic } from '../../src/modules/instruction/openmaic-assessment.js';
import {
  makeDocumentFixturePdf,
  scanFixturePage,
  textPage,
} from './document-fixture.js';

/* Local composition evidence: real Poppler and Tesseract extraction, verified
 * coverage and package lineage, the real pinned OpenMAIC prompt path and the
 * existing private lesson candidate. The provider is controlled: it answers
 * from the key points OpenMAIC put in each prompt. This is not live model
 * quality, narration, persistence or release evidence. */

const typed = 'In this example practice is not a graded assessment.';
const scanned = [
  { text: 'Choose a regular place to pray.', x: 72, y: 680, size: 28 },
];

function keyPointsProvider() {
  const calls: string[] = [];
  return {
    calls,
    complete: (input: { instructions: string; input: string }) => {
      calls.push(input.input);
      // OpenMAIC renders key points as a numbered list.
      const point = /Test Points: (?:\d+\. )?(.+)/
        .exec(input.input)?.[1]
        ?.trim();
      if (!point) return Promise.reject(new Error('No key points in prompt'));
      return Promise.resolve({
        provider: 'controlled',
        model: 'key-points-fixture',
        reference: 'call-' + calls.length,
        text: JSON.stringify([
          {
            id: 'q1',
            type: 'single',
            question: 'Which statement does the source make?',
            options: [
              { label: point, value: 'A' },
              { label: 'The source does not address this.', value: 'B' },
            ],
            answer: ['A'],
            analysis: 'The source states: ' + point,
            points: 1,
          },
        ]),
      });
    },
  };
}

void test('PL-01: authorized mixed PDF to private lesson candidate with OpenMAIC assessment', async () => {
  const bytes = makeDocumentFixturePdf([
    textPage(typed),
    { kind: 'raster', image: await scanFixturePage(scanned) },
  ]);
  const knowledge = await ingestLocalPdfDocumentKnowledge(
    bytes,
    'fixture-lesson-pdf',
    {
      grantId: 'local-lesson',
      revision: '1',
      organizationId: 'fixture-org',
      sourceDigest: sha256(bytes),
      status: 'active',
      expiresAt: 2000,
      maximumProfile: 'preserve',
      purposes: ['local_production'],
      destinations: [],
    },
    {
      organizationId: 'fixture-org',
      packageId: 'fixture-lesson-package',
      revision: 1,
      now: 1000,
      profile: 'preserve',
    },
    [],
    [],
  );
  const document = knowledge.manifest.sources[0]!.document!;
  assert.equal(document.unitDispositions.text_extracted, 1);
  assert.equal(document.unitDispositions.ocr_extracted, 1);
  const blocks = knowledge.candidate.blocks;
  const typedBlock = blocks.find((block) => block.text.includes('graded'));
  const scannedBlock = blocks.find((block) => /regular/i.test(block.text));
  assert.ok(typedBlock && scannedBlock && typedBlock !== scannedBlock);

  const objectives = [
    ['obj-practice', 'Distinguish practice from grading.', typedBlock],
    ['obj-place', 'Choose a regular place for prayer.', scannedBlock],
  ] as const;
  const item = (prefix: string, index: number, text: string) => ({
    id: prefix + '-' + (index + 1),
    objectiveIds: [objectives[index]![0]],
    knowledgeBlockIds: [objectives[index]![2].id],
    text,
  });
  const draft = {
    schema: 'instruction-spec/v1',
    knowledgeDigest: knowledge.digest,
    audience: 'Adult learners',
    objectives: objectives.map(([id, statement]) => ({ id, statement })),
    instruction: objectives.map(([, , block], index) =>
      item('instruction', index, block.text),
    ),
    practice: objectives.map(([, statement], index) =>
      item('practice', index, 'Explain: ' + statement),
    ),
    assessment: [],
  };
  const provider = keyPointsProvider();
  const plan = {
    objectiveIds: objectives.map(([id]) => id),
    items: { min: 2, target: 2, max: 2 },
  };
  const generated = await generateAssessmentWithOpenMaic({
    knowledge,
    draft,
    plan,
    provider,
    maxOutputTokens: 2000,
  });
  assert.equal(generated.status, 'generated', JSON.stringify(generated));
  if (generated.status !== 'generated') return;
  // OpenMAIC prompts carried the OCR-recovered source, not a summary.
  assert.ok(provider.calls.some((call) => /regular place/i.test(call)));
  for (const assessment of generated.design.assessment) {
    const block = blocks.find((b) => b.id === assessment.knowledgeBlockIds[0]);
    assert.equal(assessment.choices[0]?.label, block?.text);
  }

  const concepts = [typedBlock.id, scannedBlock.id].sort();
  const common = {
    schema: 'production-requirements/v1',
    packageDigest: knowledge.digest,
    instructionDigest: generated.instruction.digest,
    productProfile: 'lesson',
    deliveryProfile: 'audio_first',
    language: 'en-US',
    audience: 'Adult learners',
    objectiveIds: plan.objectiveIds,
    conceptIds: concepts,
    mandatoryItemIds: ['instruction-1', 'instruction-2'],
    qualityPolicy: 'native-lesson-review/v1',
  };
  const lesson = producePrivateLessonCandidate(knowledge, generated.design, [
    {
      ...common,
      kind: 'speech',
      durationMs: { min: 600000, target: 720000, max: 900000 },
      transcriptRequired: true,
    },
    {
      ...common,
      kind: 'study_guide',
      words: { min: 5, target: 15, max: 60 },
      accessibleReadingRequired: true,
    },
    {
      ...common,
      kind: 'assessment',
      mandatoryItemIds: generated.design.assessment.map(({ id }) => id),
      items: plan.items,
      rationaleRequired: true,
    },
  ]);
  assert.equal(lesson.packageDigest, knowledge.digest);
  assert.equal(lesson.assessment.items.length, 2);
  assert.match(lesson.guideArtifact.html, /regular place/i);
  assert.equal(lesson.readyForRelease, false);
  assert.ok(lesson.missingRequiredAssets.includes('actual_narration'));
});
