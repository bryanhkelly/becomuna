/**
 * The one disposable harness for API integration suites
 * (docs/engineering/TEST-ARCHITECTURE-STANDARD.md). It owns infrastructure
 * only: the disposable database, migrations, runtime role, infrastructure
 * seed, a synthetic OIDC provider and the running API. Business state is
 * created through the generated SDK, using the builders beside this file.
 */
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import {
  createBecomunaClient,
  credentialStore,
  type paths,
} from '../../../../../packages/sdk/src/index.js';
import { createApp } from '../../../src/app.js';
import { loadConfig } from '../../../src/config.js';

export const ISSUER = 'https://identity.test.becomuna.local';
export const AUDIENCE = 'becomuna-api';
const KEY_ID = 'foundation-test';
const PASSWORD = 'foundation-test';
/** Password of the synthetic runtime logins the harness and suites create. */
export const RUNTIME_PASSWORD = PASSWORD;
const RUNTIME_ROLE = 'becomuna_api_runtime';
const REPOSITORY = fileURLToPath(new URL('../../../../../', import.meta.url));
const FORBIDDEN = new Set([
  'becomuna_v1',
  'becomuna_dev',
  'becomuna_integration',
]);

/** Infrastructure seed every API suite starts from. */
export const FOUNDATION_SEED =
  'packages/database/schema/fixtures/api_foundation_seed.sql';

/** Skip option for suites that need a disposable database. */
export const disposableRun = {
  skip:
    process.env['BECOMUNA_DISPOSABLE'] === '1'
      ? false
      : 'disposable database not requested',
};

if (
  process.env['CI'] === 'true' &&
  process.env['BECOMUNA_DISPOSABLE'] !== '1'
) {
  throw new Error('CI must run the disposable API integration suite.');
}

export function assertDisposable(name: string): void {
  if (FORBIDDEN.has(name) || !name.startsWith('becomuna_test_')) {
    throw new Error(`Refusing to use database ${name}.`);
  }
  if (process.env['BECOMUNA_DISPOSABLE'] !== '1') {
    throw new Error('BECOMUNA_DISPOSABLE=1 is required.');
  }
}

function adminUrl(): string | undefined {
  return process.env['BECOMUNA_ADMIN_URL'];
}

function databaseUrl(base: string, database: string): string {
  const url = new URL(base);
  url.pathname = `/${database}`;
  return url.toString();
}

/** The API under test must use the server the harness made its database on. */
function serverPort(admin: string | undefined): string {
  return (admin && new URL(admin).port) || '5432';
}

const execFileAsync = promisify(execFile);

function adminCommand(
  database: string,
  sql: string,
  file?: string,
  variables: Readonly<Record<string, string>> = {},
): [string, string[]] {
  if (database !== 'postgres') {
    assertDisposable(database);
  }
  const prefix = [
    '-v',
    'ON_ERROR_STOP=1',
    '-X',
    ...Object.entries(variables).flatMap(([name, value]) => [
      '-v',
      `${name}=${value}`,
    ]),
  ];
  const command = file ? ['-f', file] : ['-At', '-c', sql];
  const admin = adminUrl();
  return admin
    ? ['psql', [...prefix, '-d', databaseUrl(admin, database), ...command]]
    : [
        'sudo',
        ['-u', 'postgres', 'psql', ...prefix, '-d', database, ...command],
      ];
}

/**
 * Runs SQL (or a file) as the disposable database's administrator. Variables
 * are passed to psql, for bootstrap files that read them.
 */
export function adminPsql(
  database: string,
  sql: string,
  file?: string,
  variables?: Readonly<Record<string, string>>,
): string {
  const [program, args] = adminCommand(database, sql, file, variables);
  return execFileSync(program, args, { encoding: 'utf8' }).replaceAll(
    '\r\n',
    '\n',
  );
}

/**
 * Runs administrator SQL without blocking the event loop, so a test can
 * issue restricted commands concurrently to prove they contend atomically.
 */
export async function adminPsqlAsync(
  database: string,
  sql: string,
): Promise<string> {
  const [program, args] = adminCommand(database, sql);
  const { stdout } = await execFileAsync(program, args, { encoding: 'utf8' });
  return stdout.replaceAll('\r\n', '\n');
}

export interface DisposableDatabase {
  readonly name: string;
  readonly runtimeUrl: string;
  /**
   * True when the harness provisions LOGIN roles itself (a local cluster);
   * false when an existing runtime URL was supplied for remote verification.
   */
  readonly provisionsLogins: boolean;
  /** Independent readback; returns trimmed psql output. */
  read: (sql: string) => string;
  /** Administrative SQL: infrastructure bootstrap only. */
  admin: (sql: string) => string;
}

/** Runs SQL as the administrator and returns trimmed unaligned output. */
export function adminRead(database: string, sql: string): string {
  return adminPsql(database, sql).trim();
}

/** Applies every migration through the canonical runner. */
function migrate(name: string): void {
  const admin = adminUrl();
  execFileSync(process.execPath, ['scripts/db-migrate.mjs'], {
    cwd: REPOSITORY,
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: admin
        ? databaseUrl(admin, name)
        : `postgresql:///${name}`,
      BECOMUNA_ALLOW_DATABASE_MIGRATION: '1',
    },
    stdio: 'inherit',
  });
}

/** Identifies the exact runner, manifest, wrappers and artifacts applied. */
function migrationDigest(): string {
  const migrations = pathToFileURL(
    `${REPOSITORY}packages/database/schema/migrations/`,
  );
  const manifest = readFileSync(new URL('manifest.json', migrations));
  const entries = (
    JSON.parse(manifest.toString('utf8')) as {
      migrations: { sql: string; artifact: string }[];
    }
  ).migrations;
  const hash = createHash('sha256')
    .update(readFileSync(`${REPOSITORY}scripts/db-migrate.mjs`))
    .update(manifest);
  for (const { sql, artifact } of entries) {
    hash.update(readFileSync(new URL(sql, migrations)));
    hash.update(readFileSync(new URL(artifact, migrations)));
  }
  return hash.digest('hex').slice(0, 16);
}

/**
 * A database holding only the migrations, which each suite copies instead of
 * replaying them. Any change to a migration names a new template. It takes
 * its name only once every migration has applied, so a failed or interrupted
 * run is never copied.
 */
function migratedTemplate(): string {
  const template = `becomuna_test_template_${migrationDigest()}`;
  const exists = () =>
    adminRead(
      'postgres',
      `SELECT count(*) FROM pg_database WHERE datname = '${template}'`,
    ) === '1';
  if (exists()) return template;
  const building = `becomuna_test_building_${process.pid}`;
  adminPsql('postgres', `DROP DATABASE IF EXISTS ${building} WITH (FORCE)`);
  adminPsql('postgres', `CREATE DATABASE ${building}`);
  migrate(building);
  try {
    adminPsql('postgres', `ALTER DATABASE ${building} RENAME TO ${template}`);
  } catch (error) {
    // Another process finished the same template first.
    if (!exists()) throw error;
    adminPsql('postgres', `DROP DATABASE ${building} WITH (FORCE)`);
  }
  return template;
}

/**
 * Drops and recreates the database from the migrated template, provisions the
 * runtime role and applies the foundation infrastructure bootstrap. Business
 * state is created through the API, never by additional seed files.
 */
export function resetDisposableDatabase(name: string): DisposableDatabase {
  assertDisposable(name);
  const admin = adminUrl();
  const suppliedRuntime = process.env['BECOMUNA_RUNTIME_URL'];
  if (suppliedRuntime && !admin) {
    throw new Error('An explicit admin URL is required with a runtime URL.');
  }
  if (
    admin &&
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(admin).hostname) &&
    !suppliedRuntime
  ) {
    throw new Error('Remote verification requires an existing runtime URL.');
  }
  adminPsql('postgres', `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  if (suppliedRuntime) {
    adminPsql('postgres', `CREATE DATABASE ${name}`);
    migrate(name);
  } else {
    adminPsql(
      'postgres',
      `CREATE DATABASE ${name} TEMPLATE ${migratedTemplate()}`,
    );
  }
  if (suppliedRuntime) {
    adminPsql(name, `GRANT CONNECT ON DATABASE ${name} TO ${RUNTIME_ROLE}`);
  } else {
    adminPsql(
      name,
      `DO $$ BEGIN
         CREATE ROLE ${RUNTIME_ROLE} LOGIN PASSWORD '${PASSWORD}'
           NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
       EXCEPTION WHEN duplicate_object THEN
         ALTER ROLE ${RUNTIME_ROLE} PASSWORD '${PASSWORD}';
       END $$;
       GRANT becomuna_app TO ${RUNTIME_ROLE};
       GRANT CONNECT ON DATABASE ${name} TO ${RUNTIME_ROLE};`,
    );
  }
  adminPsql(name, '', `${REPOSITORY}${FOUNDATION_SEED}`);
  return {
    name,
    runtimeUrl: suppliedRuntime
      ? databaseUrl(suppliedRuntime, name)
      : `postgresql://${RUNTIME_ROLE}:${PASSWORD}@127.0.0.1:${serverPort(admin)}/${name}`,
    provisionsLogins: !suppliedRuntime,
    read: (sql) => adminPsql(name, sql).trim(),
    admin: (sql) => adminPsql(name, sql),
  };
}

export async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind a TCP port.');
  }
  return address.port;
}

export interface IdentityProvider {
  readonly jwksUri: string;
  /** Signs a synthetic OIDC ID token for a seeded subject. */
  sign: (subject: string, audience?: string) => Promise<string>;
  /** Signs a synthetic OIDC ID token with explicit claims (sub, email, ...). */
  signClaims: (
    claims: Record<string, string | boolean>,
    audience?: string,
  ) => Promise<string>;
  close: () => Promise<void>;
}

/** A synthetic OIDC issuer publishing one RS256 key over JWKS. */
export async function startIdentityProvider(): Promise<IdentityProvider> {
  const { publicKey, privateKey } = await generateKeyPair('RS256', {
    extractable: true,
  });
  const published: JWK = {
    ...(await exportJWK(publicKey)),
    alg: 'RS256',
    use: 'sig',
    kid: KEY_ID,
  };
  const server = createServer((request, response) => {
    if (request.url === '/jwks') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ keys: [published] }));
      return;
    }
    response.statusCode = 404;
    response.end();
  });
  const port = await listen(server);
  const signClaims = (
    claims: Record<string, string | boolean>,
    audience = AUDIENCE,
  ) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: KEY_ID })
      .setIssuer(ISSUER)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);
  return {
    jwksUri: `http://127.0.0.1:${port}/jwks`,
    sign: (subject, audience = AUDIENCE) =>
      signClaims({ sub: subject }, audience),
    signClaims,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

export type AppOptions = NonNullable<Parameters<typeof createApp>[1]>;
type SessionCreated =
  paths['/api/v1/auth/sessions']['post']['responses'][201]['content']['application/json'];

export interface DisposableApi {
  readonly database: DisposableDatabase;
  readonly identity: IdentityProvider;
  /** The running Fastify instance, for raw-transport assertions via inject. */
  readonly app: Awaited<ReturnType<typeof createApp>>;
  readonly baseUrl: string;
  readonly client: ReturnType<typeof createBecomunaClient>;
  readonly credentials: ReturnType<typeof credentialStore>;
  /**
   * Starts an authenticated session for a seeded subject. An organization,
   * when given, is selected as the session is created.
   */
  signIn: (subject: string, organizationId?: string) => Promise<SessionCreated>;
  /** Default organization header for subsequent requests; undefined clears it. */
  selectOrganization: (organizationId: string | undefined) => void;
  /**
   * Starts another API process on the same database and identity provider,
   * for example a restart after closing this one, or a differently configured
   * deployment running alongside it. Closing it leaves the database and
   * identity provider to the original.
   */
  spawn: (app?: AppOptions) => Promise<DisposableApi>;
  /**
   * Stops this API process and starts a new one with the same configuration
   * on the same database, to prove state survives a restart.
   */
  restart: () => Promise<DisposableApi>;
  close: () => Promise<void>;
}

/**
 * Resets the database, starts the identity provider and the API, and
 * returns an SDK client that signs in through the canonical auth endpoint.
 */
export async function startDisposableApi(options: {
  database: string;
  poolMax?: number;
  /** App options, or a function that builds them once the database exists. */
  app?: AppOptions | ((database: DisposableDatabase) => AppOptions);
  /** The web app's origin, which public website pages are built for. */
  publicAppOrigin?: string;
}): Promise<DisposableApi> {
  const database = resetDisposableDatabase(options.database);
  const appOptions =
    typeof options.app === 'function' ? options.app(database) : options.app;
  const identity = await startIdentityProvider();
  return launch(
    database,
    identity,
    options.poolMax ?? 4,
    appOptions,
    true,
    options.publicAppOrigin,
  );
}

async function launch(
  database: DisposableDatabase,
  identity: IdentityProvider,
  poolMax: number,
  appOptions: AppOptions | undefined,
  ownsIdentity: boolean,
  publicAppOrigin?: string,
): Promise<DisposableApi> {
  const app = await createApp(
    loadConfig({
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000',
      LOG_LEVEL: 'fatal',
      DATABASE_URL: database.runtimeUrl,
      DATABASE_NAME: database.name,
      DB_POOL_MAX: String(poolMax),
      OIDC_ISSUER: ISSUER,
      OIDC_AUDIENCE: AUDIENCE,
      OIDC_JWKS_URI: identity.jwksUri,
      ...(publicAppOrigin ? { PUBLIC_APP_ORIGIN: publicAppOrigin } : {}),
    }),
    appOptions,
  );
  await app.listen({ host: '127.0.0.1', port: 0 });
  const bound = app.server.address();
  if (!bound || typeof bound === 'string') {
    throw new Error('API did not bind a TCP port.');
  }
  const baseUrl = `http://127.0.0.1:${bound.port}`;
  const credentials = credentialStore();
  const client = createBecomunaClient({
    baseUrl,
    accessToken: credentials.accessToken,
  });
  let organization: string | undefined;
  client.use({
    onRequest({ request }) {
      if (organization && !request.headers.has('x-becomuna-organization')) {
        request.headers.set('x-becomuna-organization', organization);
      }
      return request;
    },
  });
  return {
    database,
    identity,
    app,
    baseUrl,
    client,
    credentials,
    async signIn(subject, organizationId) {
      organization = undefined;
      const created = await client.POST('/api/v1/auth/sessions', {
        body: { idToken: await identity.sign(subject) },
        ...(organizationId
          ? { headers: { 'X-Becomuna-Organization': organizationId } }
          : {}),
      });
      assert.equal(created.response.status, 201, JSON.stringify(created.error));
      const credential = created.data?.credential ?? '';
      assert.notEqual(credential, '');
      credentials.replace(credential);
      return { ...created.data, credential } as SessionCreated;
    },
    selectOrganization(organizationId) {
      organization = organizationId;
    },
    spawn: (options) =>
      launch(database, identity, poolMax, options, false, publicAppOrigin),
    async restart() {
      await app.close();
      return launch(
        database,
        identity,
        poolMax,
        appOptions,
        ownsIdentity,
        publicAppOrigin,
      );
    },
    async close() {
      await app.close();
      if (ownsIdentity) {
        await identity.close();
      }
    },
  };
}
