import { semanticDigest, sha256 } from './foundation/semantic-identity.js';
import { inspectSpeechWave } from './modules/ai/speech-provider.js';
import type { assembleLocalKnowledgePackage } from './modules/content-intelligence/knowledge-package.js';
import { validateInstruction } from './modules/instruction/production-spec.js';
import {
  compileProductionCandidate,
  evaluateMeasuredRange,
  evaluateStudyGuide,
} from './modules/instruction/production-requirements.js';
import { renderPrivateTextCandidate } from './modules/instruction/text-candidate.js';

type KnowledgePackage = ReturnType<typeof assembleLocalKnowledgePackage>;

/** Composition root for the first private audio-first lesson slice.
 * Input design is explicitly supplied by the trusted author or validated
 * AiProvider workflow. No implied model call, native publication or release.
 */
export function producePrivateLessonCandidate(
  knowledge: KnowledgePackage,
  design: unknown,
  requirements: readonly unknown[],
) {
  const instruction = validateInstruction(design, knowledge);
  const compiled = requirements.map((requirement) =>
    compileProductionCandidate(
      requirement,
      instruction,
      knowledge.candidate.blocks.map(({ id }) => id),
    ),
  );
  const guide = compiled.find(
    ({ candidate }) => candidate.spec.kind === 'study_guide',
  );
  const speech = compiled.find(
    ({ candidate }) => candidate.spec.kind === 'speech',
  );
  const assessment = compiled.find(
    ({ candidate }) => candidate.spec.kind === 'assessment',
  );
  if (!guide || !speech || !assessment || compiled.length !== 3) {
    throw new Error('Incomplete required lesson assets');
  }
  const guideArtifact = renderPrivateTextCandidate(
    guide.candidate.spec,
    guide.candidate.digest,
  );
  const intendedTranscript = renderPrivateTextCandidate(
    speech.candidate.spec,
    speech.candidate.digest,
  );
  const assessmentContent = {
    instructionDigest: instruction.digest,
    items: instruction.spec.assessment,
  };
  const assessmentDigest = semanticDigest(
    'private-assessment-candidate/v1',
    [instruction.digest],
    assessmentContent,
  );
  const metrics = [
    evaluateStudyGuide(guide, guideArtifact),
    evaluateMeasuredRange(
      assessment,
      assessmentContent.items.length,
      assessmentDigest,
    ),
  ];
  return {
    packageDigest: knowledge.digest,
    instruction,
    compiled,
    guideArtifact,
    intendedTranscript,
    assessment: { ...assessmentContent, digest: assessmentDigest },
    metrics,
    missingRequiredAssets: ['actual_narration', 'verified_actual_transcript'],
    semanticReviewRequired: true as const,
    readyForRelease: false as const,
  };
}

/** Inspect actual per-segment WAV bytes with the established media profile.
 * An intended transcript is never treated as evidence of spoken words.
 */
export function evaluateNarrationCandidate(
  compiled: ReturnType<typeof compileProductionCandidate>,
  segments: readonly { id: string; bytes: Buffer }[],
) {
  const spec = compiled.candidate.spec;
  if (
    spec.kind !== 'speech' ||
    segments.length !== spec.segments.length ||
    segments.some((item, index) => item.id !== spec.segments[index]?.id)
  ) {
    throw new Error('Narration segment coverage mismatch');
  }
  const measured = segments.map(({ id, bytes }) => ({
    id,
    digest: sha256(bytes),
    durationMs: inspectSpeechWave(bytes),
  }));
  const artifactDigest = semanticDigest(
    'private-narration-manifest/v1',
    [compiled.candidate.digest],
    { segments: measured },
  );
  return {
    measured,
    evaluation: evaluateMeasuredRange(
      compiled,
      Math.round(measured.reduce((sum, item) => sum + item.durationMs, 0)),
      artifactDigest,
    ),
    actualTranscriptVerified: false as const,
    readyForRelease: false as const,
  };
}
