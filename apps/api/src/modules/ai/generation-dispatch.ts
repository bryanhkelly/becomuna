import {
  requireWorkerMatch,
  requireWorkerTrue,
} from '../../foundation/errors.js';
import type { GenerationExecution } from './generation-execution.js';

/** Durable implementation must claim and commit before returning a receipt.
 * A null result means no permission to dispatch, including ambiguous claims.
 */
export interface GenerationDispatchStore {
  claim(
    operationKey: string,
    requestDigest: string,
  ): Promise<GenerationExecution | null>;
  markUncertain(claim: Readonly<GenerationExecution>): Promise<void>;
  recordReceipt(
    claim: Readonly<GenerationExecution>,
    receipt: Readonly<GenerationReceipt>,
  ): Promise<void>;
}

export interface GenerationReceipt {
  operationKey: string;
  requestDigest: string;
  configurationRevision: string;
  artifactDigest: string;
}

/** No retry or fallback: a failed receipt write may follow successful egress.
 * The durable claim remains submitted until explicit reconciliation.
 */
export async function dispatchGeneration(
  store: GenerationDispatchStore,
  operationKey: string,
  requestDigest: string,
  invoke: (claim: Readonly<GenerationExecution>) => Promise<GenerationReceipt>,
): Promise<GenerationReceipt> {
  const claim = await store.claim(operationKey, requestDigest);
  if (
    !claim ||
    claim.state !== 'submitted' ||
    claim.operationKey !== operationKey ||
    claim.requestDigest !== requestDigest
  ) {
    throw new Error('Generation dispatch denied');
  }
  const snapshot = Object.freeze({ ...claim });
  try {
    const receipt = await invoke(snapshot);
    requireWorkerMatch(
      receipt.operationKey,
      snapshot.operationKey,
      'Generation receipt mismatch',
    );
    requireWorkerMatch(
      receipt.requestDigest,
      snapshot.requestDigest,
      'Generation receipt mismatch',
    );
    requireWorkerMatch(
      receipt.configurationRevision,
      snapshot.configurationRevision,
      'Generation receipt mismatch',
    );
    requireWorkerTrue(
      /^[a-f0-9]{64}$/.test(receipt.artifactDigest),
      'Generation receipt mismatch',
    );
    await store.recordReceipt(snapshot, receipt);
    return receipt;
  } catch {
    // If this write fails, the submitted claim still prevents a second call.
    await store.markUncertain(snapshot);
    throw new Error('Generation dispatch requires reconciliation');
  }
}
