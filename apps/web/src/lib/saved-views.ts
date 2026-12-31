import { unwrap } from './api.js';
import { isPersonalContext } from './personal-context.js';
import {
  invalidateSdkResource,
  scopedResourceKey,
  useOptionalSdkQuery,
} from './query.js';
import type { SavedView } from './saved-view-filters.js';
import { useScopedSdk } from './use-scoped-sdk.js';

const resource = 'my-saved-views';

/** The views the signed-in person saved in the workspace they are in. */
export function useSavedViews() {
  const { client, headers, scopeKey, session } = useScopedSdk();
  // They belong to the person signed in, never to someone they act for.
  const available = isPersonalContext(session);
  const query = useOptionalSdkQuery(
    available,
    scopedResourceKey(scopeKey, resource),
    async (signal) =>
      unwrap(await client.GET('/api/v1/me/saved-views', { headers, signal })),
  );
  return {
    available,
    items: query.data?.items,
    refresh: () => invalidateSdkResource(scopeKey, resource),
    save: async ({ viewId, ...body }: SavedView) =>
      unwrap(
        await client.PUT('/api/v1/me/saved-views/{viewId}', {
          headers,
          params: { path: { viewId } },
          body,
        }),
      ),
    remove: async (viewId: string) =>
      unwrap(
        await client.DELETE('/api/v1/me/saved-views/{viewId}', {
          headers,
          params: { path: { viewId } },
        }),
      ),
  };
}
