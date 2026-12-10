import { renderPrivateTextCandidate } from '../src/modules/instruction/text-candidate.js';
import { buildSyntheticLesson } from './knowledge-to-product-fixture.js';

// Reproducible local evidence. This is a candidate specification, not a released lesson.
const lesson = buildSyntheticLesson();
process.stdout.write(
  JSON.stringify(
    {
      schema: 'synthetic-lesson-evidence/v1',
      sourceDigest: lesson.extraction.sourceDigest,
      extraction: lesson.extraction,
      normalized: lesson.normalized,
      knowledge: lesson.knowledge,
      instruction: lesson.instruction,
      generation: lesson.generation,
      textArtifacts: lesson.generation.flatMap(({ spec, digest }) =>
        spec.kind === 'speech' || spec.kind === 'study_guide'
          ? [renderPrivateTextCandidate(spec, digest)]
          : [],
      ),
      externalCalls: 0,
      readyForRelease: false,
    },
    null,
    2,
  ) + '\n',
);
