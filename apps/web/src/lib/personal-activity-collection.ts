import type { paths } from '@becomuna/sdk';
import { useMemo } from 'react';
import { activityDelivery } from './activity-delivery.js';
import type { ActivityBatch } from './activity-queue.js';
import type { ActivityRuntimeScope } from './activity-runtime.js';
import { isPersonalContext } from './personal-context.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useActivityRuntime } from './use-activity-runtime.js';

/**
 * Host policy for personal product activity. Collection is limited to the
 * governed registry (personal `me.*` pages and actions, and workspace page
 * views by route identity) in the person's own self context; it records no URLs, labels, keystrokes or form values, and only
 * the person reads it back. Delegated and institutional contexts collect
 * nothing.
 */
export const personalActivityCollectionAllowed = true;

type ActivityEventsBody =
  paths['/api/v1/me/activity-events']['post']['requestBody']['content']['application/json'];

/** Mounts the activity runtime for the signed-in shell. The scope changes
 * identity with the credential, grant and workspace, which disposes the
 * previous queue. */
export function usePersonalActivityCollection() {
  const { client, session, scopeKey } = useScopedSdk();
  const sessionId = session?.sessionId;
  const grantId = session?.context.grantId;
  const personal = Boolean(session && isPersonalContext(session));
  const scope = useMemo<ActivityRuntimeScope | undefined>(() => {
    if (!sessionId || !grantId) return undefined;
    return {
      generation: { scopeKey },
      sessionId,
      grantId,
      collectionAllowed: personalActivityCollectionAllowed,
      personalOnly: personal,
      async send(batch: ActivityBatch, signal: AbortSignal) {
        try {
          const result = await client.POST('/api/v1/me/activity-events', {
            signal,
            // The queue admits only governed identifiers (permitsPersonalActivity).
            body: {
              sessionId: batch.sessionId,
              grantId: batch.grantId,
              clientInstanceId: batch.clientInstanceId,
              events: batch.events.map((event) =>
                event.kind === 'action'
                  ? {
                      eventId: event.eventId,
                      kind: event.kind,
                      pageId: event.pageId,
                      actionId: event.actionId,
                    }
                  : {
                      eventId: event.eventId,
                      kind: event.kind,
                      pageId: event.pageId,
                    },
              ),
            } as ActivityEventsBody,
          });
          return activityDelivery(result.response.status, result.data?.items);
        } catch {
          return { status: 'retry' };
        }
      },
    };
  }, [client, grantId, personal, scopeKey, sessionId]);
  useActivityRuntime(scope);
}
