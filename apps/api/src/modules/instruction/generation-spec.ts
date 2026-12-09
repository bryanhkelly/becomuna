import { z } from 'zod';
import { semanticDigest } from '../../foundation/semantic-identity.js';
import { speechProfile } from '../../foundation/speech-profile.js';

const text = z.string().trim().min(1).max(16000);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const common = {
  schema: z.literal('generation-spec/v1'),
  instructionDigest: digest,
  knowledgeDigest: digest,
  taskRevision: text,
  outputProfile: text,
};
const segment = z.strictObject({
  id: text,
  text: z
    .string()
    .min(1)
    .max(16000)
    .refine((value) => Boolean(value.trim())),
  knowledgeBlockIds: z.array(text).min(1).max(100),
});
export const generationSpecSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...common,
    kind: z.literal('speech'),
    control: z.literal('exact_text'),
    language: z.literal('en-US'),
    outputProfile: z.literal(speechProfile),
    attribution: text,
    segments: z
      .array(
        segment.extend({
          text: z
            .string()
            .min(1)
            .max(2000)
            .refine((value) => Boolean(value.trim())),
        }),
      )
      .min(1)
      .max(100),
  }),
  z.strictObject({
    ...common,
    kind: z.literal('study_guide'),
    sections: z.array(segment).min(1).max(100),
  }),
  z.strictObject({
    ...common,
    kind: z.literal('assessment'),
    assessmentIds: z.array(text).min(1).max(100),
  }),
  z.strictObject({
    ...common,
    kind: z.literal('feedback'),
    privacy: z.literal('non_sensitive'),
    optional: z.literal(true),
    question: z.literal('How useful was this lesson?'),
    choices: z.tuple([
      z.literal('Not useful'),
      z.literal('Somewhat useful'),
      z.literal('Very useful'),
    ]),
  }),
]);

export function validateGenerationSpec(
  input: unknown,
  context: {
    instructionDigest: string;
    knowledgeDigest: string;
    knowledgeBlockIds: readonly string[];
    assessmentIds: readonly string[];
  },
) {
  const spec = generationSpecSchema.parse(input);
  if (
    spec.instructionDigest !== context.instructionDigest ||
    spec.knowledgeDigest !== context.knowledgeDigest
  )
    throw new Error('Generation dependency mismatch');
  const segments =
    spec.kind === 'speech'
      ? spec.segments
      : spec.kind === 'study_guide'
        ? spec.sections
        : [];
  if (new Set(segments.map((item) => item.id)).size !== segments.length) {
    throw new Error('Duplicate generation segment');
  }
  for (const item of segments) {
    if (
      item.knowledgeBlockIds.some(
        (id) => !context.knowledgeBlockIds.includes(id),
      )
    ) {
      throw new Error('Unknown generation provenance');
    }
  }
  if (
    spec.kind === 'assessment' &&
    (new Set(spec.assessmentIds).size !== spec.assessmentIds.length ||
      spec.assessmentIds.length !== context.assessmentIds.length ||
      spec.assessmentIds.some((id) => !context.assessmentIds.includes(id)))
  )
    throw new Error('Assessment coverage mismatch');
  return {
    spec,
    digest: semanticDigest(
      spec.schema,
      [context.knowledgeDigest, context.instructionDigest],
      spec,
    ),
    readyForRelease: false as const,
  };
}
