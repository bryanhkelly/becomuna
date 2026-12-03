import pg from 'pg';
import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { ApiError, translateDatabaseError } from './errors.js';

const { Pool: PgPool } = pg;

export interface Sql {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<QueryResult<T>>;
}

export interface TransactionOptions {
  readOnly: boolean;
  actorPersonId?: string;
}

export interface DatabaseTarget {
  connectionString: string;
  runtimeRole: string;
  appRole: string;
  databaseName?: string;
  poolMax: number;
}

export interface Database {
  run<T>(
    options: TransactionOptions,
    work: (sql: Sql) => Promise<T>,
  ): Promise<T>;
  readiness(): Promise<{ ok: true } | { ok: false; reason: string }>;
  close(): Promise<void>;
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

  const run = async <T>(
    options: TransactionOptions,
    work: (sql: Sql) => Promise<T>,
  ): Promise<T> => {
    const client = await pool.connect();
    let released = false;
    const releaseHealthy = () => {
      if (!released) {
        released = true;
        client.release();
      }
    };
    try {
      await assertRuntimeSession(client, target);
      await client.query('BEGIN');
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
      const check = await client.query<{ login: string; actor: string | null }>(
        `SELECT current_user AS login,
                nullif(current_setting('becomuna.actor_person_id', true), '') AS actor`,
      );
      const row = check.rows[0];
      if (!row || row.login !== target.runtimeRole || row.actor) {
        discard(client, new Error('pooled session state leaked'));
        released = true;
      } else {
        releaseHealthy();
      }
      return value;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        discard(client, rollbackError);
        released = true;
        throw error instanceof ApiError ? error : translateDatabaseError(error);
      }
      throw error instanceof ApiError ? error : translateDatabaseError(error);
    } finally {
      releaseHealthy();
    }
  };

  return {
    run,
    async readiness() {
      const client = await pool.connect();
      try {
        await assertRuntimeSession(client, target);
        await client.query('BEGIN');
        await client.query(`SET LOCAL ROLE ${target.appRole}`);
        const probe = await client.query<{ ready: boolean }>(
          `SELECT to_regprocedure('becomuna_auth.open_oidc_session(text,text,text,timestamptz,uuid,uuid)') IS NOT NULL AS ready`,
        );
        await client.query('ROLLBACK');
        if (!probe.rows[0]?.ready) {
          return { ok: false, reason: 'schema' };
        }
        return { ok: true };
      } catch {
        try {
          await client.query('ROLLBACK');
        } catch {
          // The connection is discarded below when the probe itself failed.
        }
        return { ok: false, reason: 'database' };
      } finally {
        client.release();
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
