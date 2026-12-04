import { randomUUID } from 'node:crypto';
import type {
  EmailMessage,
  EmailProvider,
  EmailSubmission,
} from './email-provider.js';

export interface DispatchClaim {
  deliveryId: string;
  claimId: string;
  expiresAt: Date;
}

export interface DispatchAttempt {
  attemptId: string;
  provider: string;
  message: Readonly<EmailMessage>;
}

/**
 * The communications owner must implement these operations transactionally.
 * A claim does not authorize sending. Begin must recheck eligibility,
 * cancellation, immutable content, provider binding, lease and retry policy
 * and persist the attempt before releasing the message.
 *
 * An expired begun attempt is uncertain, never automatically reclaimable.
 * The same delivery must not be returned again within a worker pass.
 */
export interface CampaignDispatchRepository {
  claimNext(
    claimId: string,
    provider: string,
  ): Promise<DispatchClaim | undefined>;
  beginAttempt(
    claim: DispatchClaim,
    provider: string,
  ): Promise<DispatchAttempt | undefined>;
  recordOutcome(
    claim: DispatchClaim,
    attemptId: string,
    outcome: EmailSubmission,
  ): Promise<boolean>;
}

function uncertain(provider: string): EmailSubmission {
  return {
    state: 'unconfirmed',
    provider,
    retryable: false,
    stopBatch: true,
  };
}

/** A bounded pass, with no provider-specific logic or in-memory retries. */
export async function dispatchCampaignEmails(
  repository: CampaignDispatchRepository,
  provider: EmailProvider,
  limit = 20,
  clock: () => Date = () => new Date(),
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Invalid dispatch batch size');
  }
  const result = {
    claimed: 0,
    skipped: 0,
    attempted: 0,
    accepted: 0,
    rejected: 0,
    unconfirmed: 0,
    unrecorded: 0,
    stopped: false,
  };
  const seen = new Set<string>();
  for (let index = 0; index < limit; index += 1) {
    const claimId = randomUUID();
    const claim = await repository.claimNext(claimId, provider.name);
    if (!claim) break;
    result.claimed += 1;
    if (
      claim.claimId !== claimId ||
      seen.has(claim.deliveryId) ||
      !Number.isFinite(claim.expiresAt.getTime()) ||
      claim.expiresAt.getTime() - clock().getTime() < 35_000
    ) {
      result.stopped = true;
      break;
    }
    seen.add(claim.deliveryId);

    const attempt = await repository.beginAttempt(claim, provider.name);
    if (!attempt) {
      result.skipped += 1;
      continue;
    }
    if (
      attempt.provider !== provider.name ||
      attempt.message.deliveryId !== claim.deliveryId ||
      !attempt.attemptId ||
      !attempt.message.idempotencyKey ||
      claim.expiresAt.getTime() - clock().getTime() < 35_000
    ) {
      // A begun attempt is now durable; do not send or reclaim it.
      result.unrecorded += 1;
      result.stopped = true;
      break;
    }

    let outcome: EmailSubmission;
    result.attempted += 1;
    try {
      outcome = await provider.send(attempt.message);
      if (
        outcome.provider !== provider.name ||
        (outcome.state === 'accepted' && !outcome.reference.trim())
      ) {
        outcome = uncertain(provider.name);
      }
    } catch {
      outcome = uncertain(provider.name);
    }

    let recorded = false;
    try {
      recorded = await repository.recordOutcome(
        claim,
        attempt.attemptId,
        outcome,
      );
    } catch {
      // The provider may have accepted the message. No retry here.
    }
    if (!recorded) {
      result.unrecorded += 1;
      result.stopped = true;
      break;
    }
    result[outcome.state] += 1;
    if (
      outcome.state === 'unconfirmed' ||
      (outcome.state === 'rejected' && outcome.stopBatch)
    ) {
      result.stopped = true;
      break;
    }
  }
  return result;
}
