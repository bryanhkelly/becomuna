import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import {
  becomunaError,
  createBecomunaClient,
  credentialStore,
  iterateCollection,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createDatabase } from '../../src/foundation/database.js';

const DATABASE = 'becomuna_test_api';
const ISSUER = 'https://identity.test.becomuna.local';
const AUDIENCE = 'becomuna-api';
const PASSWORD = 'foundation-test';
const suppliedRuntimeUrl = process.env['BECOMUNA_RUNTIME_URL'];
const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const runtimeUrl = suppliedRuntimeUrl
  ? (() => {
      const url = new URL(suppliedRuntimeUrl);
      url.pathname = `/${DATABASE}`;
      return url.toString();
    })()
  : `postgresql://becomuna_api_runtime:${PASSWORD}@127.0.0.1:5432/${DATABASE}`;
const IDS = {
  harbor: 'f1000000-0000-4000-8000-000000000001',
  fields: 'f1000000-0000-4000-8000-000000000002',
  unrelated: 'f1000000-0000-4000-8000-000000000003',
  writing: 'f1000000-0000-4000-8000-000000000030',
  reading: 'f1000000-0000-4000-8000-000000000031',
  composition: 'f1000000-0000-4000-8000-000000000032',
  ada: 'f1000000-0000-4000-8000-000000000020',
  grace: 'f1000000-0000-4000-8000-000000000021',
  ruth: 'f1000000-0000-4000-8000-000000000022',
  assignment: 'f1000000-0000-4000-8000-000000000049',
  slotA: 'f1000000-0000-4000-8000-000000000051',
  slotB: 'f1000000-0000-4000-8000-000000000052',
  slotC: 'f1000000-0000-4000-8000-000000000053',
  selfGuardian: 'f1000000-0000-4000-8000-0000000000b2',
  delegated: 'f1000000-0000-4000-8000-0000000000b3',
  teacherSelf: 'f1000000-0000-4000-8000-0000000000b1',
  invoice: 'f1000000-0000-4000-8000-000000000060',
  voidInvoice: 'f1000000-0000-4000-8000-000000000066',
  orgInvoice: 'f1000000-0000-4000-8000-000000000068',
  otherInvoice: 'f1000000-0000-4000-8000-000000000069',
} as const;

const forbidden = new Set([
  'becomuna_v1',
  'becomuna_dev',
  'becomuna_integration',
]);

function assertDisposable(name: string): void {
  if (forbidden.has(name) || !name.startsWith('becomuna_test_')) {
    throw new Error(`Refusing to use database ${name}.`);
  }
  if (process.env['BECOMUNA_DISPOSABLE'] !== '1') {
    throw new Error('BECOMUNA_DISPOSABLE=1 is required.');
  }
}

function psql(database: string, sql: string, file?: string): string {
  if (database !== 'postgres') {
    assertDisposable(database);
  }
  const command = file ? ['-f', file] : ['-At', '-c', sql];
  const prefix = ['-v', 'ON_ERROR_STOP=1', '-X'];
  if (process.env['BECOMUNA_ADMIN_URL']) {
    const url = new URL(process.env['BECOMUNA_ADMIN_URL']);
    url.pathname = `/${database}`;
    return execFileSync('psql', [...prefix, '-d', url.toString(), ...command], {
      encoding: 'utf8',
    }).replaceAll('\r\n', '\n');
  }
  return execFileSync(
    'sudo',
    ['-u', 'postgres', 'psql', ...prefix, '-d', database, ...command],
    {
      encoding: 'utf8',
    },
  ).replaceAll('\r\n', '\n');
}

function resetDatabase(): void {
  assertDisposable(DATABASE);
  if (suppliedRuntimeUrl && !adminUrl) {
    throw new Error('An explicit admin URL is required with a runtime URL.');
  }
  if (
    adminUrl &&
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname) &&
    !suppliedRuntimeUrl
  ) {
    throw new Error('Remote verification requires an existing runtime URL.');
  }
  psql('postgres', `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  psql('postgres', `CREATE DATABASE ${DATABASE}`);
  const seed = fileURLToPath(
    new URL(
      '../../../../packages/database/schema/fixtures/api_foundation_seed.sql',
      import.meta.url,
    ),
  );
  const migrationUrl = process.env['BECOMUNA_ADMIN_URL']
    ? new URL(process.env['BECOMUNA_ADMIN_URL'])
    : new URL(`postgresql:///${DATABASE}`);
  if (process.env['BECOMUNA_ADMIN_URL']) {
    migrationUrl.pathname = `/${DATABASE}`;
  }
  execFileSync(process.execPath, ['scripts/db-migrate.mjs'], {
    cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: migrationUrl.toString(),
      BECOMUNA_ALLOW_DATABASE_MIGRATION: '1',
    },
    stdio: 'inherit',
  });
  if (suppliedRuntimeUrl) {
    psql(
      DATABASE,
      `GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime`,
    );
  } else {
    psql(
      DATABASE,
      `DO $$ BEGIN
         CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${PASSWORD}'
           NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
       EXCEPTION WHEN duplicate_object THEN
         ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
       END $$;
       GRANT becomuna_app TO becomuna_api_runtime;
       GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime;`,
    );
  }
  psql(DATABASE, '', seed);
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind a TCP port.');
  }
  return address.port;
}

function field(row: { [key: string]: unknown }, key: string): string {
  const value = row[key];
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }
  throw new Error(`Expected ${key} on ${JSON.stringify(row)}`);
}

function nullable(row: { [key: string]: unknown }, key: string): string | null {
  const value = row[key];
  if (value === null) {
    return null;
  }
  return field(row, key);
}

if (
  process.env['CI'] === 'true' &&
  process.env['BECOMUNA_DISPOSABLE'] !== '1'
) {
  throw new Error('CI must run the disposable API integration suite.');
}

void test(
  'reference workflows through the generated SDK and an independent database read',
  {
    skip:
      process.env['BECOMUNA_DISPOSABLE'] === '1'
        ? false
        : 'disposable database not requested',
  },
  async () => {
    resetDatabase();
    const { publicKey, privateKey } = await generateKeyPair('RS256', {
      extractable: true,
    });
    const jwk = await exportJWK(publicKey);
    const published: JWK = {
      ...jwk,
      alg: 'RS256',
      use: 'sig',
      kid: 'foundation-test',
    };
    const jwks = createServer((request, response) => {
      if (request.url === '/jwks') {
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ keys: [published] }));
        return;
      }
      response.statusCode = 404;
      response.end();
    });
    const jwksPort = await listen(jwks);
    const app = await createApp(
      loadConfig({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: '3000',
        LOG_LEVEL: 'fatal',
        DATABASE_URL: runtimeUrl,
        DATABASE_NAME: DATABASE,
        DB_POOL_MAX: '2',
        OIDC_ISSUER: ISSUER,
        OIDC_AUDIENCE: AUDIENCE,
        OIDC_JWKS_URI: `http://127.0.0.1:${jwksPort}/jwks`,
      }),
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
    const bound = app.server.address();
    if (!bound || typeof bound === 'string') {
      throw new Error('API did not bind a TCP port.');
    }
    const apiPort = bound.port;
    const credentials = credentialStore();
    let workspaceOrganization: string | undefined;
    const client = createBecomunaClient({
      baseUrl: `http://127.0.0.1:${apiPort}`,
      accessToken: credentials.accessToken,
    });
    client.use({
      onRequest({ request }) {
        if (
          workspaceOrganization &&
          !request.headers.has('x-becomuna-organization')
        ) {
          request.headers.set('x-becomuna-organization', workspaceOrganization);
        }
        return request;
      },
    });

    const sign = async (subject: string, audience = AUDIENCE) =>
      new SignJWT({ sub: subject })
        .setProtectedHeader({ alg: 'RS256', kid: 'foundation-test' })
        .setIssuer(ISSUER)
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);

    const signIn = async (subject: string) => {
      workspaceOrganization = undefined;
      const created = await client.POST('/api/v1/auth/sessions', {
        body: { idToken: await sign(subject) },
      });
      assert.equal(created.response.status, 201);
      const credential = created.data?.credential;
      assert.equal(typeof credential, 'string');
      credentials.replace(credential ?? '');
      return created.data;
    };

    try {
      let submissionId = '';
      let evaluationId = '';
      let gradeRevision = '';
      let bookingId = '';
      await test('REF-01 learner enrollment, schedule, and submission', async () => {
        const live = await client.GET('/api/v1/health/live');
        assert.equal(live.response.status, 200);
        assert.equal(live.data?.status, 'ok');
        const ready = await client.GET('/api/v1/health/ready');
        assert.equal(ready.response.status, 200);
        assert.equal(ready.data?.status, 'ready');

        const anonymous = await client.GET('/api/v1/auth/sessions/current');
        assert.equal(anonymous.response.status, 401);
        assert.equal(becomunaError(anonymous.error)?.code, 'unauthenticated');

        const invalid = await client.POST('/api/v1/auth/sessions', {
          body: { idToken: 'not-a-token-but-long-enough' },
        });
        assert.equal(invalid.response.status, 401);

        const unbound = await client.POST('/api/v1/auth/sessions', {
          body: { idToken: await sign('missing-person') },
        });
        assert.equal(unbound.response.status, 403);
        assert.equal(becomunaError(unbound.error)?.code, 'forbidden');

        const disabled = await client.POST('/api/v1/auth/sessions', {
          body: { idToken: await sign('disabled-user') },
        });
        assert.equal(disabled.response.status, 403);

        const sessionsBefore = psql(
          DATABASE,
          'SELECT count(*) FROM auth_sessions',
        ).trim();
        const invalidScope = await client.POST('/api/v1/auth/sessions', {
          body: { idToken: await sign('learner-a') },
          headers: { 'x-becomuna-organization': 'not-a-uuid' },
        });
        assert.equal(invalidScope.response.status, 400);
        assert.equal(
          becomunaError(invalidScope.error)?.code,
          'invalid_request',
        );
        assert.equal(
          psql(DATABASE, 'SELECT count(*) FROM auth_sessions').trim(),
          sessionsBefore,
        );

        const learner = await signIn('learner-a');
        assert.ok(learner);
        assert.equal(learner.personId, IDS.ada);
        assert.equal(learner.authenticationMethod, 'oidc');
        assert.equal(learner.actor.personId, IDS.ada);
        assert.equal(learner.representation.personId, IDS.ada);
        assert.equal(learner.workspace.state, 'none');
        const current = await client.GET('/api/v1/auth/sessions/current');
        assert.equal(current.response.status, 200);
        assert.equal(current.data?.credential, undefined);
        const contexts = await client.GET('/api/v1/auth/contexts');
        assert.equal(contexts.response.status, 200);
        assert.equal(contexts.data?.items.length, 1);

        const learning = await iterateCollection<{ [key: string]: unknown }>(
          async (cursor) => {
            const page = await client.GET('/api/v1/learning-classes', {
              params: { query: cursor ? { limit: 1, cursor } : { limit: 1 } },
            });
            assert.equal(page.response.status, 200);
            return {
              items: page.data?.items ?? [],
              nextCursor: page.data?.nextCursor ?? null,
            };
          },
          { maxPages: 5 },
        );
        assert.equal(learning.complete, true);
        assert.equal(learning.nextCursor, null);
        assert.deepEqual(learning.items.map((row) => field(row, 'id')).sort(), [
          IDS.writing,
          IDS.reading,
        ]);
        const partial = await iterateCollection<{ [key: string]: unknown }>(
          async (cursor) => {
            const page = await client.GET('/api/v1/learning-classes', {
              params: { query: cursor ? { limit: 1, cursor } : { limit: 1 } },
            });
            return {
              items: page.data?.items ?? [],
              nextCursor: page.data?.nextCursor ?? null,
            };
          },
          { maxPages: 1 },
        );
        assert.equal(partial.complete, false);
        assert.equal(typeof partial.nextCursor, 'string');
        const creditModes = psql(
          DATABASE,
          `SELECT credit_mode FROM class_enrollments WHERE person_id = '${IDS.ada}' ORDER BY class_id`,
        ).trim();
        assert.equal(creditModes, 'noncredit\nnoncredit');

        const hiddenRoster = await client.GET(
          '/api/v1/classes/{classId}/roster',
          {
            params: { path: { classId: IDS.writing } },
          },
        );
        assert.equal(hiddenRoster.response.status, 404);
        assert.equal(becomunaError(hiddenRoster.error)?.code, 'not_found');

        const schedule = await client.GET(
          '/api/v1/classes/{classId}/schedule',
          {
            params: { path: { classId: IDS.writing } },
          },
        );
        assert.equal(schedule.response.status, 200);
        assert.equal(schedule.data?.items.length, 2);
        assert.equal(schedule.data?.nextCursor, null);

        const otherClass = await client.GET(
          '/api/v1/classes/{classId}/schedule',
          {
            params: { path: { classId: IDS.composition } },
          },
        );
        assert.equal(otherClass.response.status, 404);

        const assignments = await client.GET(
          '/api/v1/classes/{classId}/assignments',
          {
            params: { path: { classId: IDS.writing }, query: { limit: 20 } },
          },
        );
        assert.equal(assignments.response.status, 200);
        const assignment = assignments.data?.items.find(
          (row) => field(row, 'assignmentId') === IDS.assignment,
        );
        assert.ok(assignment);
        assert.equal(
          field(assignment, 'instructions'),
          'Write one useful paragraph.',
        );

        const firstBody = {
          response: { text: 'A useful paragraph.' },
          idempotencyKey: 'submit-key-01',
        };
        const submitted = await client.POST(
          '/api/v1/assignments/{assignmentId}/submissions',
          {
            params: { path: { assignmentId: IDS.assignment } },
            body: firstBody,
          },
        );
        assert.equal(submitted.response.status, 201);
        submissionId = field(submitted.data ?? {}, 'submissionId');
        const replay = await client.POST(
          '/api/v1/assignments/{assignmentId}/submissions',
          {
            params: { path: { assignmentId: IDS.assignment } },
            body: firstBody,
          },
        );
        assert.equal(replay.response.status, 201);
        assert.equal(field(replay.data ?? {}, 'submissionId'), submissionId);
        const conflict = await client.POST(
          '/api/v1/assignments/{assignmentId}/submissions',
          {
            params: { path: { assignmentId: IDS.assignment } },
            body: {
              response: { text: 'A different paragraph.' },
              idempotencyKey: 'submit-key-01',
            },
          },
        );
        assert.equal(conflict.response.status, 409);
        assert.equal(becomunaError(conflict.error)?.code, 'conflict');
        const stored = psql(
          DATABASE,
          `SELECT count(*) FROM submissions WHERE id = '${submissionId}' AND state = 'submitted'`,
        ).trim();
        assert.equal(stored, '1');

        await signIn('learner-b');
        const deniedSubmit = await client.POST(
          '/api/v1/assignments/{assignmentId}/submissions',
          {
            params: { path: { assignmentId: IDS.assignment } },
            body: {
              response: { text: 'Not mine.' },
              idempotencyKey: 'submit-key-02',
            },
          },
        );
        assert.equal(deniedSubmit.response.status, 404);
      });

      await test('REF-02 teacher roster and class submissions', async () => {
        await signIn('teacher-a');
        const upper = await client.GET('/api/v1/auth/sessions/current', {
          headers: { 'x-becomuna-organization': IDS.harbor.toUpperCase() },
        });
        assert.equal(upper.response.status, 200);
        assert.equal(upper.data?.workspace.organizationId, IDS.harbor);
        const sessionsBeforeScope = psql(
          DATABASE,
          'SELECT count(*) FROM auth_sessions',
        ).trim();
        const rejectedScope = await client.POST('/api/v1/auth/sessions', {
          body: { idToken: await sign('teacher-a') },
          headers: {
            'x-becomuna-organization': IDS.harbor,
            'x-becomuna-operation': 'f1000000-0000-4000-8000-000000000007',
          },
        });
        assert.equal(rejectedScope.response.status, 404);
        assert.equal(
          psql(DATABASE, 'SELECT count(*) FROM auth_sessions').trim(),
          sessionsBeforeScope,
        );
        const unresolved = await client.GET('/api/v1/auth/sessions/current');
        assert.equal(unresolved.data?.workspace.state, 'selection_required');
        assert.equal(unresolved.data?.workspace.organizationId, null);
        const forged = await client.GET('/api/v1/auth/sessions/current', {
          headers: { 'x-becomuna-organization': IDS.unrelated },
        });
        assert.equal(forged.response.status, 404);
        const unchanged = await client.GET('/api/v1/auth/sessions/current');
        assert.equal(unchanged.data?.workspace.state, 'selection_required');
        const wrongSite = await client.GET('/api/v1/auth/sessions/current', {
          headers: {
            'x-becomuna-organization': IDS.harbor,
            'x-becomuna-site': 'f1000000-0000-4000-8000-000000000005',
          },
        });
        assert.equal(wrongSite.response.status, 404);
        psql(
          DATABASE,
          `UPDATE role_assignments SET valid_to = now() - interval '1 minute'
           WHERE id = 'f1000000-0000-4000-8000-00000000008c'`,
        );
        const revoked = await client.GET('/api/v1/auth/sessions/current');
        assert.equal(revoked.data?.workspace.state, 'resolved');
        assert.equal(revoked.data?.workspace.organizationId, IDS.harbor);
        psql(
          DATABASE,
          `UPDATE role_assignments SET valid_to = NULL
           WHERE id = 'f1000000-0000-4000-8000-00000000008c'`,
        );
        const restoredScope = await client.GET('/api/v1/auth/sessions/current');
        assert.equal(restoredScope.data?.workspace.state, 'selection_required');
        const blockedTeaching = await client.GET('/api/v1/teaching-classes');
        assert.equal(blockedTeaching.response.status, 403);
        assert.equal(
          becomunaError(blockedTeaching.error)?.code,
          'context_required',
        );
        const otherWorkspace = await client.GET('/api/v1/teaching-classes', {
          headers: { 'x-becomuna-organization': IDS.fields },
        });
        assert.equal(otherWorkspace.response.status, 200);
        assert.equal(
          otherWorkspace.data?.items.some(
            (row) => field(row, 'id') === IDS.writing,
          ),
          false,
        );
        const otherRoster = await client.GET(
          '/api/v1/classes/{classId}/roster',
          {
            params: { path: { classId: IDS.writing } },
            headers: { 'x-becomuna-organization': IDS.fields },
          },
        );
        assert.equal(otherRoster.response.status, 404);
        workspaceOrganization = IDS.harbor;
        const harborWorkspace = await client.GET(
          '/api/v1/auth/sessions/current',
          {
            headers: { 'x-becomuna-organization': IDS.harbor },
          },
        );
        assert.equal(harborWorkspace.response.status, 200);
        assert.equal(harborWorkspace.data?.workspace.state, 'resolved');
        assert.equal(
          harborWorkspace.data?.workspace.organizationId,
          IDS.harbor,
        );
        assert.equal(
          harborWorkspace.data?.workspace.siteId,
          'f1000000-0000-4000-8000-000000000004',
        );
        assert.equal(harborWorkspace.data?.actor.personId, IDS.grace);
        const teaching = await client.GET('/api/v1/teaching-classes');
        assert.equal(teaching.response.status, 200);
        assert.ok(
          teaching.data?.items.some((row) => field(row, 'id') === IDS.writing),
        );
        const roster = await client.GET('/api/v1/classes/{classId}/roster', {
          params: { path: { classId: IDS.writing } },
        });
        assert.equal(roster.response.status, 200);
        assert.equal(roster.data?.items.length, 1);
        const operationRoster = await client.GET(
          '/api/v1/classes/{classId}/roster',
          {
            params: { path: { classId: IDS.writing } },
            headers: {
              'x-becomuna-organization': IDS.harbor,
              'x-becomuna-operation': 'f1000000-0000-4000-8000-000000000006',
            },
          },
        );
        assert.equal(operationRoster.response.status, 200);
        assert.equal(field(roster.data?.items[0] ?? {}, 'personId'), IDS.ada);
        const foreignRoster = await client.GET(
          '/api/v1/classes/{classId}/roster',
          {
            params: { path: { classId: IDS.composition } },
          },
        );
        assert.equal(foreignRoster.response.status, 404);

        const submissions = await client.GET(
          '/api/v1/classes/{classId}/submissions',
          {
            params: { path: { classId: IDS.writing } },
          },
        );
        assert.equal(submissions.response.status, 200);
        const visible = submissions.data?.items.find(
          (row) => field(row, 'id') === submissionId,
        );
        assert.ok(visible);
        assert.equal(field(visible, 'expectedHead'), '0');
        evaluationId = field(visible, 'evaluationId');
      });

      await test('REF-03 teacher grading with optimistic concurrency', async () => {
        const stale = await client.POST(
          '/api/v1/submissions/{submissionId}/grades',
          {
            params: { path: { submissionId } },
            body: {
              points: '18.5',
              feedback: 'Clear and specific.',
              expectedHead: 4,
              idempotencyKey: 'grade-key-stale',
            },
          },
        );
        assert.equal(stale.response.status, 409);
        assert.equal(becomunaError(stale.error)?.code, 'conflict_revision');

        const graded = await client.POST(
          '/api/v1/submissions/{submissionId}/grades',
          {
            params: { path: { submissionId } },
            body: {
              points: '18.5',
              feedback: 'Clear and specific.',
              expectedHead: 0,
              idempotencyKey: 'grade-key-01',
            },
          },
        );
        assert.equal(graded.response.status, 200);
        gradeRevision = field(graded.data ?? {}, 'revisionId');
        const gradedAgain = await client.POST(
          '/api/v1/submissions/{submissionId}/grades',
          {
            params: { path: { submissionId } },
            body: {
              points: '18.5',
              feedback: 'Clear and specific.',
              expectedHead: 0,
              idempotencyKey: 'grade-key-01',
            },
          },
        );
        assert.equal(gradedAgain.response.status, 200);
        const gradeRows = psql(
          DATABASE,
          `SELECT count(*) FROM evaluation_revisions WHERE id = '${gradeRevision}' AND points = 18.5 AND released_at IS NULL`,
        ).trim();
        assert.equal(gradeRows, '1');
      });

      await test('REF-04 grade release and learner gradebook readback', async () => {
        await signIn('learner-a');
        const hiddenGrade = await client.GET(
          '/api/v1/classes/{classId}/gradebook',
          {
            params: { path: { classId: IDS.writing } },
          },
        );
        assert.equal(hiddenGrade.response.status, 200);
        assert.equal(hiddenGrade.data?.items.length, 0);

        await signIn('teacher-a');
        const released = await client.POST(
          '/api/v1/grade-revisions/{revisionId}/release',
          {
            params: { path: { revisionId: gradeRevision } },
          },
        );
        assert.equal(released.response.status, 200);
        assert.equal(field(released.data ?? {}, 'state'), 'released');

        await signIn('learner-a');
        const gradebook = await client.GET(
          '/api/v1/classes/{classId}/gradebook',
          {
            params: { path: { classId: IDS.writing } },
          },
        );
        assert.equal(gradebook.response.status, 200);
        assert.equal(gradebook.data?.items.length, 1);
        const releasedPoints = psql(
          DATABASE,
          `SELECT points::text FROM evaluation_revisions WHERE id = '${gradeRevision}'`,
        ).trim();
        assert.equal(
          field(gradebook.data?.items[0] ?? {}, 'points'),
          releasedPoints,
        );
        assert.equal(Number(releasedPoints), 18.5);
        const awards = psql(
          DATABASE,
          'SELECT count(*) FROM credit_awards',
        ).trim();
        assert.equal(awards, '0');
        assert.equal(evaluationId.length > 0, true);
      });

      await test('REF-05 guardian conference booking for a named learner', async () => {
        const guardian = await signIn('guardian-a');
        const dependents = await client.GET('/api/v1/dependents');
        assert.equal(dependents.response.status, 200);
        assert.equal(
          field(dependents.data?.items[0] ?? {}, 'personId'),
          IDS.ada,
        );
        const slots = await client.GET('/api/v1/conference-slots', {
          params: { query: { learnerId: IDS.ada } },
        });
        assert.equal(slots.response.status, 200);
        assert.equal(slots.data?.items.length, 3);
        const unknownGrant = await client.POST('/api/v1/auth/context', {
          body: { grantId: IDS.teacherSelf },
        });
        assert.equal(unknownGrant.response.status, 404);
        const delegated = await client.POST('/api/v1/auth/context', {
          body: { grantId: IDS.delegated },
        });
        assert.equal(delegated.response.status, 200);
        credentials.replace(delegated.data?.credential ?? '');
        assert.equal(delegated.data?.actor.personId, IDS.ruth);
        assert.equal(delegated.data?.representation.personId, IDS.ada);
        assert.equal(
          delegated.data?.representation.grantKind,
          'delegated_representation',
        );
        assert.notEqual(delegated.data?.workspace.organizationId, IDS.ada);
        const delegatedWrite = await client.POST(
          '/api/v1/conference-bookings',
          {
            body: {
              slotId: IDS.slotA,
              learnerId: IDS.ada,
              idempotencyKey: 'book-while-delegated',
            },
          },
        );
        assert.equal(delegatedWrite.response.status, 403);
        assert.equal(
          becomunaError(delegatedWrite.error)?.code,
          'context_required',
        );
        const restored = await client.POST('/api/v1/auth/context', {
          body: { grantId: IDS.selfGuardian },
        });
        assert.equal(restored.response.status, 200);
        credentials.replace(restored.data?.credential ?? '');
        assert.equal(guardian?.personId, IDS.ruth);
        assert.equal(restored.data?.representation.personId, IDS.ruth);

        const booked = await client.POST('/api/v1/conference-bookings', {
          body: {
            slotId: IDS.slotA,
            learnerId: IDS.ada,
            idempotencyKey: 'book-slot-a',
          },
        });
        assert.equal(booked.response.status, 201);
        bookingId = field(booked.data ?? {}, 'bookingId');
        const replayedBooking = await client.POST(
          '/api/v1/conference-bookings',
          {
            body: {
              slotId: IDS.slotA,
              learnerId: IDS.ada,
              idempotencyKey: 'book-slot-a',
            },
          },
        );
        assert.equal(replayedBooking.response.status, 201);
        assert.equal(field(replayedBooking.data ?? {}, 'bookingId'), bookingId);

        const raced = await Promise.all([
          client.POST('/api/v1/conference-bookings', {
            body: {
              slotId: IDS.slotB,
              learnerId: IDS.ada,
              idempotencyKey: 'race-one-01',
            },
          }),
          client.POST('/api/v1/conference-bookings', {
            body: {
              slotId: IDS.slotB,
              learnerId: IDS.ada,
              idempotencyKey: 'race-two-01',
            },
          }),
        ]);
        const statuses = raced.map((result) => result.response.status).sort();
        assert.deepEqual(statuses, [201, 409]);
        const preserved = psql(
          DATABASE,
          `SELECT count(*) FROM conference_bookings WHERE slot_id = '${IDS.slotB}' AND state = 'booked'`,
        ).trim();
        assert.equal(preserved, '1');

        const replaced = await client.POST(
          '/api/v1/conference-bookings/{bookingId}/replacement',
          {
            params: { path: { bookingId } },
            body: {
              slotId: IDS.slotC,
              learnerId: IDS.ada,
              idempotencyKey: 'replace-01',
            },
          },
        );
        assert.equal(replaced.response.status, 200);
        const replacementId = field(replaced.data ?? {}, 'bookingId');
        const cancelled = await client.POST(
          '/api/v1/conference-bookings/{bookingId}/cancellation',
          { params: { path: { bookingId: replacementId } } },
        );
        assert.equal(cancelled.response.status, 200);
        const cancelledState = psql(
          DATABASE,
          `SELECT state FROM conference_bookings WHERE id = '${replacementId}'`,
        ).trim();
        assert.equal(cancelledState, 'cancelled');
      });

      await test('REF-06 invoices, concealment, and pooled session isolation', async () => {
        await signIn('learner-a');
        const invoices = await client.GET('/api/v1/invoices');
        assert.equal(invoices.response.status, 200);
        assert.equal(
          invoices.data?.items.some(
            (row) => field(row, 'id') === IDS.orgInvoice,
          ),
          false,
        );
        const detail = await client.GET('/api/v1/invoices/{invoiceId}', {
          params: { path: { invoiceId: IDS.invoice } },
        });
        assert.equal(detail.response.status, 200);
        const detailBody = detail.data ?? {};
        const sqlMoney = psql(
          DATABASE,
          `SELECT total::text, allocated::text, outstanding::text
         FROM (
           SELECT COALESCE(sum(v.line_amount), 0) AS total,
                  COALESCE(sum(v.allocated), 0) AS allocated,
                  COALESCE(sum(v.outstanding), 0) AS outstanding
           FROM invoice_lines l
           CROSS JOIN LATERAL invoice_line_balance(l.id) v
           WHERE l.invoice_id = '${IDS.invoice}' AND l.invoice_state <> 'void'
         ) balances`,
        )
          .trim()
          .split('|');
        assert.deepEqual(
          [
            field(detailBody, 'total'),
            field(detailBody, 'allocated'),
            field(detailBody, 'outstanding'),
          ],
          sqlMoney,
        );
        assert.equal(Number(field(detailBody, 'total')), 40);
        assert.equal(Number(field(detailBody, 'allocated')), 15);
        assert.equal(Number(field(detailBody, 'outstanding')), 25);
        const voided = await client.GET('/api/v1/invoices/{invoiceId}', {
          params: { path: { invoiceId: IDS.voidInvoice } },
        });
        assert.equal(Number(field(voided.data ?? {}, 'outstanding')), 0);
        const hiddenOrg = await client.GET(
          '/api/v1/organizations/{organizationId}/invoices',
          {
            params: { path: { organizationId: IDS.harbor } },
          },
        );
        assert.equal(hiddenOrg.response.status, 200);
        assert.equal(hiddenOrg.data?.items.length, 0);

        await signIn('finance-a');
        const orgInvoices = await client.GET(
          '/api/v1/organizations/{organizationId}/invoices',
          {
            params: { path: { organizationId: IDS.harbor } },
          },
        );
        assert.equal(orgInvoices.response.status, 200);
        const orgRow = orgInvoices.data?.items.find(
          (row) => field(row, 'id') === IDS.orgInvoice,
        );
        assert.ok(orgRow);
        assert.equal(Number(field(orgRow, 'total')), 125.5);
        assert.equal(
          orgInvoices.data?.items.some(
            (row) => field(row, 'id') === IDS.otherInvoice,
          ),
          false,
        );
        const otherTenant = await client.GET(
          '/api/v1/organizations/{organizationId}/invoices',
          {
            params: { path: { organizationId: IDS.fields } },
          },
        );
        assert.equal(otherTenant.data?.items.length, 0);
        const personal = await client.GET('/api/v1/invoices');
        assert.equal(
          personal.data?.items.some(
            (row) => field(row, 'id') === IDS.orgInvoice,
          ),
          false,
        );

        await signIn('staff-a');
        const staffView = await client.GET(
          '/api/v1/organizations/{organizationId}/invoices',
          {
            params: { path: { organizationId: IDS.harbor } },
          },
        );
        assert.equal(staffView.data?.items.length, 0);
        const staffRoster = await client.GET(
          '/api/v1/classes/{classId}/roster',
          {
            params: { path: { classId: IDS.writing } },
          },
        );
        assert.equal(staffRoster.response.status, 200);
        assert.equal(staffRoster.data?.items.length, 0);

        await signIn('outsider');
        const outsiderInvoice = await client.GET(
          '/api/v1/invoices/{invoiceId}',
          {
            params: { path: { invoiceId: IDS.invoice } },
          },
        );
        assert.equal(outsiderInvoice.response.status, 404);
        const unrelated = await client.GET(
          '/api/v1/organizations/{organizationId}/invoices',
          {
            params: { path: { organizationId: IDS.unrelated } },
          },
        );
        assert.equal(unrelated.data?.items.length, 0);

        const digest = createHash('sha256')
          .update('direct-write-probe')
          .digest('hex');
        const isolated = createDatabase({
          connectionString: runtimeUrl,
          runtimeRole: 'becomuna_api_runtime',
          appRole: 'becomuna_app',
          databaseName: DATABASE,
          poolMax: 1,
        });
        const firstActor = await isolated.run(
          { readOnly: true, actorPersonId: IDS.ada },
          async (sql) => {
            const result = await sql.query<{ actor: string }>(
              `SELECT current_setting('becomuna.actor_person_id', true) AS actor`,
            );
            return result.rows[0]?.actor;
          },
        );
        const secondActor = await isolated.run(
          { readOnly: true, actorPersonId: IDS.grace },
          async (sql) => {
            const result = await sql.query<{ actor: string }>(
              `SELECT current_setting('becomuna.actor_person_id', true) AS actor`,
            );
            return result.rows[0]?.actor;
          },
        );
        assert.equal(firstActor, IDS.ada);
        assert.equal(secondActor, IDS.grace);
        await isolated.close();

        const readonly = createDatabase({
          connectionString: runtimeUrl,
          runtimeRole: 'becomuna_api_runtime',
          appRole: 'becomuna_app',
          databaseName: DATABASE,
          poolMax: 1,
        });
        await assert.rejects(
          readonly.run({ readOnly: true }, (sql) =>
            sql.query(
              `SELECT becomuna_auth.open_oidc_session($1, 'learner-a', $2, now() + interval '5 minutes',
                    'f1000000-0000-4000-8000-000000000901',
                    'f1000000-0000-4000-8000-000000000902')`,
              [ISSUER, digest],
            ),
          ),
          (error: unknown) => {
            assert.equal((error as { code?: string }).code, 'internal_error');
            return true;
          },
        );
        await readonly.close();

        let insertBlocked = '';
        try {
          psql(
            DATABASE,
            `BEGIN; SET LOCAL ROLE becomuna_app;
           INSERT INTO persons (id, given_name, family_name, status)
           VALUES ('f1000000-0000-4000-8000-0000000000ee', 'No', 'Write', 'active');
           COMMIT;`,
          );
        } catch (error) {
          insertBlocked = error instanceof Error ? error.message : '';
        }
        assert.match(insertBlocked, /permission denied/i);

        await signIn('learner-a');
        const revoked = await client.DELETE('/api/v1/auth/sessions/current');
        assert.equal(revoked.response.status, 204);
        const after = await client.GET('/api/v1/auth/sessions/current');
        assert.equal(after.response.status, 401);
        assert.equal(nullable({ releasedAt: null }, 'releasedAt'), null);
      });
    } finally {
      await app.close();
      await new Promise<void>((resolve, reject) => {
        jwks.close((error) => (error ? reject(error) : resolve()));
      });
    }
  },
);
