import type { AiProvider } from './modules/ai/provider.js';
import {
  assertIssueRegister,
  settleIssues,
  type IssueDecision,
  type SourceIssue,
} from './modules/content-intelligence/issue-register.js';
import type { assembleLocalKnowledgePackage } from './modules/content-intelligence/knowledge-package.js';
import { requireRights } from './modules/content-intelligence/knowledge.js';
import {
  prepareInstructionTask,
  validateInstructionTaskOutput,
  type AuthoredInstruction,
} from './modules/instruction/instruction-task.js';

type KnowledgePackage = ReturnType<typeof assembleLocalKnowledgePackage>;

/** The issues that apply to a lesson built from these blocks. Rights belong to
 * the whole source, so they apply even when the notice itself is not used. */
export function assessLessonIssues(
  knowledge: KnowledgePackage,
  blockIds: readonly string[],
  decisions: readonly IssueDecision[] = [],
) {
  const { issues: register, manifest } = knowledge;
  assertIssueRegister(
    register,
    manifest.sources.map(({ extractionDigest }) => extractionDigest),
    manifest.issueRegisterDigest,
  );
  const used = new Set(blockIds);
  const blocks = knowledge.candidate.blocks.filter(({ id }) => used.has(id));
  if (!used.size || blocks.length !== used.size) {
    throw new Error('Unknown lesson block');
  }
  const digests = new Set(
    blocks.flatMap((block) =>
      block.sources.map(({ sourceDigest }) => sourceDigest),
    ),
  );
  const evidence = new Set(blocks.flatMap((block) => block.evidenceDigests));
  for (const item of knowledge.evidence) {
    if (evidence.has(item.digest)) digests.add(item.locator.sourceDigest);
  }
  const sources = manifest.sources.filter(({ sourceDigest }) =>
    digests.has(sourceDigest),
  );
  const assets = new Set(sources.map(({ assetId }) => assetId));
  const inherited = new Set(
    knowledge.blockIssues
      .filter(({ blockId }) => used.has(blockId))
      .flatMap(({ issueIds }) => issueIds),
  );
  const applies = (issue: SourceIssue) =>
    inherited.has(issue.id) ||
    ((issue.tags.includes('rights') ||
      issue.effect === 'preserve' ||
      !issue.passages.length) &&
      issue.assetIds.some((assetId) => assets.has(assetId)));
  const applicable = new Set(
    register.issues.filter(applies).map(({ id }) => id),
  );
  const settled = settleIssues(register, decisions);
  const only = (ids: readonly string[]) =>
    ids.filter((id) => applicable.has(id));
  return {
    sources,
    open: only(settled.open),
    blocksExternalUse: only(settled.blocksExternalUse),
    blocksRelease: only(settled.blocksRelease),
    /** Passages every learner version must carry unaltered. */
    preserve: only(settled.preserve),
    releaseAuthorized: false as const,
  };
}

/** Necessary, not sufficient: native approval still decides release. */
export function requireReleaseIssuesSettled(
  ...input: Parameters<typeof assessLessonIssues>
) {
  const { blocksRelease } = assessLessonIssues(...input);
  if (blocksRelease.length) {
    throw new Error('Open issues block release: ' + blocksRelease.length);
  }
}

/** One bounded design request for one lesson. Open rights issues and missing
 * provider permission stop it before any source text leaves. No retry, no
 * alternate provider and no release. Spending admission and the authenticity
 * of grants and decisions belong to the calling domain. */
export async function designLesson(
  knowledge: KnowledgePackage,
  lesson: {
    audience: string;
    blockIds: readonly string[];
    authored?: AuthoredInstruction;
  },
  authority: {
    organizationId: string;
    now: number;
    grants: readonly { sourceDigest: string }[];
    decisions?: readonly IssueDecision[];
  },
  provider: AiProvider,
) {
  const issues = assessLessonIssues(
    knowledge,
    lesson.blockIds,
    authority.decisions,
  );
  if (issues.blocksExternalUse.length) {
    throw new Error(
      'Open issues block external use: ' + issues.blocksExternalUse.length,
    );
  }
  if (knowledge.manifest.organizationId !== authority.organizationId) {
    throw new Error('Knowledge package organization mismatch');
  }
  for (const source of issues.sources) {
    requireRights(
      authority.grants.find(
        ({ sourceDigest }) => sourceDigest === source.sourceDigest,
      ),
      {
        organizationId: authority.organizationId,
        now: authority.now,
        sourceDigest: source.sourceDigest,
        profile:
          source.role === 'primary' ? knowledge.manifest.profile : 'preserve',
        purpose: 'external_generation',
        destination: provider.name,
      },
    );
  }
  const open = new Map(
    knowledge.issues.issues
      .filter(({ id }) => issues.open.includes(id))
      .map((issue) => [issue.id, issue]),
  );
  const cautions = new Map(
    knowledge.blockIssues.map(({ blockId, issueIds }) => [
      blockId,
      [
        ...new Set(
          issueIds.flatMap((id) => {
            const issue = open.get(id);
            return issue ? [issue.summary] : [];
          }),
        ),
      ],
    ]),
  );
  const task = prepareInstructionTask(knowledge, lesson.audience, {
    blockIds: lesson.blockIds,
    cautions,
    ...(lesson.authored ? { authored: lesson.authored } : {}),
  });
  const completion = await provider.complete(task.request);
  const instruction = validateInstructionTaskOutput(
    task,
    knowledge,
    completion.text,
  );
  return {
    instruction,
    taskDigest: task.digest,
    generatedBy: {
      provider: completion.provider,
      model: completion.model,
      reference: completion.reference,
    },
    issues,
    semanticReviewRequired: true as const,
    readyForRelease: false as const,
  };
}
