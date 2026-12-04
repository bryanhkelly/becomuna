import { createCloudflareDomainProvider } from './cloudflare-domains.js';
import type { DomainProvider } from './domain-provider.js';

export function loadDomainProvider(
  env: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): DomainProvider | undefined {
  const selected = env['DOMAIN_PROVIDER'];
  const apiToken = env['CLOUDFLARE_DOMAIN_API_TOKEN'];
  const zoneId = env['CLOUDFLARE_DOMAIN_ZONE_ID'];
  if ([selected, apiToken, zoneId].every((value) => value === undefined)) {
    return undefined;
  }
  if ((selected ?? 'cloudflare') !== 'cloudflare') {
    throw new Error('Domain provider is unsupported');
  }
  if (!apiToken || !zoneId) {
    throw new Error('Domain provider configuration is incomplete');
  }
  return createCloudflareDomainProvider({ apiToken, zoneId }, request);
}
