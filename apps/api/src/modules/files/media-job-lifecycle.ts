/** Executable media job lifecycle contract, not a queue or worker.
 * Persistence must atomically compare the entire prior snapshot (including
 * generation, state and expiry), and verify derivative clearance/lineage
 * before recording success.
 */
export type MediaJobState =
  | 'queued'
  | 'leased'
  | 'processing'
  | 'verifying'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export interface MediaJobSnapshot {
  state: MediaJobState;
  generation: number;
  attempts: number;
  maxAttempts: number;
  leaseExpiresAt: number | null;
}

type ProcessingStep = 'start' | 'verify' | 'finish_verified';
type FailureStep = 'retry' | 'fail' | 'cancel';
type MediaJobStep = ProcessingStep | FailureStep;

interface MediaJobLeaseAction {
  kind: 'claim' | 'renew';
  leaseExpiresAt: number;
}

interface MediaJobTransitionAction {
  kind: MediaJobStep;
}

export type MediaJobAction = MediaJobLeaseAction | MediaJobTransitionAction;

function active(state: MediaJobState): boolean {
  return ['leased', 'processing', 'verifying'].includes(state);
}

/** Times are explicit UTC epoch milliseconds. A rejected transition returns
 * null; it cannot mutate the supplied snapshot. No authority is inferred.
 */
export function transitionMediaJob(
  job: Readonly<MediaJobSnapshot>,
  action: Readonly<MediaJobAction>,
  expectedGeneration: number,
  now: number,
  maximumLeaseMs: number,
): MediaJobSnapshot | null {
  const counters = [job.generation, job.attempts, job.maxAttempts];
  const times = [now, maximumLeaseMs];
  if (
    !counters.every(Number.isSafeInteger) ||
    !times.every(Number.isSafeInteger) ||
    job.generation < 0 ||
    job.attempts < 0 ||
    job.attempts > job.maxAttempts ||
    job.maxAttempts < 1 ||
    now < 0 ||
    maximumLeaseMs < 1 ||
    ![
      'queued',
      'leased',
      'processing',
      'verifying',
      'succeeded',
      'failed',
      'cancelled',
    ].includes(job.state) ||
    active(job.state) !== (job.leaseExpiresAt !== null) ||
    !Number.isSafeInteger(job.leaseExpiresAt ?? 0) ||
    expectedGeneration !== job.generation ||
    ['succeeded', 'failed', 'cancelled'].includes(job.state)
  ) {
    return null;
  }

  const leased = active(job.state) && (job.leaseExpiresAt ?? 0) > now;
  const terminal = (state: 'failed' | 'cancelled' | 'succeeded') => ({
    ...job,
    state,
    leaseExpiresAt: null,
  });
  if (action.kind === 'cancel') return terminal('cancelled');
  if (action.kind === 'claim' || action.kind === 'renew') {
    if (
      !Number.isSafeInteger(action.leaseExpiresAt) ||
      action.leaseExpiresAt <= now ||
      action.leaseExpiresAt - now > maximumLeaseMs
    ) {
      return null;
    }
    if (action.kind === 'renew') {
      if (!leased || action.leaseExpiresAt <= (job.leaseExpiresAt ?? 0)) {
        return null;
      }
      return { ...job, leaseExpiresAt: action.leaseExpiresAt };
    }
    if (leased) return null;
    if (job.attempts === job.maxAttempts) return terminal('failed');
    if (!Number.isSafeInteger(job.generation + 1)) return null;
    return {
      ...job,
      state: 'leased',
      generation: job.generation + 1,
      attempts: job.attempts + 1,
      leaseExpiresAt: action.leaseExpiresAt,
    };
  }
  if (!leased) return null;
  switch (action.kind) {
    case 'start':
      if (job.state !== 'leased') return null;
      return { ...job, state: 'processing' };
    case 'verify':
      if (job.state !== 'processing') return null;
      return { ...job, state: 'verifying' };
    case 'finish_verified':
      return job.state === 'verifying' ? terminal('succeeded') : null;
    case 'retry':
      return job.attempts < job.maxAttempts
        ? { ...job, state: 'queued', leaseExpiresAt: null }
        : terminal('failed');
    case 'fail':
      return terminal('failed');
    default:
      return null;
  }
}
