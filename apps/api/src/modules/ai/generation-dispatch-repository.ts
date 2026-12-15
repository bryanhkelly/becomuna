import type { Database } from '../../foundation/database.js';
import {
  optionalWorkerRow,
  requireWorkerEqual,
  requireWorkerTrue,
} from '../../foundation/errors.js';
import type {
  GenerationDispatchStore,
  GenerationReceipt,
} from './generation-dispatch.js';
import type { GenerationExecution } from './generation-execution.js';

interface ClaimRow {
  operation_key: string;
  request_digest: string;
  configuration_revision: string;
  reserved_micros: string;
  revision: number;
}

/** Uses only restricted worker commands, never direct table writes.
 * Requires the coordinated canonical migration; not registered at startup.
 */
export function createGenerationDispatchRepository(
  database: Database,
): GenerationDispatchStore {
  return {
    claim(operationKey, requestDigest) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<ClaimRow>(
          'SELECT * FROM becomuna_auth.claim_generation_execution($1,$2)',
          [operationKey, requestDigest],
        );
        const row = optionalWorkerRow(result.rows);
        if (!row) return null;
        const reservedMicros = Number(row.reserved_micros);
        const invalidClaim = 'Invalid generation claim';
        requireWorkerEqual(row.operation_key, operationKey, invalidClaim);
        requireWorkerEqual(row.request_digest, requestDigest, invalidClaim);
        requireWorkerTrue(Boolean(row.configuration_revision), invalidClaim);
        requireWorkerTrue(
          Number.isSafeInteger(reservedMicros) && reservedMicros >= 0,
          invalidClaim,
        );
        requireWorkerTrue(
          Number.isSafeInteger(row.revision) && row.revision >= 1,
          invalidClaim,
        );
        return {
          operationKey,
          requestDigest,
          configurationRevision: row.configuration_revision,
          currency: 'USD',
          reservedMicros,
          state: 'submitted',
          revision: row.revision,
          actualMicros: null,
        };
      });
    },
    markUncertain(claim) {
      return record(database, claim, null);
    },
    recordReceipt(claim, receipt) {
      return record(database, claim, receipt);
    },
  };
}

async function record(
  database: Database,
  claim: Readonly<GenerationExecution>,
  receipt: Readonly<GenerationReceipt> | null,
): Promise<void> {
  await database.run({ readOnly: false }, async (sql) => {
    const result = await sql.query<{ recorded: boolean }>(
      'SELECT becomuna_auth.record_generation_execution_receipt($1,$2,$3,$4,$5) AS recorded',
      [
        claim.operationKey,
        claim.requestDigest,
        claim.configurationRevision,
        claim.revision,
        receipt?.artifactDigest ?? null,
      ],
    );
    requireWorkerTrue(
      workerRecorded(result.rows[0]?.recorded),
      'Generation receipt not recorded',
    );
  });
}
