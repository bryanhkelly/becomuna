import type { Database } from '../../foundation/database.js';
import {
  optionalWorkerRow,
  requireWorkerMatch,
  requireWorkerRow,
  requireWorkerTrue,
} from '../../foundation/errors.js';
import type {
  DurableGenerationClaim,
  DurableGenerationDispatchStore,
} from './durable-generation-dispatch.js';

interface ClaimRow {
  run_id: string;
  attempt_id: string;
  execution_id: string;
  operation_key: string;
  request_digest: string;
  configuration_revision: string;
  lease_generation: string;
  run_revision: number;
  reserved_micros: string;
  provider_id: string;
  connection_id: string;
  account_key: string;
  requested_model: string;
  adapter_version: string;
  destination: string;
  job_type: string;
  job_version: string;
  input_digest: string;
  contract_digest: string;
  output_profile: string;
  execution_mode: string;
  attempt_number: number;
}

export interface GenerationProviderModelProjection {
  provider_model_id: string;
  provider_id: 'gloo' | 'openai';
  connection_id: string;
  account_key: string;
  requested_model: string;
  accepted_actual_models: readonly string[];
  adapter_version: string;
  configuration_revision: string;
  destination: string;
  regions: readonly string[];
  platform_approved: boolean;
  active: boolean;
  healthy: boolean;
  credentials_configured: boolean;
  output_profiles: readonly string[];
  execution_modes: readonly ('synchronous' | 'asynchronous' | 'streaming')[];
  maximum_output_tokens: number;
  maximum_context_characters: number;
  preference: number;
  price_revision: string;
  policy_revision: string;
}

export function readGenerationProviderProjection(
  database: Database,
  principal: {
    actorId: string;
    sessionId: string;
    tokenDigest: string;
    organizationId: string;
  },
): Promise<readonly GenerationProviderModelProjection[]> {
  return database.run(
    { readOnly: true, actorPersonId: principal.actorId },
    async (sql) => {
      const result = await sql.query<GenerationProviderModelProjection>(
        'SELECT * FROM becomuna_auth.read_generation_provider_models($1,$2,$3)',
        [principal.sessionId, principal.tokenDigest, principal.organizationId],
      );
      return result.rows;
    },
  );
}

function safeInteger(value: number | string, minimum = 0): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new Error('Invalid durable generation integer');
  }
  return parsed;
}

function claimFromRow(
  row: ClaimRow,
  operationKey: string,
  requestDigest: string,
  runRevision: number,
  executionRevision: number,
): DurableGenerationClaim {
  if (
    row.operation_key !== operationKey ||
    row.request_digest !== requestDigest ||
    !row.run_id ||
    !row.execution_id ||
    !row.attempt_id ||
    !row.configuration_revision ||
    !row.provider_id ||
    !row.connection_id ||
    !row.account_key ||
    !row.requested_model ||
    !row.adapter_version ||
    !row.destination ||
    !row.job_type ||
    !row.job_version ||
    !/^[a-f0-9]{64}$/.test(row.input_digest) ||
    !/^[a-f0-9]{64}$/.test(row.contract_digest)
  ) {
    throw new Error('Invalid durable generation claim');
  }
  return {
    runId: row.run_id,
    executionId: row.execution_id,
    attemptId: row.attempt_id,
    operationKey: row.operation_key,
    requestDigest: row.request_digest,
    configurationRevision: row.configuration_revision,
    leaseGeneration: safeInteger(row.lease_generation, 1),
    runRevision,
    executionRevision,
    reservedMicros: safeInteger(row.reserved_micros),
    providerId: row.provider_id,
    connectionId: row.connection_id,
    accountId: row.account_key,
    requestedModel: row.requested_model,
    adapterVersion: row.adapter_version,
    destination: row.destination,
    jobType: row.job_type,
    jobVersion: row.job_version,
    inputDigest: row.input_digest,
    contractDigest: row.contract_digest,
    outputProfile: row.output_profile,
    executionMode: row.execution_mode,
    attemptNumber: safeInteger(row.attempt_number, 1),
  };
}

export function createDurableGenerationDispatchRepository(options: {
  application: Database;
  worker: Database;
  workerId: string;
  leaseSeconds?: number;
}): DurableGenerationDispatchStore {
  const leaseSeconds = options.leaseSeconds ?? 60;
  if (
    !/^[A-Za-z0-9_.:-]{1,128}$/.test(options.workerId) ||
    !Number.isSafeInteger(leaseSeconds) ||
    leaseSeconds < 1 ||
    leaseSeconds > 900
  ) {
    throw new Error('Invalid durable generation worker configuration');
  }
  return {
    async admit(input) {
      return options.application.run(
        { readOnly: false, actorPersonId: input.actorId },
        async (sql) => {
          const result = await sql.query<{ run_id: string }>(
            `SELECT becomuna_auth.admit_generation_run(
              $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,
              $19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,
              $34::jsonb,$35::jsonb
            ) AS run_id`,
            [
              input.sessionId,
              input.tokenDigest,
              input.runId,
              input.executionId,
              input.operationKey,
              input.organizationId,
              input.budgetId,
              input.parentRunId,
              input.jobType,
              input.jobVersion,
              input.inputDigest,
              input.contractDigest,
              input.authorizationDigest,
              input.policyRevision,
              input.outputProfile,
              input.maximumOutputTokens,
              input.minimumContextCharacters,
              input.organizationConcurrencyLimit,
              input.organizationBacklogLimit,
              input.executionMode,
              input.lane,
              input.priority,
              input.readyAt,
              input.deadlineAt,
              input.maximumAttempts,
              input.sourceAssetId,
              input.sourceDigest,
              input.rightsGrantId,
              input.providerModelId,
              input.requestDigest,
              input.expiresAt,
              input.reservedMicros,
              input.routePolicyRevision,
              JSON.stringify(input.routeEvidence),
              JSON.stringify(input.dependencies),
            ],
          );
          requireWorkerMatch(
            result.rows[0]?.run_id,
            input.runId,
            'Durable generation admission was not recorded',
          );
          return { runId: input.runId, executionId: input.executionId };
        },
      );
    },

    async claim(operationKey, requestDigest) {
      return options.worker.run({ readOnly: false }, async (sql) => {
        const claimed = await sql.query<ClaimRow>(
          'SELECT * FROM becomuna_auth.claim_generation_run($1,1,$2,$3)',
          [options.workerId, leaseSeconds, operationKey],
        );
        const row = optionalWorkerRow(claimed.rows);
        if (!row) return null;
        const begun = await sql.query<{ revision: number }>(
          'SELECT becomuna_auth.begin_generation_attempt($1,$2,$3,$4,$5) AS revision',
          [
            row.run_id,
            row.attempt_id,
            options.workerId,
            safeInteger(row.lease_generation, 1),
            safeInteger(row.run_revision, 1),
          ],
        );
        const executionRevision = safeInteger(begun.rows[0]?.revision ?? -1, 1);
        const renewed = await sql.query<{ revision: number }>(
          'SELECT becomuna_auth.renew_generation_run_lease($1,$2,$3,$4,$5,$6) AS revision',
          [
            row.run_id,
            row.attempt_id,
            options.workerId,
            safeInteger(row.lease_generation, 1),
            safeInteger(row.run_revision, 1) + 1,
            leaseSeconds,
          ],
        );
        const runRevision = safeInteger(renewed.rows[0]?.revision ?? -1, 1);
        return claimFromRow(
          row,
          operationKey,
          requestDigest,
          runRevision,
          executionRevision,
        );
      });
    },

    async recordReceipt(claim, receipt) {
      return options.worker.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          run_revision: number;
          execution_revision: number;
        }>(
          `SELECT * FROM becomuna_auth.record_generation_attempt_receipt(
            $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16
          )`,
          [
            claim.runId,
            claim.attemptId,
            options.workerId,
            claim.leaseGeneration,
            claim.runRevision,
            claim.operationKey,
            claim.requestDigest,
            claim.configurationRevision,
            receipt.providerReference,
            receipt.actualModel,
            receipt.priceRevision,
            receipt.usage.status,
            receipt.usage.status === 'actual'
              ? receipt.usage.inputTokens
              : null,
            receipt.usage.status === 'actual'
              ? receipt.usage.outputTokens
              : null,
            receipt.usage.status === 'actual'
              ? receipt.usage.totalTokens
              : null,
            receipt.artifactDigest,
          ],
        );
        const row = requireWorkerRow(
          result.rows,
          'Generation receipt was not recorded',
        );
        return {
          ...claim,
          runRevision: safeInteger(row.run_revision, 1),
          executionRevision: safeInteger(row.execution_revision, 1),
        };
      });
    },

    async markUncertain(claim, failureCode) {
      await options.worker.run({ readOnly: false }, async (sql) => {
        await sql.query(
          'SELECT * FROM becomuna_auth.record_generation_attempt_uncertainty($1,$2,$3,$4,$5,NULL,$6)',
          [
            claim.runId,
            claim.attemptId,
            options.workerId,
            claim.leaseGeneration,
            claim.runRevision,
            failureCode,
          ],
        );
      });
    },

    async accept(claim, receipt) {
      await options.worker.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{ revision: number }>(
          'SELECT becomuna_auth.accept_generation_run_output($1,$2,$3,$4,$5,$6,$7) AS revision',
          [
            claim.runId,
            claim.attemptId,
            options.workerId,
            claim.leaseGeneration,
            claim.runRevision,
            receipt.artifactDigest,
            receipt.validationDigest,
          ],
        );
        requireWorkerTrue(
          safeInteger(result.rows[0]?.revision ?? -1, 1) ===
            claim.runRevision + 1,
          'Generation acceptance was not recorded',
        );
      });
    },
  };
}
