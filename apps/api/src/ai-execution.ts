import { z } from 'zod';
import { launchIntelligenceJob } from './launch-ai-job.js';
import type { Database } from './foundation/database.js';
import { semanticDigest } from './foundation/semantic-identity.js';
import {
  assertExtractionIdentity,
  resolveLocator,
  type Extraction,
  type Locator,
} from './modules/content-intelligence/extraction.js';
import {
  knowledgeSchema,
  rightsSchema,
} from './modules/content-intelligence/knowledge.js';
import { readGenerationProviderProjection } from './modules/ai/durable-generation-dispatch-repository.js';
import {
  prepareKnowledgeTask,
  validateKnowledgeTaskOutput,
} from './modules/content-intelligence/knowledge-task.js';
import {
  prepareInstructionTask,
  validateInstructionTaskOutput,
} from './modules/instruction/instruction-task.js';
import {
  defineAiJob,
  createAiJobRegistry,
  type AiJobRegistry,
} from './modules/ai/job-registry.js';
import {
  executeAiJob,
  type AiJobExecutionEnvironment,
  type AiJobResult,
} from './modules/ai/job-gateway.js';
import type { VerifiedAiJobAuthority } from './modules/ai/job-contracts.js';
import type { AiProvider } from './modules/ai/provider.js';
import {
  createAiProviderAdapter,
  createAiProviderRegistry,
  type AiProviderRegistration,
  type AiProviderRegistry,
} from './modules/ai/provider-registry.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const locator = z.strictObject({
  sourceDigest: digest,
  extractionDigest: digest,
  path: z.string().min(1).max(16_000),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
});
const extraction = z.custom<Extraction>((value) => {
  try {
    assertExtractionIdentity(value as Extraction);
    return true;
  } catch {
    return false;
  }
});
const knowledgeJobInput = z
  .strictObject({
    extraction,
    chunk: locator,
    profile: z.enum(['preserve', 'explain', 'enrich', 'extend']),
  })
  .superRefine((value, context) => {
    try {
      resolveLocator(value.extraction, value.chunk);
    } catch {
      context.addIssue({ code: 'custom', message: 'Invalid source locator' });
    }
  });

const knowledgeAuthoritySchema = z.strictObject({
  grant: rightsSchema,
  organizationId: z.string().min(1).max(256),
  now: z.number().int().nonnegative(),
  resolvedEvidence: z
    .custom<ReadonlySet<string>>((value) => value instanceof Set)
    .optional(),
});

type Knowledge = {
  digest: string;
  candidate: z.infer<typeof knowledgeSchema>;
};
const knowledge = z.custom<Knowledge>((value) => {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = knowledgeSchema.safeParse(
    (value as { candidate?: unknown }).candidate,
  );
  if (!candidate.success) return false;
  const identity = semanticDigest(
    candidate.data.schema,
    [candidate.data.extractionDigest, candidate.data.normalizationDigest],
    candidate.data,
  );
  return (value as { digest?: unknown }).digest === identity;
});
const instructionJobInput = z.strictObject({
  knowledge,
  audience: z.string().trim().min(1).max(2000),
});

const sharedRequirements = {
  capability: 'text.generate',
  executionMode: 'synchronous',
  maximumOutputTokens: 4000,
  minimumContextCharacters: 16_000,
} as const;

function definitionDigest(
  type: string,
  version: string,
  ownerDomain: string,
  outputProfile: string,
) {
  return semanticDigest('ai-job-definition/v1', [], {
    type,
    version,
    ownerDomain,
    requirements: { ...sharedRequirements, outputProfile },
    lane: 'standard',
    requiredPermission: 'execute_generation_provider',
    correctionPolicy: { maximumAttempts: 0 },
  });
}

export function createCanonicalAiJobRegistry(): AiJobRegistry {
  return createAiJobRegistry([
    launchIntelligenceJob,
    defineAiJob({
      type: 'knowledge.enrichment',
      version: 'v1',
      ownerDomain: 'content-intelligence',
      definitionDigest: definitionDigest(
        'knowledge.enrichment',
        'v1',
        'content-intelligence',
        'knowledge/v1',
      ),
      inputSchema: knowledgeJobInput,
      requirements: { ...sharedRequirements, outputProfile: 'knowledge/v1' },
      lane: 'standard',
      requiredPermission: 'execute_generation_provider',
      correctionPolicy: { maximumAttempts: 0 },
      prepare(input, context) {
        const domain = knowledgeAuthoritySchema.parse(context.authority.domain);
        if (domain.organizationId !== context.authority.organizationId)
          throw new Error('Knowledge authority tenant mismatch');
        const taskAuthority = {
          grant: domain.grant,
          organizationId: domain.organizationId,
          now: domain.now,
          ...(domain.resolvedEvidence
            ? { resolvedEvidence: domain.resolvedEvidence }
            : {}),
        };
        const task = prepareKnowledgeTask(
          input.extraction,
          input.chunk,
          input.profile,
          taskAuthority,
          {
            purpose: 'external_generation',
            destination: context.destination,
          },
        );
        return {
          request: task.request,
          requestDigest: task.taskDigest,
          validate: (text) =>
            validateKnowledgeTaskOutput(
              input.extraction,
              task,
              text,
              taskAuthority,
            ),
        };
      },
    }),
    defineAiJob({
      type: 'instruction.design',
      version: 'v1',
      ownerDomain: 'instruction',
      definitionDigest: definitionDigest(
        'instruction.design',
        'v1',
        'instruction',
        'instruction-spec/v1',
      ),
      inputSchema: instructionJobInput,
      requirements: {
        ...sharedRequirements,
        // Lesson design carries authored items and block cautions.
        maximumOutputTokens: 12_000,
        minimumContextCharacters: 64_000,
        outputProfile: 'instruction-spec/v1',
      },
      lane: 'standard',
      requiredPermission: 'execute_generation_provider',
      correctionPolicy: { maximumAttempts: 0 },
      prepare(input) {
        const task = prepareInstructionTask(input.knowledge, input.audience);
        return {
          request: task.request,
          requestDigest: task.digest,
          validate: (text) =>
            validateInstructionTaskOutput(task, input.knowledge, text),
        };
      },
    }),
  ]);
}

export function createCanonicalTextProviderRegistry(
  inputs: readonly {
    provider: AiProvider;
    connectionId: string;
    accountId: string;
    model: string;
    acceptedActualModels?: readonly string[];
    configurationRevision: string;
    organizationIds: readonly string[] | '*';
    regions: readonly string[];
    destination: string;
    active: boolean;
    healthy: boolean;
    credentialsConfigured: boolean;
    preference: number;
  }[],
): AiProviderRegistry {
  return createAiProviderRegistry(
    inputs.map((input): AiProviderRegistration => {
      if (input.provider.name !== 'gloo' && input.provider.name !== 'openai')
        throw new Error('Unsupported canonical text provider');
      return {
        providerId: input.provider.name,
        connectionId: input.connectionId,
        accountId: input.accountId,
        model: input.model,
        acceptedActualModels: input.acceptedActualModels ?? [input.model],
        adapterVersion: input.provider.name + '-responses/v1',
        configurationRevision: input.configurationRevision,
        endpoint:
          input.provider.name === 'gloo'
            ? 'https://platform.ai.gloo.com/ai/v2/guarded/responses'
            : 'https://api.openai.com/v1/responses',
        destination: input.destination,
        regions: input.regions,
        organizationIds: input.organizationIds,
        platformApproved: true,
        active: input.active,
        healthy: input.healthy,
        credentialsConfigured: input.credentialsConfigured,
        capabilities: [
          {
            capability: 'text.generate',
            outputProfiles: ['knowledge/v1', 'instruction-spec/v1'],
            executionModes: ['synchronous'],
            maximumOutputTokens: 12_000,
            maximumContextCharacters: 128_000,
          },
        ],
        preference: input.preference,
        adapter: createAiProviderAdapter(input.provider),
      };
    }),
  );
}

export async function createDurableCanonicalTextProviderRegistry(
  database: Database,
  principal: {
    actorId: string;
    sessionId: string;
    tokenDigest: string;
    organizationId: string;
  },
  providers: readonly AiProvider[],
): Promise<AiProviderRegistry> {
  const projection = await readGenerationProviderProjection(
    database,
    principal,
  );
  return createAiProviderRegistry(
    projection.map((row): AiProviderRegistration => {
      const provider = providers.find(
        (candidate) => candidate.name === row.provider_id,
      );
      const expectedAdapter = row.provider_id + '-responses/v1';
      if (!provider || row.adapter_version !== expectedAdapter) {
        throw new Error('Canonical provider adapter projection mismatch');
      }
      return {
        providerId: row.provider_id,
        providerModelId: row.provider_model_id,
        connectionId: row.connection_id,
        accountId: row.account_key,
        model: row.requested_model,
        acceptedActualModels: row.accepted_actual_models,
        adapterVersion: row.adapter_version,
        configurationRevision: row.configuration_revision,
        priceRevision: row.price_revision,
        generationPolicyRevision: row.policy_revision,
        endpoint:
          row.provider_id === 'gloo'
            ? 'https://platform.ai.gloo.com/ai/v2/guarded/responses'
            : 'https://api.openai.com/v1/responses',
        destination: row.destination,
        regions: row.regions,
        organizationIds: [principal.organizationId],
        platformApproved: row.platform_approved,
        active: row.active,
        healthy: row.healthy,
        credentialsConfigured: row.credentials_configured,
        capabilities: [
          {
            capability: 'text.generate',
            outputProfiles: row.output_profiles,
            executionModes: row.execution_modes,
            maximumOutputTokens: row.maximum_output_tokens,
            maximumContextCharacters: row.maximum_context_characters,
          },
        ],
        preference: row.preference,
        adapter: createAiProviderAdapter(provider),
      };
    }),
  );
}

export async function executeKnowledgeEnrichment(
  environment: AiJobExecutionEnvironment,
  input: {
    extraction: Extraction;
    chunk: Locator;
    profile: 'preserve' | 'explain' | 'enrich' | 'extend';
    idempotencyKey: string;
    qualityPreference?: 'quality' | 'balanced' | 'latency';
  },
  authority: Readonly<VerifiedAiJobAuthority>,
): Promise<AiJobResult<ReturnType<typeof validateKnowledgeTaskOutput>>> {
  return executeAiJob(
    environment,
    {
      type: 'knowledge.enrichment',
      version: 'v1',
      input: {
        extraction: input.extraction,
        chunk: input.chunk,
        profile: input.profile,
      },
      idempotencyKey: input.idempotencyKey,
      ...(input.qualityPreference
        ? { qualityPreference: input.qualityPreference }
        : {}),
    },
    authority,
  );
}

export async function executeInstructionDesign(
  environment: AiJobExecutionEnvironment,
  input: {
    knowledge: Knowledge;
    audience: string;
    idempotencyKey: string;
    qualityPreference?: 'quality' | 'balanced' | 'latency';
  },
  authority: Readonly<VerifiedAiJobAuthority>,
): Promise<AiJobResult<ReturnType<typeof validateInstructionTaskOutput>>> {
  return executeAiJob(
    environment,
    {
      type: 'instruction.design',
      version: 'v1',
      input: { knowledge: input.knowledge, audience: input.audience },
      idempotencyKey: input.idempotencyKey,
      ...(input.qualityPreference
        ? { qualityPreference: input.qualityPreference }
        : {}),
    },
    authority,
  );
}
