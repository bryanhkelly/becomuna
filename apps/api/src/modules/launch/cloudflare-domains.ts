import { z } from 'zod';
import type { DomainProvider, DomainReceipt } from './domain-provider.js';

const identifier = /^[a-f0-9]{32}$/;
const hostnamePattern =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const hostnameSchema = z.object({
  id: z.string().regex(identifier),
  hostname: z.string(),
  status: z.string(),
  ssl: z.object({ status: z.string() }),
  ownership_verification: z
    .object({ name: z.string(), type: z.string(), value: z.string() })
    .optional(),
});
const responseSchema = z.object({
  success: z.literal(true),
  result: hostnameSchema,
});
const searchSchema = z.object({
  success: z.literal(true),
  result: z.array(hostnameSchema),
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
  config: { apiToken: string; zoneId: string; target: string },
  request: typeof fetch = fetch,
): DomainProvider {
  const { apiToken, zoneId, target } = config;
  if (!apiToken.trim() || /\s/.test(apiToken) || !identifier.test(zoneId)) {
    throw new Error('Domain provider configuration is invalid');
  }
  validateHostname(target);
  // Its parent is the platform's own domain, which no site may connect.
  if (target.split('.').length < 3) {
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
      // The site's one CNAME record proves the domain and its certificate.
      ssl: { method: 'http', type: 'dv' },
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

  /** The provider's reference for a hostname, or null when it has none. */
  async function find(hostname: string): Promise<string | null> {
    validateHostname(hostname);
    try {
      const response = await request(endpoint + '?hostname=' + hostname, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
        headers: { Authorization: 'Bearer ' + apiToken },
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error('Provider request failed');
      }
      const { result } = searchSchema.parse(await response.json());
      return result.find((item) => item.hostname === hostname)?.id ?? null;
    } catch {
      throw new Error('Domain provider outcome unconfirmed');
    }
  }

  return {
    name: 'cloudflare',
    target,
    // Looking first means a registration whose answer was lost is found again.
    ensure: async (hostname) =>
      execute(hostname, (await find(hostname)) ?? undefined),
    provision: (hostname) => execute(hostname),
    inspect: (reference, hostname) => execute(hostname, reference),
  };
}
