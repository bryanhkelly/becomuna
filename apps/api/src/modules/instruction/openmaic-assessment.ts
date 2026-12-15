import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { semanticDigest, sha256 } from '../../foundation/semantic-identity.js';
import { validateInstruction } from './production-spec.js';

/** Structural AiProvider contract; the composition root injects the provider. */
type CompletionProvider = {
  complete(input: {
    instructions: string;
    input: string;
    maxOutputTokens: number;
  }): Promise<{
    provider: string;
    model: string;
    reference: string;
    text: string;
  }>;
};

/** OpenMAIC assessment generation adapter (toolkit, replaceable).
 *
 * OpenMAIC types never leave this file. Input is a validated Becomuna draft
 * design; output is Becomuna instruction-spec assessment items validated by
 * `validateInstruction`. Every model call goes through the injected AiProvider.
 * Removal, breakage, version drift, repaired or truncated model output and
 * count mismatches produce explicit findings; nothing falls back silently.
 */
export const OPENMAIC_GENERATION_VERSION = '0.3.37';
const ADAPTER = 'openmaic-assessment/v1';

type OpenMaicGeneration = Pick<
  typeof import('@openmaic/generation'),
  'generateSceneContent'
>;
type SceneOutline = Parameters<OpenMaicGeneration['generateSceneContent']>[0];

export type GenerationModuleLoader = () => Promise<{
  module: OpenMaicGeneration;
  version: string;
}>;

async function loadOpenMaic() {
  const module = await import('@openmaic/generation');
  const entry = fileURLToPath(import.meta.resolve('@openmaic/generation'));
  const manifest = JSON.parse(
    await readFile(join(dirname(entry), '..', 'package.json'), 'utf8'),
  ) as { version?: unknown };
  return { module, version: String(manifest.version) };
}

type Knowledge = {
  digest: string;
  candidate: { blocks: readonly { id: string; text: string }[] };
};

export type AssessmentPlan = {
  objectiveIds: readonly string[];
  items: { min: number; target: number; max: number };
};

export type AdapterFinding = {
  code:
    | 'capability_unavailable'
    | 'version_mismatch'
    | 'provider_error'
    | 'invalid_model_output'
    | 'unsupported_input'
    | 'question_count_mismatch'
    | 'invalid_question'
    | 'instruction_validation_failed';
  objectiveId: string | null;
  detail: string;
};

type RequestEvidence = {
  objectiveId: string;
  promptDigest: string;
  responseDigest: string;
  provider: string;
  model: string;
  reference: string;
};

function allocate(plan: AssessmentPlan) {
  const { min, target, max } = plan.items;
  const count = plan.objectiveIds.length;
  if (
    count < 1 ||
    count > 20 ||
    new Set(plan.objectiveIds).size !== count ||
    ![min, target, max].every((n) => Number.isSafeInteger(n) && n > 0) ||
    min > target ||
    target > max ||
    max > 100 ||
    target < count
  ) {
    throw new Error('Invalid assessment plan');
  }
  return plan.objectiveIds.map((objectiveId, index) => ({
    objectiveId,
    questions: Math.floor(target / count) + (index < target % count ? 1 : 0),
  }));
}

/** Rejects anything the upstream JSON repair would silently fix. */
function strictQuestions(text: string): unknown[] | null {
  const body = text
    .trim()
    .replace(/^```(?:json)?\s*\n?/, '')
    .replace(/\n?```$/, '')
    .trim();
  try {
    const parsed: unknown = JSON.parse(body);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function nonEmpty(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() && value.length <= max
    ? value.trim()
    : null;
}

/** Maps one upstream question to a native single-choice assessment item. */
function mapQuestion(
  raw: unknown,
  objectiveId: string,
  knowledgeBlockIds: string[],
  index: number,
) {
  const question = record(raw);
  const options = Array.isArray(question?.['options'])
    ? (question['options'] as unknown[]).map(record)
    : [];
  const answer = question?.['answer'];
  const choices = options.map((option) => ({
    id: nonEmpty(option?.['value'], 1) ?? '',
    label: nonEmpty(option?.['label'], 2000) ?? '',
  }));
  const text = nonEmpty(question?.['question'], 4000);
  const rationale = nonEmpty(question?.['analysis'], 8000);
  if (
    !question ||
    question['type'] !== 'single' ||
    !text ||
    !rationale ||
    choices.length < 2 ||
    choices.length > 10 ||
    choices.some(({ id, label }) => !/^[A-Z]$/.test(id) || !label) ||
    new Set(choices.map(({ id }) => id)).size !== choices.length ||
    !Array.isArray(answer) ||
    answer.length !== 1 ||
    !choices.some(({ id }) => id === answer[0])
  ) {
    return null;
  }
  return {
    id: 'assess-' + objectiveId + '-' + (index + 1),
    objectiveIds: [objectiveId],
    knowledgeBlockIds,
    text,
    choices,
    correctChoiceId: String(answer[0]),
    rationale,
  };
}

export async function generateAssessmentWithOpenMaic(input: {
  knowledge: Knowledge;
  draft: unknown;
  plan: AssessmentPlan;
  provider: CompletionProvider;
  maxOutputTokens: number;
  load?: GenerationModuleLoader;
}) {
  const draft = validateInstruction(input.draft, input.knowledge);
  if (draft.spec.assessment.length) {
    throw new Error('Draft already contains assessment items');
  }
  if (
    !Number.isSafeInteger(input.maxOutputTokens) ||
    input.maxOutputTokens < 256 ||
    input.maxOutputTokens > 32_000
  ) {
    throw new Error('Invalid output bound');
  }
  const allocation = allocate(input.plan);
  const blocks = new Map(
    input.knowledge.candidate.blocks.map((block) => [block.id, block.text]),
  );
  const objectives = new Map(
    draft.spec.objectives.map((objective) => [objective.id, objective]),
  );
  const findings: AdapterFinding[] = [];
  const failed = (extra: AdapterFinding[] = []) => ({
    status: 'failed' as const,
    adapter: ADAPTER,
    findings: [...findings, ...extra],
  });
  let loaded: Awaited<ReturnType<GenerationModuleLoader>>;
  try {
    loaded = await (input.load ?? loadOpenMaic)();
  } catch (error) {
    return {
      status: 'unavailable' as const,
      adapter: ADAPTER,
      findings: [
        {
          code: 'capability_unavailable' as const,
          objectiveId: null,
          detail: error instanceof Error ? error.message : 'load failed',
        },
      ],
    };
  }
  if (loaded.version !== OPENMAIC_GENERATION_VERSION) {
    return {
      status: 'unavailable' as const,
      adapter: ADAPTER,
      findings: [
        {
          code: 'version_mismatch' as const,
          objectiveId: null,
          detail: loaded.version,
        },
      ],
    };
  }
  const evidence: RequestEvidence[] = [];
  const items: NonNullable<ReturnType<typeof mapQuestion>>[] = [];
  for (const { objectiveId, questions } of allocation) {
    const objective = objectives.get(objectiveId);
    // Assess only what the draft teaches, from the blocks that teach it.
    const knowledgeBlockIds = [
      ...new Set(
        draft.spec.instruction
          .filter((item) => item.objectiveIds.includes(objectiveId))
          .flatMap((item) => item.knowledgeBlockIds),
      ),
    ].sort();
    if (!objective || !knowledgeBlockIds.length) {
      throw new Error('Untaught assessment objective');
    }
    const outline: SceneOutline = {
      id: 'quiz-' + objectiveId,
      type: 'quiz',
      title: objective.statement,
      description:
        'Assess only the listed source statements; do not add facts.',
      keyPoints: knowledgeBlockIds.map((id) => blocks.get(id) ?? ''),
      teachingObjective: objective.statement,
      order: 1,
      quizConfig: {
        questionCount: questions,
        difficulty: 'medium',
        questionTypes: ['single'],
      },
    };
    const raw: unknown[] = [];
    let strictFailure = false;
    const aiCall = async (
      system: string,
      user: string,
      images?: Array<{ id: string; src: string }>,
    ) => {
      if (images?.length) {
        findings.push({
          code: 'unsupported_input',
          objectiveId,
          detail: 'images',
        });
        throw new Error('Images are not supported by this adapter');
      }
      const completion = await input.provider.complete({
        instructions: system,
        input: user,
        maxOutputTokens: input.maxOutputTokens,
      });
      evidence.push({
        objectiveId,
        promptDigest: sha256(system + '\u0000' + user),
        responseDigest: sha256(completion.text),
        provider: completion.provider,
        model: completion.model,
        reference: completion.reference,
      });
      const parsed = strictQuestions(completion.text);
      if (parsed) raw.push(...parsed);
      else strictFailure = true;
      return completion.text;
    };
    let content: unknown;
    try {
      content = await loaded.module.generateSceneContent(outline, aiCall, {
        onFailure: (failure) =>
          findings.push({
            code: 'invalid_model_output',
            objectiveId,
            detail: failure.code,
          }),
      });
    } catch (error) {
      const code =
        record(error)?.['code'] !== undefined
          ? String(record(error)?.['code'])
          : 'error';
      findings.push({ code: 'provider_error', objectiveId, detail: code });
      continue;
    }
    if (strictFailure) {
      findings.push({
        code: 'invalid_model_output',
        objectiveId,
        detail: 'not strict JSON',
      });
      continue;
    }
    if (!content) continue;
    // Map from the strictly parsed model output, not upstream normalization.
    if (raw.length !== questions) {
      findings.push({
        code: 'question_count_mismatch',
        objectiveId,
        detail: raw.length + ' of ' + questions,
      });
      continue;
    }
    raw.forEach((question, index) => {
      const item = mapQuestion(question, objectiveId, knowledgeBlockIds, index);
      if (item) items.push(item);
      else {
        findings.push({
          code: 'invalid_question',
          objectiveId,
          detail: String(index + 1),
        });
      }
    });
  }
  if (findings.length) return failed();
  const design = { ...draft.spec, assessment: items };
  let instruction: ReturnType<typeof validateInstruction>;
  try {
    instruction = validateInstruction(design, input.knowledge);
  } catch (error) {
    return failed([
      {
        code: 'instruction_validation_failed',
        objectiveId: null,
        detail: error instanceof Error ? error.message : 'invalid',
      },
    ]);
  }
  const content = {
    adapter: ADAPTER,
    engine: { name: 'openmaic-generation', version: loaded.version },
    draftDigest: draft.digest,
    instructionDigest: instruction.digest,
    plan: {
      objectiveIds: [...input.plan.objectiveIds],
      items: { ...input.plan.items },
    },
    requests: evidence,
  };
  return {
    status: 'generated' as const,
    design,
    instruction,
    evidence: {
      ...content,
      digest: semanticDigest('generation-evidence/v1', [draft.digest], content),
    },
    findings: [] as AdapterFinding[],
  };
}
