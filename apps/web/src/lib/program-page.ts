import { unwrap } from './api.js';
import type { ProgramPage } from './program-entry.js';
import { useOptionalSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The live public page of the program an offering belongs to. Null when it
 * has none, or cannot be read: the reader's own page does not depend on it. */
export function useProgramPage(deploymentId: string | undefined) {
  const { client, scopeKey } = useScopedSdk();
  return useOptionalSdkQuery(
    deploymentId !== undefined,
    `${scopeKey}:program-page:${deploymentId ?? ''}`,
    async (signal): Promise<ProgramPage | null> => {
      const found = await client.GET(
        '/api/v1/public/deployments/{deploymentId}/program',
        { params: { path: { deploymentId: deploymentId ?? '' } }, signal },
      );
      if (!found.data) return null;
      const { settings, organizationName, offerings } = unwrap(
        await client.GET('/api/v1/public/programs/{programId}', {
          params: { path: { programId: found.data.programId } },
          signal,
        }),
      );
      const { minAge, maxAge } = settings.audience;
      return {
        organizationName:
          offerings.find((item) => item.deploymentId === deploymentId)
            ?.organizationName ?? organizationName,
        summary: settings.page.summary,
        ages:
          maxAge === null ? `${minAge} and older` : `${minAge} to ${maxAge}`,
        free: settings.pricing.priceModel === 'free',
      };
    },
  );
}
