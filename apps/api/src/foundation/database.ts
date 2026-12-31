import pg from 'pg';
import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { ApiError, translateDatabaseError } from './errors.js';
import { migrationCatalog, type MigrationPin } from './migration-state.js';

const { Pool: PgPool } = pg;

export interface Sql {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<QueryResult<T>>;
}

export interface TransactionOptions {
  readOnly: boolean;
  isolation?: 'serializable';
  actorPersonId?: string;
}

export interface DatabaseTarget {
  connectionString: string;
  runtimeRole: string;
  appRole: string;
  databaseName?: string;
  poolMax: number;
  allowOidcReadiness?: boolean;
}

export interface Database {
  run<T>(
    options: TransactionOptions,
    work: (sql: Sql) => Promise<T>,
  ): Promise<T>;
  readiness(): Promise<Readiness>;
  /** Connections open and idle, and requests waiting for one, right now. */
  connections?(): { open: number; idle: number; waiting: number };
  close(): Promise<void>;
}

/**
 * Why the API cannot serve yet. For the log only, never a response: it names
 * migration versions and error codes, never connection details or messages.
 */
export type Readiness =
  | {
      ok: true;
      /**
       * Release-first catalog migrations not yet applied: the API may serve
       * before them, and whoever applies migrations still has to.
       */
      awaitingMigrations?: string[];
    }
  | {
      ok: false;
      reason: string;
      /** Catalog versions absent from, or differing in, the migration ledger. */
      pendingMigrations?: string[];
      /** SQLSTATE or Node network code of the failure. */
      errorCode?: string;
    };

const PENDING_MIGRATIONS_REPORTED = 20;

function failureCode(error: unknown): { errorCode?: string } {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? error.code
      : undefined;
  return typeof code === 'string' &&
    /^(?:[0-9A-Z]{5}|E[A-Z_]{2,30})$/.test(code)
    ? { errorCode: code }
    : {};
}

/**
 * Compares the catalog with the migration ledger. `pending` names catalog
 * versions the ledger lacks or records with different checksums, which make
 * the API unready. `awaiting` names the exception: a trailing run of
 * release-first migrations the ledger does not record at all, which the
 * register applies only after the API that lists them is released.
 */
export function migrationLedgerState(
  catalog: readonly MigrationPin[],
  ledger: readonly {
    version: string;
    model_sha256: string;
    schema_sha256: string;
  }[],
): { pending: string[]; awaiting: string[] } {
  const recordedVersions = new Set(ledger.map((row) => row.version));
  const recorded = new Set(
    ledger.map(
      (row) => `${row.version}|${row.model_sha256}|${row.schema_sha256}`,
    ),
  );
  let tail = catalog.length;
  for (let last = catalog.at(-1); last; last = catalog[tail - 1]) {
    if (last.releaseFirst !== true || recordedVersions.has(last.version)) break;
    tail -= 1;
  }
  const missing = (migration: MigrationPin) =>
    !recorded.has(
      `${migration.version}|${migration.modelSha256}|${migration.schemaSha256}`,
    );
  return {
    pending: catalog
      .slice(0, tail)
      .filter(missing)
      .map((migration) => migration.version)
      .slice(0, PENDING_MIGRATIONS_REPORTED),
    awaiting: catalog.slice(tail).map((migration) => migration.version),
  };
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

function assertIdentifier(value: string, label: string): void {
  if (!IDENTIFIER.test(value)) {
    throw new Error(`Unsafe ${label}.`);
  }
}

async function assertRuntimeSession(
  client: PoolClient,
  target: DatabaseTarget,
): Promise<void> {
  const result = await client.query<{
    login: string;
    database_name: string;
    privileged: boolean;
  }>(
    `SELECT current_user AS login,
            current_database() AS database_name,
            EXISTS (
              SELECT 1 FROM pg_roles
              WHERE rolname = current_user
                AND (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole)
            ) AS privileged`,
  );
  const row = result.rows[0];
  if (!row || row.login !== target.runtimeRole || row.privileged) {
    throw new ApiError(
      503,
      'unavailable',
      'The runtime database is unavailable.',
    );
  }
  if (target.databaseName && row.database_name !== target.databaseName) {
    throw new ApiError(
      503,
      'unavailable',
      'The runtime database is unavailable.',
    );
  }
}

function discard(client: PoolClient, error: unknown): void {
  client.release(
    error instanceof Error ? error : new Error('connection discarded'),
  );
}

/** A transaction left waiting this long holds its locks for nobody. */
const idleTransactionTimeout = '60s';

export function createDatabase(target: DatabaseTarget): Database {
  assertIdentifier(target.runtimeRole, 'runtime role');
  assertIdentifier(target.appRole, 'application role');
  const pool: Pool = new PgPool({
    connectionString: target.connectionString,
    max: target.poolMax,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 10_000,
    statement_timeout: 8_000,
    application_name: 'becomuna-api',
  });
  // pg-pool has already removed a failed idle connection when it emits
  // this event. Handle it here so an idle network failure cannot become an
  // unhandled EventEmitter error and terminate the process. Never log the
  // connection string, query, or provider error message.
  pool.on('error', (error: unknown) => {
    process.stderr.write(
      JSON.stringify({
        event: 'database_idle_connection_failed',
        ...failureCode(error),
      }) + '\n',
    );
  });

  // The pool handles errors only while a connection is idle. One lost between
  // two statements of a transaction reports it on the connection itself, and
  // unhandled that would end the whole process instead of one request.
  const lost = new WeakSet<PoolClient>();
  pool.on('connect', (client) => {
    client.on('error', (error: unknown) => {
      if (lost.has(client)) return;
      lost.add(client);
      process.stderr.write(
        JSON.stringify({
          event: 'database_connection_lost',
          ...failureCode(error),
        }) + '\n',
      );
    });
  });

  const pooledClean = async (client: PoolClient): Promise<boolean> => {
    try {
      const check = await client.query<{ login: string; actor: string | null }>(
        `SELECT current_user AS login,
                nullif(current_setting('becomuna.actor_person_id', true), '') AS actor`,
      );
      const row = check.rows[0];
      return Boolean(row && row.login === target.runtimeRole && !row.actor);
    } catch {
      return false;
    }
  };

  const run = async <T>(
    options: TransactionOptions,
    work: (sql: Sql) => Promise<T>,
  ): Promise<T> => {
    let client: PoolClient;
    try {
      client = await pool.connect();
    } catch {
      throw new ApiError(
        503,
        'unavailable',
        'The runtime database is unavailable.',
      );
    }
    let released = false;
    const releaseHealthy = () => {
      if (!released) {
        released = true;
        client.release();
      }
    };
    const discardNow = (error: unknown) => {
      if (!released) {
        released = true;
        discard(client, error);
      }
    };
    try {
      await assertRuntimeSession(client, target);
      // SET LOCAL ends with the transaction, so it is safe behind a pooler.
      // Compiling a query (JIT) costs a short read more than it saves: about
      // a second on the calendar. It is off here only, not on the database.
      await client.query(
        `BEGIN${options.isolation === 'serializable' ? ' ISOLATION LEVEL SERIALIZABLE' : ''}; SET LOCAL idle_in_transaction_session_timeout = '${idleTransactionTimeout}'; SET LOCAL jit = off`,
      );
      if (options.readOnly) {
        await client.query('SET TRANSACTION READ ONLY');
      }
      await client.query(`SET LOCAL ROLE ${target.appRole}`);
      if (options.actorPersonId) {
        await client.query(
          `SELECT set_config('becomuna.actor_person_id', $1, true)`,
          [options.actorPersonId],
        );
      }
      const sql: Sql = {
        query: (text, values) => client.query(text, values ? [...values] : []),
      };
      const value = await work(sql);
      await client.query('COMMIT');
      if (await pooledClean(client)) {
        releaseHealthy();
      } else {
        discardNow(new Error('pooled session state leaked'));
      }
      return value;
    } catch (error) {
      const translated = lost.has(client)
        ? new ApiError(
            503,
            'unavailable',
            'The runtime database is unavailable.',
          )
        : error instanceof ApiError
          ? error
          : translateDatabaseError(error);
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        discardNow(rollbackError);
        throw translated;
      }
      if (!(await pooledClean(client))) {
        discardNow(new Error('pooled session state leaked after rollback'));
      }
      throw translated;
    } finally {
      releaseHealthy();
    }
  };

  return {
    run,
    connections: () => ({
      open: pool.totalCount,
      idle: pool.idleCount,
      waiting: pool.waitingCount,
    }),
    async readiness(): Promise<Readiness> {
      let client: PoolClient;
      try {
        client = await pool.connect();
      } catch (error) {
        return { ok: false, reason: 'database', ...failureCode(error) };
      }
      let released = false;
      const releaseHealthy = () => {
        if (!released) {
          released = true;
          client.release();
        }
      };
      const discardNow = (error: unknown) => {
        if (!released) {
          released = true;
          discard(client, error);
        }
      };
      try {
        await assertRuntimeSession(client, target);
        await client.query('BEGIN');
        await client.query(`SET LOCAL ROLE ${target.appRole}`);
        const ledger = await client.query<{
          version: string;
          model_sha256: string;
          schema_sha256: string;
        }>(
          'SELECT version, model_sha256, schema_sha256 FROM becomuna_migration_history',
        );
        const { pending, awaiting } = migrationLedgerState(
          migrationCatalog(),
          ledger.rows,
        );
        const probe = await client.query<{ ready: boolean }>(
          `SELECT
             session_user = $1
             AND current_user = $2
             AND (
               COALESCE(has_function_privilege(current_user,
                 to_regprocedure('becomuna_auth.open_native_session(text,text,text,timestamptz,uuid,uuid)'), 'EXECUTE'), false)
               OR (${target.allowOidcReadiness === true} AND COALESCE(has_function_privilege(current_user,
                 to_regprocedure('becomuna_auth.open_oidc_session(text,text,text,timestamptz,uuid,uuid)'), 'EXECUTE'), false))
             )
             AND NOT has_table_privilege(current_user, 'public.persons', 'INSERT')
             AS ready`,
          [target.runtimeRole, target.appRole],
        );
        const ready = pending.length === 0 && probe.rows[0]?.ready === true;
        await client.query('ROLLBACK');
        if (!(await pooledClean(client))) {
          discardNow(new Error('readiness cleanup failed'));
          return { ok: false, reason: 'database' };
        }
        releaseHealthy();
        if (ready) {
          return awaiting.length === 0
            ? { ok: true }
            : { ok: true, awaitingMigrations: awaiting };
        }
        // An empty list means every migration is recorded and the runtime
        // role or its privileges are what fail the probe.
        return { ok: false, reason: 'schema', pendingMigrations: pending };
      } catch (error) {
        try {
          await client.query('ROLLBACK');
          if (await pooledClean(client)) {
            releaseHealthy();
          } else {
            discardNow(new Error('readiness cleanup failed'));
          }
        } catch (error) {
          discardNow(error);
        }
        return { ok: false, reason: 'database', ...failureCode(error) };
      } finally {
        if (!released) {
          discardNow(new Error('readiness connection was not cleaned'));
        }
      }
    },
    async close() {
      await pool.end();
    },
  };
}

export function emptyDatabase(): Database {
  const unavailable = (): Promise<never> =>
    Promise.reject(
      new ApiError(503, 'unavailable', 'The runtime database is unavailable.'),
    );
  return {
    run: unavailable,
    readiness: () => Promise.resolve({ ok: false, reason: 'missing' }),
    close: () => Promise.resolve(),
  };
}
