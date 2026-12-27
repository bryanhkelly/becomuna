import { iterateCollection } from '@becomuna/sdk';
import { navigationContext, workspaceRoles } from '../navigation-model.js';
import { unwrap } from './api.js';
import { inBatches } from './in-batches.js';
import { isPersonalContext } from './personal-context.js';
import { useOptionalSdkQuery } from './query.js';
import { nearbySessions } from './session-people.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Most sessions whose participants are read one by one. */
const sessionLimit = 10;

/** The participants of a facilitator's sessions near today. */
export function useSessionPeople() {
  const { client, headers, session, scopeKey } = useScopedSdk();
  const enabled =
    session !== null &&
    session !== undefined &&
    isPersonalContext(session) &&
    workspaceRoles(navigationContext(session)).includes('facilitator');
  return useOptionalSdkQuery(
    enabled,
    `${scopeKey}:me:people:sessions`,
    async (signal) => {
      const sessions = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/facilitated-sessions', {
              headers,
              signal,
              params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { maxPages: 4, signal },
      );
      const nearby = nearbySessions(sessions.items, Date.now());
      const read = await inBatches(
        nearby.slice(0, sessionLimit),
        5,
        async (item) => {
          const participants = await iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/class-sessions/{occurrenceId}/participants',
                  {
                    headers,
                    signal,
                    params: {
                      path: { occurrenceId: item.id },
                      query: { limit: 50, ...(cursor ? { cursor } : {}) },
                    },
                  },
                ),
              ),
            { maxPages: 4, signal },
          );
          return {
            session: item,
            participants: participants.items,
            complete: participants.complete,
          };
        },
      );
      return {
        sessions: read,
        complete:
          sessions.complete &&
          nearby.length <= sessionLimit &&
          read.every((item) => item.complete),
      };
    },
  );
}
