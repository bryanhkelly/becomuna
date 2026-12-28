export type ActivityObservation =
  | { kind: 'page_view'; pageId: string }
  | { kind: 'action'; pageId: string; actionId: string };

export type QueuedActivity = ActivityObservation & { eventId: string };

export interface ActivityBatch {
  sessionId: string;
  grantId: string;
  clientInstanceId: string;
  events: QueuedActivity[];
}

export type ActivityDelivery =
  | { status: 'accepted'; items: { eventId: string; id: string }[] }
  | { status: 'retry'; retryAfterMs?: number }
  | { status: 'discard' };

interface ActivityQueueOptions {
  scope: Omit<ActivityBatch, 'events'>;
  /** Host must supply a governed page/action allowlist, not DOM text or URLs. */
  permits: (event: ActivityObservation) => boolean;
  newId: () => string;
  send: (
    batch: ActivityBatch,
    signal: AbortSignal,
  ) => Promise<ActivityDelivery>;
  now?: () => number;
}

const batchSize = 25;
const capacity = 100;
const retryLimit = 5;

/** In-memory queue for one immutable session/grant/credential generation.
 * The host must dispose it before a scope or credential change. */
export function createActivityQueue(options: ActivityQueueOptions) {
  const scope = { ...options.scope };
  const now = options.now ?? Date.now;
  const controller = new AbortController();
  let pending: QueuedActivity[] = [];
  let inFlight: QueuedActivity[] | undefined;
  let sending = false;
  let attempts = 0;
  let retryAt = 0;
  // Aggregate counters only; never retain failed page/action identities.
  const dropped = { capacity: 0, exhausted: 0, discarded: 0 };
  let accepted = 0;

  function enqueue(event: ActivityObservation): boolean {
    if (controller.signal.aborted || !options.permits(event)) {
      return false;
    }
    if (pending.length + (inFlight?.length ?? 0) >= capacity) {
      dropped.capacity++;
      return false;
    }
    // Project only permitted fields even if a caller passes extra properties.
    const clean: ActivityObservation =
      event.kind === 'page_view'
        ? { kind: 'page_view', pageId: event.pageId }
        : { kind: 'action', pageId: event.pageId, actionId: event.actionId };
    pending.push({ ...clean, eventId: options.newId() });
    return true;
  }

  function dispose() {
    if (controller.signal.aborted) return;
    dropped.discarded += pending.length + (inFlight?.length ?? 0);
    controller.abort();
    pending = [];
    inFlight = undefined;
  }

  async function flush(): Promise<void> {
    if (controller.signal.aborted || sending || now() < retryAt) return;
    if (!inFlight) inFlight = pending.splice(0, batchSize);
    if (inFlight.length === 0) {
      inFlight = undefined;
      return;
    }
    const events = inFlight;
    sending = true;
    let result: ActivityDelivery;
    try {
      result = await options.send(
        { ...scope, events: events.map((event) => ({ ...event })) },
        controller.signal,
      );
    } catch {
      result = { status: 'retry' };
    } finally {
      sending = false;
    }
    if (controller.signal.aborted) return;
    if (result.status === 'discard') {
      // Auth/context rejection invalidates all buffered observations.
      dispose();
      return;
    }
    if (result.status === 'accepted') {
      const expected = new Set(events.map((event) => event.eventId));
      const returned = new Set(result.items.map((item) => item.eventId));
      if (
        result.items.length === events.length &&
        returned.size === expected.size &&
        result.items.every((item) => expected.has(item.eventId) && item.id)
      ) {
        accepted += events.length;
        inFlight = undefined;
        attempts = 0;
        retryAt = 0;
        return;
      }
    }
    attempts++;
    if (attempts >= retryLimit) {
      dropped.exhausted += events.length;
      inFlight = undefined;
      attempts = 0;
      retryAt = 0;
    } else {
      const requestedDelay =
        result.status === 'retry' ? result.retryAfterMs : undefined;
      const serverDelay =
        typeof requestedDelay === 'number' && Number.isFinite(requestedDelay)
          ? Math.min(60_000, Math.max(0, requestedDelay))
          : 0;
      retryAt =
        now() +
        Math.max(serverDelay, Math.min(60_000, 1000 * 2 ** (attempts - 1)));
    }
  }

  return {
    enqueue,
    flush,
    dispose,
    get diagnostics() {
      return { accepted, dropped: { ...dropped } };
    },
    get size() {
      return pending.length + (inFlight?.length ?? 0);
    },
  };
}

export type ActivityQueue = ReturnType<typeof createActivityQueue>;
