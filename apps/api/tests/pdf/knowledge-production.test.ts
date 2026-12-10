import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256 } from '../../src/foundation/semantic-identity.js';
import {
  extractPlainText,
  reconcilePdfPages,
  resolveLocator,
} from '../../src/modules/content-intelligence/extraction.js';
import { extractPdfText } from '../../src/modules/content-intelligence/pdf-extraction.js';
import { proposeReferenceCorrection } from '../../src/modules/content-intelligence/reference-inventory.js';
import { ingestLocalPdfKnowledge } from '../../src/modules/content-intelligence/knowledge-package.js';
import { validateInstruction } from '../../src/modules/instruction/production-spec.js';
import {
  evaluateMeasuredRange,
  validateProductionRequirements,
} from '../../src/modules/instruction/production-requirements.js';
import {
  producePrivateLessonCandidate,
  repairPrivateStudyGuide,
} from '../../src/knowledge-production-candidate.js';
import { makeKnowledgeFixturePdf } from './knowledge-pdf-fixture.js';

void test('KP-01: actual 191-page PDF rejects omitted pages and textless units', async () => {
  const pages = Array.from(
    { length: 191 },
    (_, index) =>
      'Page ' + (index + 1) + ' has an authored learning statement.',
  );
  const bytes = makeKnowledgeFixturePdf(pages);
  const extraction = await extractPdfText(bytes);
  assert.equal(extraction.sourceDigest, sha256(bytes));
  assert.equal(extraction.expectedPages, 191);
  assert.equal(extraction.pages.length, 191);
  assert.equal(
    reconcilePdfPages(191, extraction.pages).textCoverageComplete,
    true,
  );
  const partial = reconcilePdfPages(191, extraction.pages.slice(0, 20));
  assert.equal(partial.inventoryComplete, false);
  assert.deepEqual(partial.missingRanges, [{ first: 21, last: 191 }]);
  assert.equal(partial.textCoverageComplete, false);
  for (const section of extraction.sections) {
    const locator = {
      sourceDigest: extraction.sourceDigest,
      extractionDigest: extraction.digest,
      ...section,
    };
    const page = Number(section.path.split('/')[1]);
    assert.equal(resolveLocator(extraction, locator).trim(), pages[page - 1]);
  }
  const blank = await extractPdfText(makeKnowledgeFixturePdf(['First.', '']));
  const coverage = reconcilePdfPages(2, blank.pages);
  assert.equal(coverage.inventoryComplete, true);
  assert.equal(coverage.units[1]?.status, 'blank_or_unreadable');
  assert.equal(coverage.textCoverageComplete, false);
  assert.equal(coverage.visualReviewRequired, true);
});

const sourceText = 'In this example practice is not a graded assessment.';
const supportText = 'Practice helps learners prepare before formal evaluation.';
const bytes = makeKnowledgeFixturePdf([sourceText]);
const supportingExtraction = extractPlainText(Buffer.from(supportText));
const now = 1000;
const grant = (sourceDigest: string, maximumProfile: string) => ({
  grantId: 'local-' + sourceDigest,
  revision: '1',
  organizationId: 'fixture-org',
  sourceDigest,
  status: 'active',
  expiresAt: 2000,
  maximumProfile,
  purposes: ['local_production'],
  destinations: [],
});
const context = {
  organizationId: 'fixture-org',
  packageId: 'fixture-package',
  revision: 1,
  now,
  profile: 'enrich' as const,
};
const primaryGrant = grant(sha256(bytes), 'enrich');
const support = {
  assetId: 'fixture-support',
  extraction: supportingExtraction,
  grant: grant(supportingExtraction.sourceDigest, 'preserve'),
};
const evidence = {
  assetId: support.assetId,
  locator: {
    sourceDigest: supportingExtraction.sourceDigest,
    extractionDigest: supportingExtraction.digest,
    ...supportingExtraction.sections[0]!,
  },
  citation: 'Authored supporting fixture, paragraph 1',
};

void test('KP-03: PDF package resolves supporting bytes and rejects forged evidence and rights', async () => {
  const knowledge = await ingestLocalPdfKnowledge(
    bytes,
    'fixture-pdf',
    primaryGrant,
    context,
    [support],
    [evidence],
  );
  assert.equal(knowledge.manifest.sources.length, 2);
  assert.equal(knowledge.evidence[0]?.text, supportText);
  assert.equal(knowledge.evidence[0]?.capturedDigest, sha256(supportText));
  assert.equal(knowledge.candidate.blocks[1]?.origin, 'supplemental');
  assert.equal(knowledge.readyForRelease, false);
  await assert.rejects(
    ingestLocalPdfKnowledge(
      bytes,
      'fixture-pdf',
      primaryGrant,
      context,
      [support],
      [{ ...evidence, expectedDigest: 'a'.repeat(64) }],
    ),
    /Evidence identity mismatch/,
  );
  await assert.rejects(
    ingestLocalPdfKnowledge(
      bytes,
      'fixture-pdf',
      primaryGrant,
      { ...context, profile: 'preserve' },
      [support],
      [evidence],
    ),
    /prohibits additions/,
  );
  for (const denied of [
    { ...support.grant, status: 'revoked' },
    { ...support.grant, organizationId: 'other' },
  ]) {
    await assert.rejects(
      ingestLocalPdfKnowledge(
        bytes,
        'fixture-pdf',
        primaryGrant,
        context,
        [{ ...support, grant: denied }],
        [evidence],
      ),
      /rights denied/,
    );
  }
});

void test('PS-01: real PDF to private guide and assessment with measured output', async () => {
  const knowledge = await ingestLocalPdfKnowledge(
    bytes,
    'fixture-pdf',
    primaryGrant,
    context,
    [support],
    [evidence],
  );
  const concepts = knowledge.candidate.blocks.map(({ id }) => id);
  const coverage = {
    objectiveIds: ['objective-1'],
    knowledgeBlockIds: concepts,
  };
  const design = {
    schema: 'instruction-spec/v1',
    knowledgeDigest: knowledge.digest,
    audience: 'Adult learners',
    objectives: [
      { id: 'objective-1', statement: 'Distinguish practice from grading.' },
    ],
    instruction: [
      {
        ...coverage,
        id: 'instruction-1',
        text: sourceText + ' ' + supportText,
      },
    ],
    practice: [
      {
        ...coverage,
        id: 'practice-1',
        text: 'Describe the purpose of practice.',
      },
    ],
    assessment: [
      {
        ...coverage,
        id: 'assessment-1',
        text: 'Is practice a graded assessment in this example?',
        choices: [
          { id: 'yes', label: 'Yes' },
          { id: 'no', label: 'No' },
        ],
        correctChoiceId: 'no',
        rationale: sourceText,
      },
    ],
  };
  const instruction = validateInstruction(design, knowledge);
  const common = {
    schema: 'production-requirements/v1',
    packageDigest: knowledge.digest,
    instructionDigest: instruction.digest,
    productProfile: 'lesson',
    deliveryProfile: 'audio_first',
    language: 'en-US',
    audience: design.audience,
    objectiveIds: coverage.objectiveIds,
    conceptIds: concepts,
    mandatoryItemIds: ['instruction-1'],
    qualityPolicy: 'native-lesson-review/v1',
  };
  const requirements = [
    {
      ...common,
      kind: 'speech',
      durationMs: { min: 600000, target: 720000, max: 900000 },
      transcriptRequired: true,
    },
    {
      ...common,
      kind: 'study_guide',
      words: { min: 10, target: 20, max: 40 },
      accessibleReadingRequired: true,
    },
    {
      ...common,
      kind: 'assessment',
      mandatoryItemIds: ['assessment-1'],
      items: { min: 1, target: 1, max: 1 },
      rationaleRequired: true,
    },
  ];
  const lesson = producePrivateLessonCandidate(knowledge, design, requirements);
  assert.equal(lesson.packageDigest, knowledge.digest);
  assert.equal(lesson.guideArtifact.digest, sha256(lesson.guideArtifact.html));
  assert.match(lesson.guideArtifact.html, /Practice helps learners/);
  assert.ok(lesson.metrics.every((metric) => !metric.blocking));
  assert.equal(lesson.assessment.items[0]?.correctChoiceId, 'no');
  assert.equal(lesson.readyForRelease, false);
  assert.ok(lesson.missingRequiredAssets.includes('actual_narration'));
  const damaged = lesson.guideArtifact.html.replace('not a graded', 'a graded');
  const repaired = repairPrivateStudyGuide(lesson, damaged);
  assert.notEqual(repaired.priorArtifact.digest, repaired.replacement.digest);
  assert.equal(repaired.priorArtifact.html, damaged);
  assert.equal(repaired.replacement.html, lesson.guideArtifact.html);
  assert.equal(repaired.evaluation.blocking, false);
  assert.equal(repaired.retained.assessmentDigest, lesson.assessment.digest);
  assert.equal(
    repaired.retained.intendedTranscriptDigest,
    lesson.intendedTranscript.digest,
  );
  assert.equal(repaired.state, 'requires_package_review');
  assert.equal(repaired.readyForRelease, false);
  assert.throws(
    () => repairPrivateStudyGuide(lesson, repaired.replacement.html),
    /No rendering defect/,
  );
  const second = repairPrivateStudyGuide(lesson, damaged, [repaired.digest]);
  assert.equal(second.lineage.attempt, 2);
  assert.throws(
    () =>
      repairPrivateStudyGuide(lesson, damaged, [
        repaired.digest,
        second.digest,
      ]),
    /repair limit reached/,
  );
  const speech = lesson.compiled[0];
  assert.ok(speech);
  // Numeric negative unit check only: no claim of generated speech.
  const tooShort = evaluateMeasuredRange(speech, 300000, 'a'.repeat(64));
  assert.equal(tooShort.blocking, true);
  assert.throws(() =>
    validateProductionRequirements(
      { ...requirements[0], provider: 'injected' },
      instruction,
    ),
  );
  assert.throws(
    () =>
      validateProductionRequirements(
        { ...requirements[0], conceptIds: ['unknown'] },
        instruction,
      ),
    /coverage mismatch/,
  );
  assert.throws(
    () =>
      validateProductionRequirements(
        {
          ...requirements[0],
          durationMs: { min: 900, target: 10, max: 20 },
        },
        instruction,
      ),
    /metric range/,
  );
});

void test('KP-02: source references preserve repetition, malformed markers and attribution', async () => {
  const source = makeKnowledgeFixturePdf([
    '[Guide 1] Alex Chen.',
    '[Guide 1] [Guide 2',
    'Compiled by Alex Chen.',
  ]);
  const knowledge = await ingestLocalPdfKnowledge(
    source,
    'reference-fixture',
    grant(sha256(source), 'preserve'),
    { ...context, profile: 'preserve' },
    [],
    [],
    [
      { id: 'alex', aliases: ['Alex Chen'] },
      { id: 'morgan', aliases: ['Morgan Lee'] },
    ],
  );
  const inventory = knowledge.referenceInventories[0]?.inventory;
  assert.ok(inventory);
  assert.equal(
    knowledge.manifest.sources[0]?.referenceInventoryDigest,
    inventory.digest,
  );
  assert.equal(inventory.occurrences.length, 6);
  assert.equal(inventory.repeatedCitations.length, 1);
  assert.equal(inventory.repeatedCitations[0]?.occurrenceIds.length, 2);
  assert.deepEqual(inventory.missingExpectedIds, ['morgan']);
  assert.equal(inventory.semanticReferenceCoverageVerified, false);
  const extracted = await extractPdfText(source);
  for (const occurrence of inventory.occurrences) {
    assert.equal(
      resolveLocator(extracted, occurrence.locator),
      occurrence.original,
    );
    assert.equal(occurrence.disposition, 'unresolved');
  }
  const malformed = inventory.occurrences.find(
    (item) => item.kind === 'malformed_citation',
  );
  assert.ok(malformed);
  const corrected = proposeReferenceCorrection(
    inventory,
    malformed.id,
    '[Guide 2]',
    'Closing bracket missing',
  );
  assert.equal(corrected.original, '[Guide 2');
  assert.equal(corrected.proposed, '[Guide 2]');
  assert.equal(corrected.disposition, 'requires_independent_review');
  assert.equal(malformed.original, '[Guide 2');
  const attribution = inventory.occurrences.find(
    (item) => item.kind === 'attribution',
  );
  assert.equal(attribution?.original, 'Compiled by Alex Chen.');
  assert.equal(knowledge.readyForRelease, false);
});
