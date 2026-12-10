import { z } from 'zod';
import { semanticDigest } from '../../foundation/semantic-identity.js';

const text = z.string().trim().min(1).max(16000);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const ids = z.array(text).min(1).max(100);
export const objectiveSchema = z.strictObject({ id: text, statement: text });
export const coverageSchema = z.strictObject({
  id: text,
  objectiveIds: ids,
  knowledgeBlockIds: ids,
  text,
});
export const assessmentSchema = coverageSchema.extend({
  choices: z
    .array(z.strictObject({ id: text, label: text }))
    .min(2)
    .max(10),
  correctChoiceId: text,
  rationale: text,
});
export const instructionSchema = z.strictObject({
  schema: z.literal('instruction-spec/v1'),
  knowledgeDigest: digest,
  audience: text,
  objectives: z.array(objectiveSchema).min(1).max(100),
  instruction: z.array(coverageSchema).max(1000),
  practice: z.array(coverageSchema).max(1000),
  assessment: z.array(assessmentSchema).max(1000),
});

export function validateInstruction(
  input: unknown,
  knowledge: {
    digest: string;
    candidate: { blocks: readonly { id: string }[] };
  },
) {
  const spec = instructionSchema.parse(input);
  if (spec.knowledgeDigest !== knowledge.digest)
    throw new Error('Knowledge identity mismatch');
  const objectives = new Set(spec.objectives.map((item) => item.id));
  if (objectives.size !== spec.objectives.length)
    throw new Error('Duplicate objective');
  const blocks = new Set(knowledge.candidate.blocks.map((block) => block.id));
  const itemIds = new Set<string>();
  for (const item of [
    ...spec.instruction,
    ...spec.practice,
    ...spec.assessment,
  ]) {
    if (itemIds.has(item.id)) throw new Error('Duplicate instructional item');
    itemIds.add(item.id);
    if (item.objectiveIds.some((id) => !objectives.has(id)))
      throw new Error('Unknown objective');
    if (item.knowledgeBlockIds.some((id) => !blocks.has(id)))
      throw new Error('Unknown knowledge block');
  }
  const taught = new Set(spec.instruction.flatMap((item) => item.objectiveIds));
  for (const item of spec.assessment) {
    if (item.objectiveIds.some((id) => !taught.has(id)))
      throw new Error('Untaught objective');
    const choices = new Set(item.choices.map((choice) => choice.id));
    if (
      choices.size !== item.choices.length ||
      !choices.has(item.correctChoiceId)
    ) {
      throw new Error('Invalid answer key');
    }
  }
  const alignment = spec.objectives.map(({ id }) => {
    const instruction = spec.instruction
      .filter((item) => item.objectiveIds.includes(id))
      .map((item) => item.id);
    const practice = spec.practice
      .filter((item) => item.objectiveIds.includes(id))
      .map((item) => item.id);
    const assessment = spec.assessment
      .filter((item) => item.objectiveIds.includes(id))
      .map((item) => item.id);
    return {
      objectiveId: id,
      instruction,
      practice,
      assessment,
      state:
        instruction.length && practice.length && assessment.length
          ? 'complete'
          : 'missing',
    };
  });
  return {
    spec,
    digest: semanticDigest(spec.schema, [knowledge.digest], spec),
    alignment,
    // Coverage and answer-key structure are not evidence of semantic correctness.
    reviewRequired: spec.assessment.map((item) => item.id),
    readyForRelease: false as const,
  };
}
