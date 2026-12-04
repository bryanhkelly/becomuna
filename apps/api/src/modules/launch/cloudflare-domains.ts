import { z } from 'zod';
import type { DomainProvider, DomainReceipt } from './domain-provider.js';

const identifier = /^[a-f0-9]{32}$/;
const hostnamePattern =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const responseSchema = z.object({
  success: z.literal(true),
  result: z.object({
    id: z.string().regex(identifier),
    hostname: z.string(),
    status: z.string(),
    ssl: z.object({ status: z.string() }),
    ownership_verification: z
      .object({ name: z.string(), type: z.string(), value: z.string() })
      .optional(),
  }),
});

function validateHostname(hostname: string): void {
  if (hostname.length > 253 || !hostnamePattern.test(hostname)) {
    throw new Error('Domain hostname is invalid');
  }
}

/** Cloudflare for SaaS custom hostnames, within one configured zone.
 * The owner must persist and reconcile uncertain provisioning before retry.
 */
export function createCloudflareDomainProvider(
  config: { apiToken: string; zoneId: string },
  request: typeof fetch = fetch,
): DomainProvider {
  const { apiToken, zoneId } = config;
  if (!apiToken.trim() || /\s/.test(apiToken) || !identifier.test(zoneId)) {
    throw new Error('Domain provider configuration is invalid');
  }
  const base = 'https://api.cloudflare.com/client/v4/zones/';
  const endpoint = base + zoneId + '/custom_hostnames';

  async function execute(
    hostname: string,
    reference?: string,
  ): Promise<DomainReceipt> {
    validateHostname(hostname);
    if (reference !== undefined && !identifier.test(reference)) {
      throw new Error('Domain reference is invalid');
    }
    const body = JSON.stringify({
      hostname,
      ssl: { method: 'txt', type: 'dv' },
    });
    try {
      const response = await request(
        reference ? endpoint + '/' + reference : endpoint,
        {
          method: reference ? 'GET' : 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(30_000),
          headers: {
            Authorization: 'Bearer ' + apiToken,
            'Content-Type': 'application/json',
          },
          ...(reference ? {} : { body }),
        },
      );
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error('Provider request failed');
      }
      const { result } = responseSchema.parse(await response.json());
      if (
        result.hostname !== hostname ||
        (reference !== undefined && reference !== result.id)
      ) {
        throw new Error('Provider correlation failed');
      }
      return {
        provider: 'cloudflare',
        reference: result.id,
        hostname,
        hostnameStatus: result.status,
        certificateStatus: result.ssl.status,
        ...(result.ownership_verification
          ? { ownershipRecord: result.ownership_verification }
          : {}),
      };
    } catch {
      throw new Error('Domain provider outcome unconfirmed');
    }
  }

  return {
    name: 'cloudflare',
    provision: (hostname) => execute(hostname),
    inspect: (reference, hostname) => execute(hostname, reference),
  };
}
