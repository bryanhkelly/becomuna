import { speechProfile } from '../src/foundation/speech-profile.js';
import { extractPlainText } from '../src/modules/content-intelligence/extraction.js';
import { normalizeExtraction } from '../src/modules/content-intelligence/normalization.js';
import { validateKnowledge } from '../src/modules/content-intelligence/knowledge.js';
import { validateInstruction } from '../src/modules/instruction/production-spec.js';
import { validateGenerationSpec } from '../src/modules/instruction/generation-spec.js';

/** Authored synthetic educational example; no third-party source or external calls. */
export function buildSyntheticLesson() {
  const sentence =
    'In this example, a practice exercise is not a graded assessment.';
  const raw = '# Practice and assessment\n' + sentence;
  const extraction = extractPlainText(new TextEncoder().encode(raw));
  const normalized = normalizeExtraction(extraction);
  const locator = {
    sourceDigest: extraction.sourceDigest,
    extractionDigest: extraction.digest,
    path: 'Practice and assessment',
    start: raw.indexOf(sentence),
    end: raw.length,
  };
  const knowledge = validateKnowledge(
    extraction,
    {
      schema: 'knowledge/v1',
      extractionDigest: extraction.digest,
      normalizationDigest: normalized.digest,
      profile: 'preserve',
      blocks: [
        {
          id: 'claim-1',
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
          statement: 'Practice is graded in this example.',
          sources: [locator],
        },
        {
          id: 'qualification',
          kind: 'required_qualification',
          statement: 'The claim applies to this example.',
          sources: [locator],
        },
      ],
    },
    {
      organizationId: 'synthetic-org',
      now: 1000,
      grant: {
        grantId: 'synthetic-local-only',
        revision: '1',
        organizationId: 'synthetic-org',
        sourceDigest: extraction.sourceDigest,
        status: 'active',
        expiresAt: 2000,
        maximumProfile: 'preserve',
        purposes: ['local_production'],
        destinations: [],
      },
    },
  );
  const coverage = {
    objectiveIds: ['objective-1'],
    knowledgeBlockIds: ['claim-1'],
  };
  const instruction = validateInstruction(
    {
      schema: 'instruction-spec/v1',
      knowledgeDigest: knowledge.digest,
      audience: 'Adult learners',
      objectives: [
        { id: 'objective-1', statement: 'Distinguish practice from grading.' },
      ],
      instruction: [{ ...coverage, id: 'instruction-1', text: sentence }],
      practice: [
        {
          ...coverage,
          id: 'practice-1',
          text: 'Identify whether practice is graded.',
        },
      ],
      assessment: [
        {
          ...coverage,
          id: 'assessment-1',
          text: 'In this example, is a practice exercise a graded assessment?',
          choices: [
            { id: 'yes', label: 'Yes' },
            { id: 'no', label: 'No' },
          ],
          correctChoiceId: 'no',
          rationale: sentence,
        },
      ],
    },
    knowledge,
  );
  const context = {
    instructionDigest: instruction.digest,
    knowledgeDigest: knowledge.digest,
    knowledgeBlockIds: ['claim-1'],
    assessmentIds: ['assessment-1'],
  };
  const common = {
    schema: 'generation-spec/v1',
    instructionDigest: instruction.digest,
    knowledgeDigest: knowledge.digest,
    taskRevision: 'synthetic-task/v1',
  };
  const segment = {
    id: 'segment-1',
    text: sentence,
    knowledgeBlockIds: ['claim-1'],
  };
  const generation = [
    {
      ...common,
      kind: 'speech',
      control: 'exact_text',
      language: 'en-US',
      attribution: 'Synthetic educational fixture',
      outputProfile: speechProfile,
      segments: [segment],
    },
    {
      ...common,
      kind: 'study_guide',
      outputProfile: 'semantic-reading/v1',
      sections: [segment],
    },
    {
      ...common,
      kind: 'assessment',
      outputProfile: 'native-assessment-candidate/v1',
      assessmentIds: ['assessment-1'],
    },
    {
      ...common,
      kind: 'feedback',
      outputProfile: 'native-feedback-candidate/v1',
      privacy: 'non_sensitive',
      optional: true,
      question: 'How useful was this lesson?',
      choices: ['Not useful', 'Somewhat useful', 'Very useful'],
    },
  ].map((spec) => validateGenerationSpec(spec, context));
  return {
    extraction,
    normalized,
    knowledge,
    instruction,
    generation,
    context,
    readyForRelease: false as const,
  };
}
