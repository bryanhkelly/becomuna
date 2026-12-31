import {
  semanticDigest,
  sha256,
  type Json,
} from '../../foundation/semantic-identity.js';
import type {
  VerifiedAiJobAuthority,
  AiJobSubmission,
} from './job-contracts.js';
import type { AiJobDefinition, AiPreparedJob } from './job-registry.js';
import type { AiRouteDecision } from './routing.js';

export interface DurableGenerationAdmission {
  actorId: string;
  sessionId: string;
  tokenDigest: string;
  runId: string;
  executionId: string;
  operationKey: string;
  organizationId: string;
  budgetId: string;
  parentRunId: string | null;
  jobType: string;
  jobVersion: string;
  inputDigest: string;
  contractDigest: string;
  authorizationDigest: string;
  policyRevision: string;
  outputProfile: string;
  maximumOutputTokens: number;
  minimumContextCharacters: number;
  organizationConcurrencyLimit: number;
  organizationBacklogLimit: number;
  executionMode: string;
  lane: string;
  priority: number;
  readyAt: string;
  deadlineAt: string | null;
  maximumAttempts: number;
  sourceAssetId: string;
  sourceDigest: string;
  rightsGrantId: string;
  providerModelId: string;
  requestDigest: string;
  expiresAt: string;
  reservedMicros: number;
  routePolicyRevision: string;
  routeEvidence: {
    selectedReason: 'route.selected';
    configurationIdentity: string;
    excludedReasons: readonly string[];
  };
  dependencies: readonly {
    runId: string;
    requiredOutputDigest: string;
  }[];
}

export interface DurableGenerationClaim {
  runId: string;
  executionId: string;
  attemptId: string;
  operationKey: string;
  requestDigest: string;
  configurationRevision: string;
  leaseGeneration: number;
  runRevision: number;
  executionRevision: number;
  reservedMicros: number;
  providerId: string;
  connectionId: string;
  accountId: string;
  requestedModel: string;
  adapterVersion: string;
  destination: string;
  jobType: string;
  jobVersion: string;
  inputDigest: string;
  contractDigest: string;
  outputProfile: string;
  executionMode: string;
  attemptNumber: number;
}

export interface DurableGenerationReceipt {
  operationKey: string;
  requestDigest: string;
  configurationRevision: string;
  artifactDigest: string;
  validationDigest: string;
  providerReference: string;
  actualModel: string;
  priceRevision: string;
  usage:
    | { status: 'unknown' }
    | {
        status: 'actual';
        inputTokens: number;
        outputTokens: number;
        totalTokens: number;
      };
}

export interface DurableGenerationDispatchStore {
  admit(
    input: Readonly<DurableGenerationAdmission>,
  ): Promise<{ runId: string; executionId: string }>;
  claim(
    operationKey: string,
    requestDigest: string,
  ): Promise<DurableGenerationClaim | null>;
  recordReceipt(
    claim: Readonly<DurableGenerationClaim>,
    receipt: Readonly<DurableGenerationReceipt>,
  ): Promise<DurableGenerationClaim>;
  markUncertain(
    claim: Readonly<DurableGenerationClaim>,
    failureCode: string,
  ): Promise<void>;
  accept(
    claim: Readonly<DurableGenerationClaim>,
    receipt: Readonly<DurableGenerationReceipt>,
  ): Promise<void>;
}

function durableUuid(kind: string, operationKey: string): string {
  const hex = sha256(kind + '\u0000' + operationKey)
    .slice(0, 32)
    .split('');
  hex[12] = '4';
  hex[16] = ((Number.parseInt(hex[16]!, 16) & 3) | 8).toString(16);
  const value = hex.join('');
  return (
    value.slice(0, 8) +
    '-' +
    value.slice(8, 12) +
    '-' +
    value.slice(12, 16) +
    '-' +
    value.slice(16, 20) +
    '-' +
    value.slice(20)
  );
}

function isoTime(value: number): string {
  if (!Number.isSafeInteger(value) || !Number.isFinite(value)) {
    throw new Error('Invalid durable generation timestamp');
  }
  return new Date(value).toISOString();
}

/** Builds only safe digests and references; no source text or credential is persisted. */
export function prepareDurableGenerationAdmission(input: {
  submission: AiJobSubmission;
  authority: Readonly<VerifiedAiJobAuthority>;
  definition: AiJobDefinition;
  route: AiRouteDecision;
  prepared: AiPreparedJob;
  operationKey: string;
}): DurableGenerationAdmission {
  const { submission, authority, definition, route, prepared, operationKey } =
    input;
  const durable = authority.durable;
  const provider = route.selected;
  if (
    !durable ||
    authority.organizationId === null ||
    !provider.providerModelId ||
    !provider.priceRevision ||
    !provider.generationPolicyRevision
  ) {
    throw new Error(
      'Durable generation authority or provider projection is missing',
    );
  }
  const configurationIdentity = semanticDigest(
    'generation-route-configuration/v1',
    [],
    {
      providerModelId: provider.providerModelId,
      providerId: provider.providerId,
      connectionId: provider.connectionId,
      accountId: provider.accountId,
      requestedModel: provider.model,
      adapterVersion: provider.adapterVersion,
      configurationRevision: provider.configurationRevision,
      priceRevision: provider.priceRevision,
      policyRevision: provider.generationPolicyRevision,
    },
  );
  return {
    actorId: authority.actorId,
    sessionId: durable.sessionId,
    tokenDigest: durable.tokenDigest,
    runId: durableUuid('generation-run/v1', operationKey),
    executionId: durableUuid('generation-execution/v1', operationKey),
    operationKey,
    organizationId: authority.organizationId,
    budgetId: durable.budgetId,
    parentRunId: durable.parentRunId ?? null,
    jobType: definition.type,
    jobVersion: definition.version,
    inputDigest: semanticDigest(
      'ai-job-input/v1',
      [definition.definitionDigest],
      submission.input as Json,
    ),
    contractDigest: definition.definitionDigest,
    authorizationDigest: semanticDigest('ai-job-authorization/v1', [], {
      actorId: authority.actorId,
      organizationId: authority.organizationId,
      representedSubjectId: authority.representedSubjectId ?? null,
      purpose: authority.purpose,
      permissions: [...authority.permissions].sort(),
      allowedDestinations: [...authority.allowedDestinations].sort(),
      approvedRegions: [...authority.approvedRegions].sort(),
      allowedProviders: authority.allowedProviders
        ? [...authority.allowedProviders].sort()
        : null,
      grantRevision: authority.grantRevision,
      expiresAt: authority.expiresAt,
      domain: authority.domain as Json,
    }),
    policyRevision: provider.generationPolicyRevision,
    outputProfile: definition.requirements.outputProfile,
    maximumOutputTokens: definition.requirements.maximumOutputTokens,
    minimumContextCharacters:
      definition.requirements.minimumContextCharacters ?? 0,
    organizationConcurrencyLimit: durable.organizationConcurrencyLimit,
    organizationBacklogLimit: durable.organizationBacklogLimit,
    executionMode: definition.requirements.executionMode,
    lane: definition.lane,
    priority: durable.priority ?? 0,
    readyAt: isoTime(authority.now),
    deadlineAt: durable.deadlineAt ?? null,
    maximumAttempts: definition.correctionPolicy.maximumAttempts + 1,
    sourceAssetId: durable.sourceAssetId,
    sourceDigest: durable.sourceDigest,
    rightsGrantId: durable.rightsGrantId,
    providerModelId: provider.providerModelId,
    requestDigest: prepared.requestDigest,
    expiresAt: isoTime(authority.expiresAt),
    reservedMicros: durable.reservedMicros,
    routePolicyRevision: route.policyVersion,
    routeEvidence: {
      selectedReason: 'route.selected',
      configurationIdentity,
      excludedReasons: [
        ...new Set(route.exclusions.flatMap((exclusion) => exclusion.reasons)),
      ].sort(),
    },
    dependencies: (durable.dependencies ?? []).map((dependency) => ({
      ...dependency,
    })),
  };
}

/** The restricted repository claims, begins and renews in one committed transaction. */
export async function dispatchDurableGeneration(
  store: DurableGenerationDispatchStore,
  operationKey: string,
  requestDigest: string,
  invoke: (
    claim: Readonly<DurableGenerationClaim>,
  ) => Promise<DurableGenerationReceipt>,
): Promise<{
  claim: DurableGenerationClaim;
  receipt: DurableGenerationReceipt;
}> {
  const claim = await store.claim(operationKey, requestDigest);
  if (
    !claim ||
    claim.operationKey !== operationKey ||
    claim.requestDigest !== requestDigest
  ) {
    throw new Error('Generation dispatch denied');
  }
  const snapshot = Object.freeze({ ...claim });
  let receipted = false;
  try {
    const receipt = await invoke(snapshot);
    if (
      receipt.operationKey !== snapshot.operationKey ||
      receipt.requestDigest !== snapshot.requestDigest ||
      receipt.configurationRevision !== snapshot.configurationRevision ||
      !/^[a-f0-9]{64}$/.test(receipt.artifactDigest) ||
      !/^[a-f0-9]{64}$/.test(receipt.validationDigest) ||
      !receipt.providerReference.trim() ||
      !receipt.actualModel.trim() ||
      !receipt.priceRevision.trim()
    ) {
      throw new Error('Generation receipt mismatch');
    }
    const receiptedClaim = await store.recordReceipt(snapshot, receipt);
    receipted = true;
    await store.accept(receiptedClaim, receipt);
    return { claim: receiptedClaim, receipt };
  } catch {
    if (!receipted) {
      try {
        await store.markUncertain(snapshot, 'transport_unknown');
      } catch {
        // A lost receipt write is itself ambiguous; the submitted fence remains.
      }
    }
    throw new Error(
      receipted
        ? 'Generation acceptance requires reconciliation'
        : 'Generation dispatch requires reconciliation',
    );
  }
}
