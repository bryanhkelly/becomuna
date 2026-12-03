import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canRetry,
  classifyProviderFailure,
  decideExternalDelivery,
} from '../src/modules/communications/policy.js';

void describe('WS-07 external delivery policy', () => {
  const eligible = {
    senderVerified: true,
    consentGranted: true,
    channelChoice: 'opted_in' as const,
    destinationSuppressed: false,
  };

  void it('queues only a fully eligible destination', () => {
    assert.deepEqual(decideExternalDelivery(eligible), {
      state: 'queued',
      reason: null,
    });
  });

  void it('honors revoked or missing consent, suppression, preferences and sender', () => {
    for (const [override, reason] of [
      [{ senderVerified: false }, 'sender_unverified'],
      [{ consentGranted: false }, 'consent_missing'],
      [{ channelChoice: null }, 'recipient_opted_out'],
      [{ channelChoice: 'opted_out' }, 'recipient_opted_out'],
      [{ destinationSuppressed: true }, 'destination_suppressed'],
    ] as const) {
      assert.deepEqual(decideExternalDelivery({ ...eligible, ...override }), {
        state: 'suppressed',
        reason,
      });
    }
  });

  void it('does not turn ambiguous provider failure into definitive rejection', () => {
    assert.deepEqual(classifyProviderFailure(500), {
      retryable: true,
      outcomeUnconfirmed: true,
      stopBatch: true,
    });
    assert.deepEqual(classifyProviderFailure(429), {
      retryable: true,
      outcomeUnconfirmed: false,
      stopBatch: true,
    });
    assert.deepEqual(classifyProviderFailure(400), {
      retryable: false,
      outcomeUnconfirmed: false,
      stopBatch: false,
    });
  });

  void it('refuses uncertain retry and respects attempt and time limits', () => {
    const firstAttemptAt = new Date('2026-12-03T12:00:00Z');
    const now = new Date('2026-12-03T13:00:00Z');
    assert.equal(
      canRetry({
        attempts: 3,
        firstAttemptAt,
        now,
        unresolvedProviderOutcome: false,
      }),
      true,
    );
    assert.equal(
      canRetry({
        attempts: 4,
        firstAttemptAt,
        now,
        unresolvedProviderOutcome: false,
      }),
      false,
    );
    assert.equal(
      canRetry({
        attempts: 1,
        firstAttemptAt,
        now,
        unresolvedProviderOutcome: true,
      }),
      false,
    );
    assert.equal(
      canRetry({
        attempts: 1,
        firstAttemptAt,
        now: new Date('2026-12-05T12:00:00Z'),
        unresolvedProviderOutcome: false,
      }),
      false,
    );
  });
});
