import { z } from 'zod';
import { semanticDigest, sha256 } from './foundation/semantic-identity.js';
import {
  requireRights,
  rightsSchema,
} from './modules/content-intelligence/knowledge.js';
import { defineAiJob } from './modules/ai/job-registry.js';
import {
  prepareLaunchIntelligenceTask,
  validateLaunchIntelligenceOutput,
  type LaunchIntelligenceContext,
} from './modules/launch/intelligence-task.js';
import {
  workstreamKeys,
  type BriefField,
} from './modules/launch/workspace-contracts.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const inputSchema = z.strictObject({
  launchId: z.uuid(),
  workstream: z.enum(workstreamKeys),
  baseBriefRevision: z.number().int().nonnegative(),
  taskDigest: digest,
});

// Domain context is supplied by an authorized server-side resolver, not the
// HTTP submission. V1 deliberately admits one retained source with a native
// asset and rights grant; mixed-source egress needs shared multi-source authority.
const domainSchema = z.strictObject({
  organizationId: z.uuid(),
  actorId: z.uuid(),
  operationId: z.uuid(),
  siteId: z.uuid(),
  grantRevision: z.string().min(1),
  destinations: z.array(z.string().min(1)).min(1),
  source: z.strictObject({
    inputId: z.uuid(),
    assetId: z.uuid(),
    text: z.string().min(1).max(50000),
    digest,
    grant: rightsSchema,
  }),
  context: z.strictObject({
    launchId: z.uuid(),
    workstream: z.enum(workstreamKeys),
    baseBriefRevision: z.number().int().nonnegative(),
    fields: z.record(
      z.string(),
      z.custom<BriefField>((value) => {
        if (typeof value !== 'object' || value === null) return false;
        const state = (value as { state?: unknown }).state;
        return (
          state === 'known' || state === 'unknown' || state === 'conflicted'
        );
      }),
    ),
    decidedPaths: z.array(z.string()).max(60),
    intent: z.string().min(1).max(4000),
    passages: z
      .array(
        z.strictObject({
          inputId: z.uuid(),
          start: z.number().int().nonnegative(),
          text: z.string().min(1).max(12000),
        }),
      )
      .min(1)
      .max(20),
  }),
});

const requirements = {
  capability: 'text.generate',
  outputProfile: 'launch-intelligence-proposal/v1',
  executionMode: 'synchronous',
  maximumOutputTokens: 4000,
  minimumContextCharacters: 32000,
} as const;

const identity = {
  type: 'launch.proposal',
  version: 'v1',
  ownerDomain: 'launch',
  requirements,
  lane: 'standard',
  requiredPermission: 'execute_generation_provider',
  correctionPolicy: { maximumAttempts: 0 },
} as const;

export function launchIntelligenceSubmission(
  context: LaunchIntelligenceContext,
) {
  const task = prepareLaunchIntelligenceTask(context);
  return {
    launchId: context.launchId,
    workstream: context.workstream,
    baseBriefRevision: context.baseBriefRevision,
    taskDigest: task.taskDigest,
  };
}

export const launchIntelligenceJob = defineAiJob({
  ...identity,
  definitionDigest: semanticDigest('ai-job-definition/v1', [], identity),
  inputSchema,
  prepare(input, { authority, destination }) {
    const domain = domainSchema.parse(authority.domain);
    const durable = authority.durable;
    if (
      !durable ||
      domain.organizationId !== authority.organizationId ||
      domain.actorId !== authority.actorId ||
      domain.grantRevision !== authority.grantRevision ||
      !domain.destinations.includes(destination) ||
      domain.source.assetId !== durable.sourceAssetId ||
      domain.source.digest !== durable.sourceDigest ||
      domain.source.digest !== sha256(domain.source.text) ||
      domain.source.grant.grantId !== durable.rightsGrantId ||
      domain.source.grant.revision !== authority.grantRevision ||
      domain.context.launchId !== input.launchId ||
      domain.context.workstream !== input.workstream ||
      domain.context.baseBriefRevision !== input.baseBriefRevision
    ) {
      throw new Error('Launch generation authority mismatch');
    }
    requireRights(domain.source.grant, {
      organizationId: domain.organizationId,
      sourceDigest: domain.source.digest,
      profile: 'enrich',
      purpose: 'external_generation',
      now: authority.now,
      destination,
    });
    const characters = [...domain.source.text];
    for (const passage of domain.context.passages) {
      if (
        passage.inputId !== domain.source.inputId ||
        passage.start + [...passage.text].length > characters.length ||
        characters
          .slice(passage.start, passage.start + [...passage.text].length)
          .join('') !== passage.text
      ) {
        throw new Error('Launch source passage mismatch');
      }
    }
    const task = prepareLaunchIntelligenceTask(domain.context);
    if (task.taskDigest !== input.taskDigest) {
      throw new Error('Launch generation snapshot mismatch');
    }
    return {
      request: task.request,
      requestDigest: task.taskDigest,
      validate: (text) => validateLaunchIntelligenceOutput(task, text),
    };
  },
});
