import type { ActivityDelivery } from './activity-queue.js';

/** Map an ingestion response to the queue's delivery decision. */
export function activityDelivery(
  status: number,
  items: { eventId: string; id: string }[] | undefined,
): ActivityDelivery {
  if (status === 200 && items) return { status: 'accepted', items };
  if (status === 429) return { status: 'retry', retryAfterMs: 60_000 };
  if (status >= 500 || status === 408) return { status: 'retry' };
  // A rejected, unauthenticated or forbidden batch cannot succeed on retry.
  return { status: 'discard' };
}
