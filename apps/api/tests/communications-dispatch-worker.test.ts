import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  dispatchCampaignEmails,
  type CampaignDispatchRepository,
} from '../src/modules/communications/dispatch-worker.js';
import type {
  EmailProvider,
  EmailSubmission,
} from '../src/modules/communications/email-provider.js';

const now = new Date('2026-12-04T18:00:00Z');

function fixture(
  options: {
    skip?: boolean;
    stale?: boolean;
    duplicate?: boolean;
    recordFails?: boolean;
    throwSend?: boolean;
    outcome?: EmailSubmission;
  } = {},
) {
  const calls: string[] = [];
  const outcomes: EmailSubmission[] = [];
  let sequence = 0;
  const repository: CampaignDispatchRepository = {
    claimNext(claimId) {
      calls.push('claim');
      sequence += 1;
      const deliveryId = options.duplicate
        ? 'delivery-1'
        : `delivery-${sequence}`;
      return Promise.resolve({
        deliveryId,
        claimId,
        expiresAt: new Date(now.getTime() + (options.stale ? 0 : 120_000)),
      });
    },
    beginAttempt(claim, provider) {
      calls.push('begin');
      if (options.skip) return Promise.resolve(undefined);
      return Promise.resolve({
        attemptId: 'attempt-1',
        provider,
        message: {
          from: 'sender@example.test',
          to: 'recipient@example.test',
          subject: 'Published subject',
          text: 'Published text',
          deliveryId: claim.deliveryId,
          idempotencyKey: 'campaign/' + claim.deliveryId,
        },
      });
    },
    recordOutcome(_claim, _attemptId, outcome) {
      calls.push('record');
      outcomes.push(outcome);
      return Promise.resolve(!options.recordFails);
    },
  };
  const provider: EmailProvider = {
    name: 'controlled',
    send() {
      calls.push('send');
      if (options.throwSend) {
        return Promise.reject(new Error('Private provider error'));
      }
      return Promise.resolve(
        options.outcome ?? {
          state: 'accepted',
          provider: 'controlled',
          reference: 'provider-ref',
        },
      );
    },
  };
  const run = (limit = 1) =>
    dispatchCampaignEmails(repository, provider, limit, () => now);
  return { calls, outcomes, run };
}

void describe('Campaign dispatch worker', () => {
  void it('persists an attempt before transport and acceptance afterward', async () => {
    const f = fixture();
    const result = await f.run();
    assert.deepEqual(f.calls, ['claim', 'begin', 'send', 'record']);
    assert.equal(result.accepted, 1);
    assert.equal(result.attempted, 1);
    assert.equal(result.unrecorded, 0);
  });

  void it('never sends an ineligible or expired claim', async () => {
    const suppressed = fixture({ skip: true });
    assert.equal((await suppressed.run()).skipped, 1);
    assert.deepEqual(suppressed.calls, ['claim', 'begin']);
    const expired = fixture({ stale: true });
    assert.equal((await expired.run()).stopped, true);
    assert.deepEqual(expired.calls, ['claim']);
  });

  void it('stops on uncertainty or an unrecorded provider outcome', async () => {
    const uncertain = fixture({ throwSend: true });
    assert.equal((await uncertain.run(4)).unconfirmed, 1);
    assert.deepEqual(uncertain.calls, ['claim', 'begin', 'send', 'record']);
    assert.equal(uncertain.outcomes[0]?.state, 'unconfirmed');
    const failed = fixture({ recordFails: true });
    const result = await failed.run(4);
    assert.equal(result.unrecorded, 1);
    assert.equal(result.accepted, 0);
    assert.equal(result.stopped, true);
    assert.deepEqual(failed.calls, ['claim', 'begin', 'send', 'record']);
  });

  void it('does not repeat a delivery within a pass', async () => {
    const f = fixture({ duplicate: true });
    const result = await f.run(3);
    assert.equal(result.attempted, 1);
    assert.equal(result.stopped, true);
    assert.deepEqual(f.calls, ['claim', 'begin', 'send', 'record', 'claim']);
  });

  void it('stops on provider backpressure and rejects unbounded batches', async () => {
    const f = fixture({
      outcome: {
        state: 'rejected',
        provider: 'controlled',
        retryable: true,
        stopBatch: true,
      },
    });
    assert.equal((await f.run(4)).rejected, 1);
    assert.deepEqual(f.calls, ['claim', 'begin', 'send', 'record']);
    await assert.rejects(f.run(101), /Invalid dispatch batch size/);
  });
});
