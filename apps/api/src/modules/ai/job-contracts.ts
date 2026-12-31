import { z } from 'zod';

export const aiJobTypeSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/);
export const aiJobVersionSchema = z.string().regex(/^v[1-9][0-9]*$/);
export const aiExecutionLaneSchema = z.enum([
  'interactive',
  'immediate',
  'standard',
  'background',
  'batch',
  'media',
  'restricted',
  'evaluation',
]);
export const aiExecutionModeSchema = z.enum([
  'synchronous',
  'asynchronous',
  'streaming',
]);

export type AiExecutionLane = z.infer<typeof aiExecutionLaneSchema>;
export type AiExecutionMode = z.infer<typeof aiExecutionModeSchema>;

export interface AiJobDurableAuthority {
  sessionId: string;
  tokenDigest: string;
  budgetId: string;
  sourceAssetId: string;
  sourceDigest: string;
  rightsGrantId: string;
  reservedMicros: number;
  organizationConcurrencyLimit: number;
  organizationBacklogLimit: number;
  parentRunId?: string;
  priority?: number;
  deadlineAt?: string;
  dependencies?: readonly {
    runId: string;
    requiredOutputDigest: string;
  }[];
}

/** Internal trusted context. HTTP callers cannot supply this object directly. */
export interface VerifiedAiJobAuthority {
  actorId: string;
  /** Null for a person's own work outside any organization, if the job allows. */
  organizationId: string | null;
  representedSubjectId?: string;
  purpose: 'external_generation';
  permissions: readonly string[];
  allowedDestinations: readonly string[];
  approvedRegions: readonly string[];
  allowedProviders?: readonly string[];
  grantRevision: string;
  expiresAt: number;
  now: number;
  /** Trusted persistence references; never forwarded to an adapter. */
  durable?: AiJobDurableAuthority;
  /** Opaque domain-owned rights context; never sent to an adapter. */
  domain: unknown;
}

export const aiJobSubmissionSchema = z.strictObject({
  type: aiJobTypeSchema,
  version: aiJobVersionSchema,
  input: z.unknown(),
  idempotencyKey: z.string().min(1).max(128),
  qualityPreference: z.enum(['quality', 'balanced', 'latency']).optional(),
});

export type AiJobSubmission = z.infer<typeof aiJobSubmissionSchema>;

export type AiJobErrorCode =
  | 'untrusted_provider_override'
  | 'invalid_submission'
  | 'unknown_job'
  | 'invalid_job_input'
  | 'authority_expired'
  | 'authority_denied'
  | 'job_preparation_denied'
  | 'no_eligible_provider'
  | 'route_configuration_mismatch'
  | 'provider_identity_mismatch'
  | 'model_mismatch'
  | 'output_validation_failed'
  | 'reroute_unauthorized'
  | 'uncertain_prior_execution'
  | 'incompatible_reroute';

export class AiJobError extends Error {
  constructor(
    readonly code: AiJobErrorCode,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super('AI job: ' + code);
    this.name = 'AiJobError';
  }
}

const overrideKeys = [
  'provider',
  'providerId',
  'model',
  'modelId',
  'connectionId',
  'adapter',
  'apiKey',
  'credential',
  'endpoint',
  'tools',
  'toolGrants',
] as const;

/** Reject caller-supplied privileges before schema validation, routing or spend. */
export function parseAiJobSubmission(input: unknown): AiJobSubmission {
  if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
    const record = input as Record<string, unknown>;
    const found = overrideKeys.find((key) => Object.hasOwn(record, key));
    if (found)
      throw new AiJobError('untrusted_provider_override', { field: found });
  }
  const parsed = aiJobSubmissionSchema.safeParse(input);
  if (!parsed.success) throw new AiJobError('invalid_submission');
  return parsed.data;
}

export function assertVerifiedAuthority(
  authority: Readonly<VerifiedAiJobAuthority>,
  requiredPermission: string,
  allowsNoOrganization = false,
): void {
  if (
    authority.organizationId === null &&
    (!allowsNoOrganization || authority.durable)
  )
    throw new AiJobError('authority_denied');
  const identifiers = [authority.actorId];
  if (authority.organizationId !== null)
    identifiers.push(authority.organizationId);
  if (
    identifiers.some((value) => !value.trim() || value.length > 256) ||
    (authority.representedSubjectId !== undefined &&
      !authority.representedSubjectId.trim()) ||
    authority.purpose !== 'external_generation' ||
    !authority.grantRevision.trim() ||
    !Number.isSafeInteger(authority.now) ||
    !Number.isSafeInteger(authority.expiresAt) ||
    authority.expiresAt <= authority.now
  ) {
    throw new AiJobError(
      Number.isSafeInteger(authority.expiresAt) &&
        authority.expiresAt <= authority.now
        ? 'authority_expired'
        : 'authority_denied',
    );
  }
  if (
    !authority.permissions.includes(requiredPermission) ||
    new Set(authority.allowedDestinations).size !==
      authority.allowedDestinations.length ||
    new Set(authority.approvedRegions).size !== authority.approvedRegions.length
  ) {
    throw new AiJobError('authority_denied');
  }
}
