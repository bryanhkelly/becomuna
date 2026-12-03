import { z } from 'zod';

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
    OIDC_ISSUER: z.preprocess(emptyToUndefined, z.string().url().optional()),
    OIDC_AUDIENCE: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    OIDC_JWKS_URI: z.preprocess(emptyToUndefined, z.string().url().optional()),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV !== 'production') {
      return;
    }
    for (const key of [
      'DATABASE_URL',
      'OIDC_ISSUER',
      'OIDC_AUDIENCE',
      'OIDC_JWKS_URI',
    ] as const) {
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
  const result = configSchema.safeParse(environment);
  if (!result.success) {
    throw new Error(
      `Invalid environment configuration: ${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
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
