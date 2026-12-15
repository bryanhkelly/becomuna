export interface CompositeAiJob {
  id: string;
  dependsOn: readonly string[];
  state: 'queued' | 'leased' | 'accepted' | 'failed' | 'cancelled';
  leaseGeneration: number;
  attempts: number;
  maximumAttempts: number;
  outputDigest: string | null;
}

export function validateCompositeJobs(jobs: readonly CompositeAiJob[]): void {
  const identities = new Set<string>();
  for (const job of jobs) {
    if (
      !job.id.trim() ||
      identities.has(job.id) ||
      job.dependsOn.includes(job.id) ||
      new Set(job.dependsOn).size !== job.dependsOn.length ||
      !Number.isSafeInteger(job.leaseGeneration) ||
      job.leaseGeneration < 0 ||
      !Number.isSafeInteger(job.attempts) ||
      job.attempts < 0 ||
      !Number.isSafeInteger(job.maximumAttempts) ||
      job.maximumAttempts < 1 ||
      job.attempts > job.maximumAttempts ||
      (job.state === 'accepted') !== (job.outputDigest !== null) ||
      (job.outputDigest !== null && !/^[a-f0-9]{64}$/.test(job.outputDigest))
    ) {
      throw new Error('Invalid composite AI job');
    }
    identities.add(job.id);
  }
  for (const job of jobs)
    if (job.dependsOn.some((id) => !identities.has(id)))
      throw new Error('Missing composite AI dependency');
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const visit = (id: string) => {
    if (visiting.has(id)) throw new Error('Composite AI dependency cycle');
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of byId.get(id)?.dependsOn ?? []) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of identities) visit(id);
}

export function readyCompositeJobs(jobs: readonly CompositeAiJob[]) {
  validateCompositeJobs(jobs);
  const accepted = new Set(
    jobs.filter((job) => job.state === 'accepted').map((job) => job.id),
  );
  return jobs.filter(
    (job) =>
      job.state === 'queued' &&
      job.attempts < job.maximumAttempts &&
      job.dependsOn.every((id) => accepted.has(id)),
  );
}

export function claimCompositeJob(
  job: Readonly<CompositeAiJob>,
  expectedGeneration: number,
): CompositeAiJob | null {
  if (
    job.state !== 'queued' ||
    job.attempts >= job.maximumAttempts ||
    job.leaseGeneration !== expectedGeneration ||
    !Number.isSafeInteger(job.leaseGeneration + 1)
  )
    return null;
  return {
    ...job,
    state: 'leased',
    leaseGeneration: job.leaseGeneration + 1,
    attempts: job.attempts + 1,
  };
}

export function completeCompositeJob(
  job: Readonly<CompositeAiJob>,
  expectedGeneration: number,
  outputDigest: string,
): CompositeAiJob | null {
  if (
    job.state !== 'leased' ||
    job.leaseGeneration !== expectedGeneration ||
    !/^[a-f0-9]{64}$/.test(outputDigest)
  )
    return null;
  return { ...job, state: 'accepted', outputDigest };
}

export function failCompositeJob(
  job: Readonly<CompositeAiJob>,
  expectedGeneration: number,
): CompositeAiJob | null {
  if (job.state !== 'leased' || job.leaseGeneration !== expectedGeneration)
    return null;
  return {
    ...job,
    state: job.attempts < job.maximumAttempts ? 'queued' : 'failed',
  };
}
