import type { AiExecutionLane } from './job-contracts.js';

export interface AiExecutionAdmission {
  organizationId: string;
  providerId: string;
  lane: AiExecutionLane;
  priority: number;
  deadline: number;
}

export interface AiExecutionCapacity {
  now: number;
  backlogLimit: number;
  backlog: number;
  interactiveReserved: number;
  totalActive: number;
  totalLimit: number;
  tenantActive: number;
  tenantLimit: number;
  providerActive: number;
  providerLimit: number;
}

export type AiAdmissionDenial =
  | 'deadline_exceeded'
  | 'backpressure'
  | 'tenant_capacity'
  | 'provider_capacity'
  | 'background_capacity';

/** Pure decision used by the durable worker; it is not an in-memory queue. */
export function admitAiExecution(
  job: Readonly<AiExecutionAdmission>,
  capacity: Readonly<AiExecutionCapacity>,
): AiAdmissionDenial | null {
  if (
    !job.organizationId.trim() ||
    !job.providerId.trim() ||
    !Number.isSafeInteger(job.priority) ||
    !Number.isSafeInteger(job.deadline) ||
    !Number.isSafeInteger(capacity.now)
  )
    throw new Error('Invalid AI execution admission');
  if (job.deadline <= capacity.now) return 'deadline_exceeded';
  if (capacity.backlog >= capacity.backlogLimit) return 'backpressure';
  if (capacity.tenantActive >= capacity.tenantLimit) return 'tenant_capacity';
  if (capacity.providerActive >= capacity.providerLimit)
    return 'provider_capacity';
  const nonInteractiveCapacity =
    capacity.totalLimit - capacity.interactiveReserved;
  if (
    job.lane !== 'interactive' &&
    (capacity.totalActive >= nonInteractiveCapacity ||
      capacity.totalActive >= capacity.totalLimit)
  )
    return 'background_capacity';
  if (job.lane === 'interactive' && capacity.totalActive >= capacity.totalLimit)
    return 'provider_capacity';
  return null;
}
