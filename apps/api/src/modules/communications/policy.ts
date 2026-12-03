/** WS-07 communication decisions. Persist the decision and its provenance via
 * the DB owner contract; this module does not send to a provider.
 */
export type SuppressionReason =
  | 'sender_unverified'
  | 'consent_missing'
  | 'recipient_opted_out'
  | 'destination_suppressed';

export type DeliveryDecision =
  | { state: 'queued'; reason: null }
  | { state: 'suppressed'; reason: SuppressionReason };

export function decideExternalDelivery(input: {
  senderVerified: boolean;
  consentGranted: boolean;
  channelChoice: 'opted_in' | 'opted_out' | null;
  destinationSuppressed: boolean;
}): DeliveryDecision {
  if (!input.senderVerified) {
    return { state: 'suppressed', reason: 'sender_unverified' };
  }
  if (input.destinationSuppressed) {
    return { state: 'suppressed', reason: 'destination_suppressed' };
  }
  if (!input.consentGranted) {
    return { state: 'suppressed', reason: 'consent_missing' };
  }
  if (input.channelChoice !== 'opted_in') {
    return { state: 'suppressed', reason: 'recipient_opted_out' };
  }
  return { state: 'queued', reason: null };
}

export const campaignMaxAttempts = 4;
export const campaignRetryWindowMs = 20 * 60 * 60 * 1000;

/** Ambiguous provider outcomes must not be represented as definite failures.
 * These correspond to the retained CAN OS campaign-provider semantics.
 */
export function classifyProviderFailure(status: number) {
  const retryable =
    status === 408 || status === 409 || status === 429 || status >= 500;
  return {
    retryable,
    outcomeUnconfirmed: retryable && status !== 429,
    stopBatch: status === 429 || status >= 500,
  };
}

export function canRetry(input: {
  attempts: number;
  firstAttemptAt: Date;
  now: Date;
  unresolvedProviderOutcome: boolean;
}): boolean {
  if (input.unresolvedProviderOutcome) return false;
  const elapsed = input.now.getTime() - input.firstAttemptAt.getTime();
  return (
    Number.isInteger(input.attempts) &&
    input.attempts >= 0 &&
    input.attempts < campaignMaxAttempts &&
    Number.isFinite(elapsed) &&
    elapsed >= 0 &&
    elapsed < campaignRetryWindowMs
  );
}
