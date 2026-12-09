import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractPlainText } from '../src/modules/content-intelligence/extraction.js';
import { normalizeExtraction } from '../src/modules/content-intelligence/normalization.js';
import {
  requireRights,
  validateKnowledge,
} from '../src/modules/content-intelligence/knowledge.js';
import { validateInstruction } from '../src/modules/instruction/production-spec.js';

const sentence = 'A practice exercise is not a graded assessment.';
const extraction = extractPlainText(
  new TextEncoder().encode('# Practice\n' + sentence),
);
const now = 1000;
const grant = {
  grantId: 'synthetic-fixture',
  revision: '1',
  organizationId: 'fixture-org',
  sourceDigest: extraction.sourceDigest,
  status: 'active',
  expiresAt: 2000,
  maximumProfile: 'preserve',
  purposes: ['local_production'],
  destinations: [],
};
const authority = { grant, organizationId: 'fixture-org', now };
const locator = {
  sourceDigest: extraction.sourceDigest,
  extractionDigest: extraction.digest,
  path: 'Practice',
  start: extraction.raw.indexOf(sentence),
  end: extraction.raw.length,
};
const input = {
  schema: 'knowledge/v1',
  extractionDigest: extraction.digest,
  normalizationDigest: normalizeExtraction(extraction).digest,
  profile: 'preserve',
  blocks: [
    {
      id: 'b1',
      kind: 'claim',
      text: sentence,
      origin: 'source_derived',
      sources: [locator],
      evidenceDigests: [],
    },
  ],
  constraints: [
    {
      id: 'negation',
      kind: 'prohibited_meaning',
      statement: 'Practice exercises are graded assessments.',
      sources: [locator],
    },
  ],
};

void test('KG-02 and SEM-01: preserve rejects altered source and supplemental relabeling', () => {
  const result = validateKnowledge(extraction, input, authority);
  assert.equal(result.readyForRelease, false);
  assert.deepEqual(result.reviewRequired, ['negation']);
  assert.throws(
    () =>
      validateKnowledge(
        extraction,
        {
          ...input,
          blocks: [
            {
              ...input.blocks[0],
              text: 'A practice exercise is a graded assessment.',
            },
          ],
        },
        authority,
      ),
    /Source text mismatch/,
  );
  assert.throws(
    () =>
      validateKnowledge(
        extraction,
        {
          ...input,
          blocks: [{ ...input.blocks[0], origin: 'supplemental' }],
        },
        authority,
      ),
    /prohibits additions/,
  );
  const paraphrase = validateKnowledge(
    extraction,
    {
      ...input,
      blocks: [
        {
          ...input.blocks[0],
          origin: 'faithful_paraphrase',
          text: 'Practice is graded.',
        },
      ],
    },
    authority,
  );
  assert.ok(paraphrase.reviewRequired.includes('b1'));
  assert.equal(paraphrase.readyForRelease, false);
});

void test('SE-01: revoked, expired, foreign and insufficient grants fail closed', () => {
  for (const denied of [
    { ...grant, status: 'revoked' },
    { ...grant, expiresAt: now },
    { ...grant, organizationId: 'other' },
    { ...grant, purposes: [] },
  ]) {
    assert.throws(
      () =>
        validateKnowledge(extraction, input, { ...authority, grant: denied }),
      /rights denied/,
    );
  }
  assert.throws(
    () =>
      requireRights(
        { ...grant, purposes: ['release'] },
        {
          organizationId: 'fixture-org',
          sourceDigest: extraction.sourceDigest,
          profile: 'preserve',
          purpose: 'release',
          now,
        },
      ),
    /Native release authority/,
  );
  assert.throws(
    () =>
      requireRights(grant, {
        organizationId: 'fixture-org',
        sourceDigest: extraction.sourceDigest,
        profile: 'preserve',
        purpose: 'external_generation',
        now,
        destination: 'unapproved',
      }),
    /rights denied/,
  );
});

void test('INS-01 and INS-03: pinned objectives, coverage and answer-key validation', () => {
  const knowledge = validateKnowledge(extraction, input, authority);
  const coverage = {
    objectiveIds: ['o1'],
    knowledgeBlockIds: ['b1'],
    text: sentence,
  };
  const spec = {
    schema: 'instruction-spec/v1',
    knowledgeDigest: knowledge.digest,
    audience: 'Adult learners',
    objectives: [
      { id: 'o1', statement: 'Distinguish practice from graded assessment.' },
    ],
    instruction: [{ ...coverage, id: 'i1' }],
    practice: [{ ...coverage, id: 'p1' }],
    assessment: [
      {
        ...coverage,
        id: 'a1',
        text: 'Is practice a graded assessment?',
        choices: [
          { id: 'yes', label: 'Yes' },
          { id: 'no', label: 'No' },
        ],
        correctChoiceId: 'no',
        rationale: sentence,
      },
    ],
  };
  const result = validateInstruction(spec, knowledge);
  assert.equal(result.alignment[0]?.state, 'complete');
  assert.equal(result.readyForRelease, false);
  assert.equal(
    validateInstruction({ ...spec, practice: [] }, knowledge).alignment[0]
      ?.state,
    'missing',
  );
  assert.throws(
    () => validateInstruction({ ...spec, instruction: [] }, knowledge),
    /Untaught objective/,
  );
  assert.throws(
    () =>
      validateInstruction(
        {
          ...spec,
          assessment: [{ ...spec.assessment[0], correctChoiceId: 'unknown' }],
        },
        knowledge,
      ),
    /Invalid answer key/,
  );
});
