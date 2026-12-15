import { z } from 'zod';
import { semanticDigest } from '../../foundation/semantic-identity.js';
import { speechProfile } from '../../foundation/speech-profile.js';
import { validateGenerationSpec } from './generation-spec.js';
import type { validateInstruction } from './production-spec.js';
import { renderPrivateTextCandidate } from './text-candidate.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.string().min(1).max(128);
const ids = z.array(id).min(1).max(100);
const range = z.strictObject({
  min: z.number().int().positive(),
  target: z.number().int().positive(),
  max: z.number().int().positive(),
});
const common = {
  schema: z.literal('production-requirements/v1'),
  packageDigest: digest,
  instructionDigest: digest,
  productProfile: z.literal('lesson'),
  deliveryProfile: z.literal('audio_first'),
  language: z.literal('en-US'),
  audience: z.string().min(1).max(2000),
  objectiveIds: ids,
  conceptIds: ids,
  mandatoryItemIds: ids,
  qualityPolicy: z.literal('native-lesson-review/v1'),
};
const schema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...common,
    kind: z.literal('speech'),
    durationMs: range,
    transcriptRequired: z.literal(true),
  }),
  z.strictObject({
    ...common,
    kind: z.literal('study_guide'),
    words: range,
    accessibleReadingRequired: z.literal(true),
  }),
  z.strictObject({
    ...common,
    kind: z.literal('assessment'),
    items: range,
    rationaleRequired: z.literal(true),
  }),
]);

type Instruction = ReturnType<typeof validateInstruction>;

export function validateProductionRequirements(
  input: unknown,
  instruction: Instruction,
) {
  const requirements = schema.parse(input);
  const spec = instruction.spec;
  const metric =
    requirements.kind === 'speech'
      ? requirements.durationMs
      : requirements.kind === 'study_guide'
        ? requirements.words
        : requirements.items;
  if (
    metric.min > metric.target ||
    metric.target > metric.max ||
    metric.max >
      (requirements.kind === 'speech'
        ? 12_000_000
        : requirements.kind === 'study_guide'
          ? 100_000
          : 100)
  ) {
    throw new Error('Invalid production metric range');
  }
  const items =
    requirements.kind === 'assessment' ? spec.assessment : spec.instruction;
  const objectiveIds = new Set(items.flatMap((item) => item.objectiveIds));
  const conceptIds = new Set(items.flatMap((item) => item.knowledgeBlockIds));
  const itemIds = new Set(items.map((item) => item.id));
  const sets = [
    [requirements.objectiveIds, objectiveIds],
    [requirements.conceptIds, conceptIds],
    [requirements.mandatoryItemIds, itemIds],
  ] as const;
  if (
    requirements.packageDigest !== spec.knowledgeDigest ||
    requirements.instructionDigest !== instruction.digest ||
    requirements.audience !== spec.audience ||
    instruction.alignment.some((item) => item.state !== 'complete') ||
    sets.some(
      ([required, available]) =>
        new Set(required).size !== required.length ||
        required.some((value) => !available.has(value)),
    ) ||
    (requirements.kind === 'assessment' &&
      (items.length < metric.min || items.length > metric.max))
  ) {
    throw new Error('Production requirement coverage mismatch');
  }
  return {
    requirements,
    digest: semanticDigest(
      requirements.schema,
      [requirements.packageDigest, requirements.instructionDigest],
      requirements,
    ),
  };
}

/** Deterministic compiler for already validated instructional content.
 * Does not pad, truncate, or invent content to satisfy target sizes.
 */
export function compileProductionCandidate(
  input: unknown,
  instruction: Instruction,
  knowledgeBlockIds: readonly string[],
) {
  const requirement = validateProductionRequirements(input, instruction);
  const spec = instruction.spec;
  const common = {
    schema: 'generation-spec/v1',
    instructionDigest: instruction.digest,
    knowledgeDigest: spec.knowledgeDigest,
    taskRevision: 'production-compiler/v1/' + requirement.digest,
  };
  const segments = spec.instruction.map((item) => ({
    id: item.id,
    text: item.text,
    knowledgeBlockIds: item.knowledgeBlockIds,
  }));
  const candidate = validateGenerationSpec(
    requirement.requirements.kind === 'speech'
      ? {
          ...common,
          kind: 'speech',
          control: 'exact_text',
          language: 'en-US',
          attribution: 'Private knowledge package candidate',
          outputProfile: speechProfile,
          segments,
        }
      : requirement.requirements.kind === 'study_guide'
        ? {
            ...common,
            kind: 'study_guide',
            outputProfile: 'semantic-reading/v1',
            sections: segments,
          }
        : {
            ...common,
            kind: 'assessment',
            outputProfile: 'native-assessment-candidate/v1',
            assessmentIds: spec.assessment.map(({ id }) => id),
          },
    {
      instructionDigest: instruction.digest,
      knowledgeDigest: spec.knowledgeDigest,
      knowledgeBlockIds,
      assessmentIds: spec.assessment.map(({ id }) => id),
    },
  );
  return { requirement, candidate };
}

/** Measured outputs only. Caller must supply independently decoded duration
 * or verified rendered bytes, not a provider-reported target or prompt.
 */
export function evaluateMeasuredRange(
  compiled: ReturnType<typeof compileProductionCandidate>,
  observed: number,
  artifactDigest: string,
) {
  if (
    !Number.isSafeInteger(observed) ||
    observed < 0 ||
    !/^[a-f0-9]{64}$/.test(artifactDigest)
  ) {
    throw new Error('Invalid output measurement');
  }
  const requirements = compiled.requirement.requirements;
  const range =
    requirements.kind === 'speech'
      ? requirements.durationMs
      : requirements.kind === 'study_guide'
        ? requirements.words
        : requirements.items;
  const content = {
    requirementDigest: compiled.requirement.digest,
    specDigest: compiled.candidate.digest,
    artifactDigest,
    metric: requirements.kind,
    expected: range,
    observed,
    blocking: observed < range.min || observed > range.max,
    semanticReviewRequired: true,
  };
  return {
    ...content,
    digest: semanticDigest(
      'measured-output-evaluation/v1',
      [compiled.candidate.digest, artifactDigest],
      content,
    ),
  };
}

/** The HTML renderer is deterministic; check the exact candidate bytes
 * before measuring words from the corresponding visible paragraph text.
 */
export function evaluateStudyGuide(
  compiled: ReturnType<typeof compileProductionCandidate>,
  actual: ReturnType<typeof renderPrivateTextCandidate>,
) {
  const { spec, digest } = compiled.candidate;
  if (spec.kind !== 'study_guide') throw new Error('Study guide required');
  const expected = renderPrivateTextCandidate(spec, digest);
  if (actual.html !== expected.html || actual.digest !== expected.digest) {
    throw new Error('Study guide artifact mismatch');
  }
  const count = spec.sections.reduce(
    (sum, section) => sum + (section.text.match(/\S+/g)?.length ?? 0),
    0,
  );
  return evaluateMeasuredRange(compiled, count, actual.digest);
}
