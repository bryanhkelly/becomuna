import { createCloudflareDomainProvider } from './cloudflare-domains.js';
import type { DomainProvider } from './domain-provider.js';
import {
  filledSettings,
  requiredSettings,
  ServiceSettingsError,
} from '../../foundation/service-settings.js';

export function loadDomainProvider(
  settings: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): DomainProvider | undefined {
  const env = filledSettings(settings);
  const selected = env['DOMAIN_PROVIDER'];
  const apiToken = env['CLOUDFLARE_DOMAIN_API_TOKEN'];
  const zoneId = env['CLOUDFLARE_DOMAIN_ZONE_ID'];
  const target = env['CLOUDFLARE_DOMAIN_TARGET'];
  if (
    [selected, apiToken, zoneId, target].every((value) => value === undefined)
  ) {
    return undefined;
  }
  if ((selected ?? 'cloudflare') !== 'cloudflare') {
    throw new ServiceSettingsError(
      'Domain provider is unsupported: DOMAIN_PROVIDER must be cloudflare',
    );
  }
  const required = requiredSettings('Domain provider', env, [
    'CLOUDFLARE_DOMAIN_API_TOKEN',
    'CLOUDFLARE_DOMAIN_ZONE_ID',
    'CLOUDFLARE_DOMAIN_TARGET',
  ]);
  return createCloudflareDomainProvider(
    {
      apiToken: required.CLOUDFLARE_DOMAIN_API_TOKEN,
      zoneId: required.CLOUDFLARE_DOMAIN_ZONE_ID,
      target: required.CLOUDFLARE_DOMAIN_TARGET,
    },
    request,
  );
}
