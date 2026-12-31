import { useEffect } from 'react';
import { unwrap } from './api.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { rememberedOrigin } from './visit-origin.js';

const said = new Set<string>();

/**
 * Tells the school where someone who opened a program came from, when this
 * visit began on a public page. Said once for each offering in a tab. It never
 * delays the page, and an application does not depend on it.
 */
export function useProgramArrival(deploymentId: string | undefined): void {
  const { client, headers, scopeKey } = useScopedSdk();
  useEffect(() => {
    const origin = rememberedOrigin();
    const key = `${scopeKey}:${deploymentId ?? ''}`;
    if (!deploymentId || !origin || said.has(key)) return;
    said.add(key);
    void client
      .POST('/api/v1/me/program-arrivals', {
        headers,
        body: { deploymentId, origin },
      })
      .then(unwrap)
      .catch(() => {
        said.delete(key);
      });
  }, [client, deploymentId, headers, scopeKey]);
}
