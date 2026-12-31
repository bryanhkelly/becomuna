import type { paths } from '@becomuna/sdk';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export type MessageTemplate =
  paths['/api/v1/organizations/{organizationId}/message-templates']['get']['responses'][200]['content']['application/json']['items'][number];

/** The templates someone on staff may use in one organization. */
export function useMessageTemplates(
  organizationId: string | undefined,
  enabled = true,
) {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:message-templates:${enabled ? (organizationId ?? '') : ''}`,
    async (signal) =>
      organizationId && enabled
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/message-templates',
              {
                headers: { 'x-becomuna-organization': organizationId },
                signal,
                params: { path: { organizationId } },
              },
            ),
          ).items
        : [],
  );
}
