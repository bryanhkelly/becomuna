import { z } from 'zod';
import { filledSettings } from './foundation/service-settings.js';

const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const;

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const configSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    LOG_LEVEL: z.enum(logLevels).default('info'),
    DATABASE_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
    DATABASE_NAME: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    RUNTIME_ROLE: z
      .string()
      .regex(/^[a-z_][a-z0-9_]*$/)
      .default('becomuna_api_runtime'),
    APP_ROLE: z
      .string()
      .regex(/^[a-z_][a-z0-9_]*$/)
      .default('becomuna_app'),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(20).default(4),
    CORS_ORIGINS: z.string().default(''),
    // Proxies in front of the API whose X-Forwarded-For is believed: a hop
    // count (4 with a further CDN in front of Render) or
    // a comma-separated list of proxy addresses or CIDRs. Unset trusts the
    // three in front of every Render service, none elsewhere. Without it every client shares the
    // proxy's address, and the per-address sign-in limit locks out everyone.
    TRUST_PROXY: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(
          /^(?:[0-5]|[0-9a-fA-F.:/]+(?:\s*,\s*[0-9a-fA-F.:/]+)*)$/,
          'must be a hop count from 0 to 5 or a list of addresses or CIDRs',
        )
        .optional(),
    ),
    // Set by Render on its services.
    RENDER: z.preprocess(emptyToUndefined, z.string().optional()),
    // Bare HTTPS origin of the Becomuna web application. Public websites
    // link offerings there (/discover/{id}); unset embeds no offerings.
    PUBLIC_APP_ORIGIN: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .url()
        .refine((value) => {
          const url = new URL(value);
          return (
            url.protocol === 'https:' &&
            url.origin === value.replace(/\/$/, '') &&
            !url.username &&
            !url.password
          );
        }, 'must be a bare HTTPS origin')
        .transform((value) => new URL(value).origin)
        .optional(),
    ),
    // Signs open inquiry forms on public websites. Unset, each start makes its
    // own, so a restart asks visitors with an open form to reload it. Startup
    // warns and readiness reports it, but neither fails.
    WEBSITE_INQUIRY_SECRET: z.preprocess(
      emptyToUndefined,
      z.string().min(32).optional(),
    ),
    // Domain whose subdomains are sites' default addresses, such as
    // school.example.com for example.com. Unset, sites have none.
    SITE_ADDRESS_DOMAIN: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .max(189)
        .regex(
          /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
          'must be a lowercase domain name',
        )
        .optional(),
    ),
    OIDC_ISSUER: z.preprocess(emptyToUndefined, z.string().url().optional()),
    OIDC_AUDIENCE: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    OIDC_JWKS_URI: z.preprocess(emptyToUndefined, z.string().url().optional()),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV !== 'production') {
      return;
    }
    for (const key of ['DATABASE_URL'] as const) {
      if (!value[key]) {
        context.addIssue({
          code: 'custom',
          path: [key],
          message: 'is required in production',
        });
      }
    }
  });

export type Config = z.infer<typeof configSchema>;

export function loadConfig(
  environment: NodeJS.ProcessEnv = process.env,
): Config {
  const result = configSchema.safeParse(filledSettings(environment));
  if (!result.success) {
    throw new Error(
      `Invalid environment configuration: ${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}

/** Counted on the live service on 2027-01-02, as `forwardedHops` in its log. */
const renderHops = 3;

/** Fastify's trustProxy for the configured proxies in front of the API: a
 * hop count trusts that many proxies nearest the API, so a client cannot
 * choose its address by prefixing X-Forwarded-For. */
export function proxyTrust(
  config: Config,
): false | string[] | ((address: string, hop: number) => boolean) {
  const value = config.TRUST_PROXY;
  const hops =
    value === undefined
      ? config.RENDER === 'true'
        ? renderHops
        : 0
      : /^[0-5]$/.test(value)
        ? Number(value)
        : undefined;
  if (hops !== undefined) {
    return hops === 0 ? false : (_address, hop) => hop < hops;
  }
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function identityConfigured(config: Config): config is Config & {
  OIDC_ISSUER: string;
  OIDC_AUDIENCE: string;
  OIDC_JWKS_URI: string;
} {
  return Boolean(
    config.OIDC_ISSUER && config.OIDC_AUDIENCE && config.OIDC_JWKS_URI,
  );
}
