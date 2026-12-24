import {
  createActivityQueue,
  type ActivityBatch,
  type ActivityDelivery,
  type ActivityObservation,
  type ActivityQueue,
} from './activity-queue.js';
import { attachActivityCollector } from './activity-collector.js';
import {
  isRegisteredPersonalAction,
  personalActivityActions,
} from './activity-registry.js';
import {
  activityRoutePolicies,
  resolveActivityRoute,
} from './activity-route-policy.js';

const collected = (route: { policy: string; pageId: string }) =>
  (route.policy === 'personal' || route.policy === 'workspace') &&
  route.pageId in personalActivityActions;

const personalPages = new Set<string>(
  Object.values(activityRoutePolicies)
    .filter(collected)
    .map((route) => route.pageId),
);

/** The registered page identity of a personal or workspace route; restricted,
 * public, redirect and system routes are never collected. */
export function classifyPersonalActivityPage(pathname: string) {
  const route = resolveActivityRoute(pathname);
  return route && collected(route) ? route.pageId : undefined;
}

export function permitsPersonalActivity(event: ActivityObservation): boolean {
  if (!personalPages.has(event.pageId)) return false;
  return (
    event.kind === 'page_view' ||
    isRegisteredPersonalAction(event.pageId, event.actionId)
  );
}

export interface ActivityRuntimeScope {
  /** Stable opaque identity for this credential and effective workspace generation.
   * A credential, grant, tenant or operation change must produce a new object. */
  generation: object;
  sessionId: string;
  grantId: string;
  /** Explicit host policy decision. Never default to enabled. */
  collectionAllowed: boolean;
  personalOnly: boolean;
  send: (
    batch: ActivityBatch,
    signal: AbortSignal,
  ) => Promise<ActivityDelivery>;
}

/** Shell-owned runtime. The host supplies policy and a generated SDK transport.
 * Neither storage nor an HTTP endpoint is accessed directly here. */
export function createActivityRuntime(options: {
  newId: () => string;
  doc?: Document;
  now?: () => number;
}) {
  let active: ActivityRuntimeScope | undefined;
  let queue: ActivityQueue | undefined;
  let removeCollector: (() => void) | undefined;
  let pageId: string | undefined;
  let navigationKey: string | undefined;

  function dispose() {
    removeCollector?.();
    removeCollector = undefined;
    queue?.dispose();
    queue = undefined;
    active = undefined;
    pageId = undefined;
    navigationKey = undefined;
  }

  function sync(
    scope: ActivityRuntimeScope | undefined,
    pathname: string,
    routeKey: string,
  ) {
    if (!scope?.collectionAllowed || !scope.personalOnly) {
      dispose();
      return;
    }
    if (
      active?.generation !== scope.generation ||
      active.sessionId !== scope.sessionId ||
      active.grantId !== scope.grantId
    ) {
      dispose();
      active = scope;
      queue = createActivityQueue({
        scope: {
          sessionId: scope.sessionId,
          grantId: scope.grantId,
          clientInstanceId: options.newId(),
        },
        permits: permitsPersonalActivity,
        newId: options.newId,
        send: scope.send,
        ...(options.now ? { now: options.now } : {}),
      });
      if (options.doc) {
        removeCollector = attachActivityCollector(
          options.doc,
          queue,
          () => pageId,
        );
      }
    }
    const nextPage = classifyPersonalActivityPage(pathname);
    if (nextPage && (nextPage !== pageId || routeKey !== navigationKey)) {
      queue?.enqueue({ kind: 'page_view', pageId: nextPage });
    }
    pageId = nextPage;
    navigationKey = routeKey;
  }

  return {
    sync,
    dispose,
    async flush() {
      const current = queue;
      if (!current) return;
      // Drain a bounded queue promptly, but stop on retry/backpressure or a
      // scope change. A successful batch frees capacity for the next one.
      for (let batch = 0; batch < 4 && queue === current; batch += 1) {
        const before = current.size;
        if (!before) break;
        await current.flush();
        if (current.size >= before) break;
      }
    },
  };
}
