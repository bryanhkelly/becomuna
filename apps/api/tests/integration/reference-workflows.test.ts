import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import {
  attachExternalMeetingToEvent,
  becomunaError,
  createBecomunaClient,
  credentialStore,
  loadGuardianWorkspace,
  exportClassCalendar,
  iterateCollection,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createDatabase } from '../../src/foundation/database.js';
import {
  createNativeMediaEnforcementRepository,
  runNativeMediaEnforcementPass,
} from '../../src/modules/resources/native-media-enforcement.js';
import { createNativeMediaReceiptRepository } from '../../src/modules/resources/native-media-receipts.js';

const DATABASE = 'becomuna_test_api';
const ISSUER = 'https://identity.test.becomuna.local';
const AUDIENCE = 'becomuna-api';
const PASSWORD = 'foundation-test';
const LIVEKIT_SECRET = 'synthetic-livekit-secret-0123456789abcdef';
const WEB_PUSH_PUBLIC_KEY = 'B' + 'Q'.repeat(86);
const LIVEKIT_CONNECTION = 'f3200000-0000-4000-8000-000000000299';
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
  milo: 'f1000000-0000-4000-8000-000000000023',
  owen: 'f1000000-0000-4000-8000-000000000024',
  sam: 'f1000000-0000-4000-8000-000000000026',
  assignment: 'f1000000-0000-4000-8000-000000000049',
  harborOperation: 'f1000000-0000-4000-8000-000000000006',
  fieldsOperation: 'f1000000-0000-4000-8000-000000000007',
  fieldsDeployment: 'f1000000-0000-4000-8000-000000000011',
  fieldsEnrollment: 'f1000000-0000-4000-8000-000000000034',
  fieldsClassEnrollment: 'f1000000-0000-4000-8000-000000000037',
  fieldsClass: 'f1000000-0000-4000-8000-000000000032',
  harborCalendar: 'f1000000-0000-4000-8000-000000000040',
  fieldsSite: 'f1000000-0000-4000-8000-000000000005',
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
    const resourceAccessKeys = {
      keyId: 'fixture-key',
      encryptionKey: Buffer.alloc(32, 1),
      fingerprintKey: Buffer.alloc(32, 2),
    };
    const database = createDatabase({
      connectionString: runtimeUrl,
      runtimeRole: 'becomuna_api_runtime',
      appRole: 'becomuna_app',
      databaseName: DATABASE,
      poolMax: 2,
      allowOidcReadiness: true,
    });
    // The restricted LiveKit receipt worker has its own login.
    psql(
      DATABASE,
      `DO $$ BEGIN
         CREATE ROLE becomuna_realtime_worker_runtime LOGIN PASSWORD '${PASSWORD}'
           NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
       EXCEPTION WHEN duplicate_object THEN
         ALTER ROLE becomuna_realtime_worker_runtime PASSWORD '${PASSWORD}';
       END $$;
       GRANT becomuna_realtime_worker TO becomuna_realtime_worker_runtime;
       GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_realtime_worker_runtime;`,
    );
    const mediaWorkerUrl = new URL(runtimeUrl);
    mediaWorkerUrl.username = 'becomuna_realtime_worker_runtime';
    mediaWorkerUrl.password = PASSWORD;
    const mediaWorker = createDatabase({
      connectionString: mediaWorkerUrl.toString(),
      runtimeRole: 'becomuna_realtime_worker_runtime',
      appRole: 'becomuna_realtime_worker',
      databaseName: DATABASE,
      poolMax: 1,
    });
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
      {
        database,
        resourceAccessKeys,
        webPushPublicKey: WEB_PUSH_PUBLIC_KEY,
        nativeLiveKitBinding: {
          ownerOrganizationId: IDS.fields,
          providerConnectionId: LIVEKIT_CONNECTION,
          configuration: {
            serverUrl: 'wss://media.test.invalid/',
            apiKey: 'synthetic-livekit-key',
            apiSecret: LIVEKIT_SECRET,
          },
        },
        nativeMediaWebhookTarget: {
          account: {
            ownerOrganizationId: IDS.fields,
            providerConnectionId: LIVEKIT_CONNECTION,
            signingKey: {
              apiKey: 'synthetic-livekit-key',
              apiSecret: LIVEKIT_SECRET,
            },
          },
          repository: createNativeMediaReceiptRepository(mediaWorker),
          close: () => mediaWorker.close(),
        },
      },
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
    const bound = app.server.address();
    if (!bound || typeof bound === 'string') {
      throw new Error('API did not bind a TCP port.');
    }
    const apiPort = bound.port;
    const credentials = credentialStore();
    let workspaceOrganization: string | undefined;
    const sdkOptions = {
      baseUrl: `http://127.0.0.1:${apiPort}`,
      accessToken: credentials.accessToken,
    };
    const client = createBecomunaClient(sdkOptions);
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
      assert.equal(created.response.status, 201, JSON.stringify(created.error));
      const credential = created.data?.credential;
      assert.equal(typeof credential, 'string');
      credentials.replace(credential ?? '');
      return created.data;
    };

    try {
      await test('SG-01 authenticated study group lifecycle through generated SDK', async () => {
        const classId = IDS.writing;
        const enrollmentId = 'f1000000-0000-4000-8000-000000000035';
        const headers = {
          'x-becomuna-organization': IDS.harbor,
          'x-becomuna-operation': IDS.harborOperation,
        };
        const cls = { headers, params: { path: { classId } } };
        // Synthetic adult evidence; do not infer permission from enrollment.
        psql(
          DATABASE,
          `INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
           VALUES(gen_random_uuid(),'${IDS.ada}','${IDS.harborOperation}','Ada','2000-01-01')
           ON CONFLICT(person_id,operation_id) DO UPDATE SET birth_date=excluded.birth_date;
           SELECT becomuna_auth.ensure_role_permission(
             'f1000000-0000-4000-8000-000000000073','manage_delivery');`,
        );
        await signIn('learner-a');
        const proposed = await client.POST(
          '/api/v1/classes/{classId}/study-group-creation-requests',
          {
            ...cls,
            body: {
              enrollmentId,
              title: 'SDK peer practice',
              description: 'Synthetic authenticated acceptance.',
              groupKind: 'peer_learning',
              capacity: 2,
              idempotencyKey: 'sg-01-proposal',
            },
          },
        );
        assert.equal(
          proposed.response.status,
          200,
          JSON.stringify(proposed.error),
        );
        const requestId = proposed.data?.requestId;
        assert.ok(requestId);
        const decision = {
          headers,
          params: { path: { classId, requestId } },
          body: {
            action: 'approve' as const,
            reason: 'Approved synthetic practice.',
            idempotencyKey: 'sg-01-approval',
          },
        };
        const selfApproval = await client.POST(
          '/api/v1/classes/{classId}/study-group-creation-requests/{requestId}/decision',
          decision,
        );
        assert.ok([403, 404].includes(selfApproval.response.status));
        await signIn('teacher-a');
        const approved = await client.POST(
          '/api/v1/classes/{classId}/study-group-creation-requests/{requestId}/decision',
          decision,
        );
        assert.equal(
          approved.response.status,
          200,
          JSON.stringify(approved.error),
        );
        const groupId = approved.data?.groupId;
        assert.ok(groupId);
        const replay = await client.POST(
          '/api/v1/classes/{classId}/study-group-creation-requests/{requestId}/decision',
          decision,
        );
        assert.deepEqual(replay.data, approved.data);
        const group = { headers, params: { path: { classId, groupId } } };
        const start = new Date(Date.now() + 6 * 3600000).toISOString();
        const end = new Date(Date.now() + 7 * 3600000).toISOString();
        const scheduled = await client.POST(
          '/api/v1/classes/{classId}/study-groups/{groupId}/sessions',
          {
            ...group,
            body: {
              calendarId: IDS.harborCalendar,
              title: 'Practice session',
              startsAt: start,
              endsAt: end,
              idempotencyKey: 'sg-01-schedule',
            },
          },
        );
        assert.equal(
          scheduled.response.status,
          200,
          JSON.stringify(scheduled.error),
        );
        const occurrenceId = scheduled.data?.occurrenceId;
        assert.ok(occurrenceId);
        await signIn('learner-a');
        const before = await client.GET(
          '/api/v1/classes/{classId}/study-groups',
          cls,
        );
        assert.equal(before.response.status, 200);
        assert.ok(!before.data?.items.some((item) => item.groupId === groupId));
        const invites = await client.GET(
          '/api/v1/classes/{classId}/study-group-invitations',
          cls,
        );
        assert.equal(invites.response.status, 200);
        const invite = invites.data?.items.find(
          (item) => item.groupId === groupId,
        );
        assert.ok(invite);
        const joined = await client.POST(
          '/api/v1/classes/{classId}/study-groups/{groupId}/membership-actions',
          {
            ...group,
            body: {
              enrollmentId,
              memberId: invite.memberId,
              action: 'accept',
              idempotencyKey: 'sg-01-accept',
            },
          },
        );
        assert.equal(joined.response.status, 200, JSON.stringify(joined.error));
        const detail = await client.GET(
          '/api/v1/classes/{classId}/study-groups/{groupId}',
          group,
        );
        assert.equal(detail.response.status, 200);
        assert.equal(detail.data?.activeMembers, 1);
        assert.equal(detail.data?.canManage, false);
        const schedule = await client.GET(
          '/api/v1/classes/{classId}/study-groups/{groupId}/sessions',
          group,
        );
        const occurrence = schedule.data?.items.find(
          (item) => item.occurrenceId === occurrenceId,
        );
        assert.ok(occurrence?.headEventId);
        const calendar = await client.GET('/api/v1/me/calendar', {
          params: {
            query: {
              startsAt: new Date(Date.now() - 3600000).toISOString(),
              endsAt: end,
            },
          },
        });
        assert.equal(calendar.response.status, 200);
        const tutoringCalendarItem = calendar.data?.items.find(
          (item) => item.id === occurrence.eventId,
        );
        assert.ok(tutoringCalendarItem);
        assert.equal(tutoringCalendarItem.source, 'learning');
        assert.equal(tutoringCalendarItem.sourceId, occurrenceId);
        assert.ok(tutoringCalendarItem.calendarId);
        const post = await client.POST(
          '/api/v1/classes/{classId}/study-groups/{groupId}/posts',
          {
            ...group,
            body: {
              body: 'Synthetic peer discussion.',
              idempotencyKey: 'sg-01-post',
            },
          },
        );
        assert.equal(post.response.status, 200, JSON.stringify(post.error));
        const postId = post.data?.postId;
        assert.ok(postId);
        // The group discussion is the canonical internal thread (0056).
        const inbox = await client.GET('/api/v1/me/communication-threads', {
          headers,
        });
        assert.equal(inbox.response.status, 200);
        const thread = inbox.data?.items.find(
          (item) => item.studyGroupId === groupId,
        );
        assert.ok(thread);
        const history = await client.GET(
          '/api/v1/me/communication-threads/{threadId}/messages',
          { headers, params: { path: { threadId: thread.threadId } } },
        );
        assert.equal(history.response.status, 200);
        assert.ok(
          history.data?.items.some((item) => item.messageId === postId),
        );
        const moderation = {
          headers,
          params: { path: { classId, groupId, postId } },
          body: {
            reason: 'Synthetic moderation.',
            idempotencyKey: 'sg-01-moderate',
          },
        };
        const denied = await client.POST(
          '/api/v1/classes/{classId}/study-groups/{groupId}/posts/{postId}/moderation',
          moderation,
        );
        assert.ok([403, 404].includes(denied.response.status));
        await signIn('teacher-a');
        const hidden = await client.POST(
          '/api/v1/classes/{classId}/study-groups/{groupId}/posts/{postId}/moderation',
          moderation,
        );
        assert.equal(hidden.response.status, 200, JSON.stringify(hidden.error));
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM communication_messages m JOIN communication_threads t ON t.id=m.thread_id WHERE m.id='${postId}' AND t.study_group_id='${groupId}' AND m.hidden_at IS NOT NULL`,
          ).trim(),
          '1',
        );
        const cancel = await client.POST(
          '/api/v1/classes/{classId}/study-groups/{groupId}/sessions/{occurrenceId}/transitions',
          {
            headers,
            params: { path: { classId, groupId, occurrenceId } },
            body: {
              action: 'cancel',
              expectedHead: occurrence.headEventId,
              reason: 'Synthetic cancellation.',
              idempotencyKey: 'sg-01-cancel',
            },
          },
        );
        assert.equal(cancel.response.status, 200, JSON.stringify(cancel.error));
        await signIn('learner-a');
        const posts = await client.GET(
          '/api/v1/classes/{classId}/study-groups/{groupId}/posts',
          group,
        );
        assert.equal(posts.response.status, 200);
        assert.ok(!posts.data?.items.some((item) => item.postId === postId));
        await signIn('learner-b');
        const cross = await client.GET(
          '/api/v1/classes/{classId}/study-groups/{groupId}',
          group,
        );
        assert.ok([403, 404].includes(cross.response.status));
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM study_group_creation_requests WHERE id='${requestId}' AND state='approved' AND group_id='${groupId}'`,
          ).trim(),
          '1',
        );
        assert.equal(
          psql(
            DATABASE,
            // Posts persist as canonical communication messages (migration 0056).
            `SELECT count(*) FROM communication_messages WHERE id='${postId}' AND hidden_at IS NOT NULL`,
          ).trim(),
          '1',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM calendar_events WHERE id='${occurrence.eventId}' AND state='cancelled'`,
          ).trim(),
          '1',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM study_group_members WHERE group_id='${groupId}' AND state='active'`,
          ).trim(),
          '1',
        );
      });
      await test('COM-01 authenticated internal correspondence through generated SDK', async () => {
        const classId = IDS.writing;
        const headers = {
          'x-becomuna-organization': IDS.harbor,
          'x-becomuna-operation': IDS.harborOperation,
        };
        await signIn('teacher-a');
        const contacts = await client.GET(
          '/api/v1/classes/{classId}/message-contacts',
          { headers, params: { path: { classId } } },
        );
        assert.equal(contacts.response.status, 200);
        assert.ok(
          contacts.data?.items.some(
            (contact) => contact.personId === IDS.ada && contact.directAllowed,
          ),
        );
        const request = {
          headers,
          params: { path: { classId } },
          body: {
            recipientId: IDS.ada,
            subject: 'Synthetic class correspondence',
            body: 'Please review the writing assignment.',
            idempotencyKey: 'com-01-start-private',
          },
        };
        const created = await client.POST(
          '/api/v1/classes/{classId}/private-threads',
          request,
        );
        assert.equal(
          created.response.status,
          200,
          JSON.stringify(created.error),
        );
        const threadId = created.data?.threadId;
        assert.ok(threadId);
        const replay = await client.POST(
          '/api/v1/classes/{classId}/private-threads',
          request,
        );
        assert.equal(replay.response.status, 200);
        assert.equal(replay.data?.threadId, threadId);
        await signIn('learner-a');
        const inbox = await client.GET('/api/v1/me/communication-threads', {
          headers,
        });
        assert.equal(inbox.response.status, 200);
        assert.ok(
          inbox.data?.items.some(
            (item) => item.threadId === threadId && item.unreadCount === 1,
          ),
        );
        const path = { threadId };
        const history = await client.GET(
          '/api/v1/me/communication-threads/{threadId}/messages',
          { headers, params: { path } },
        );
        assert.equal(history.response.status, 200);
        const first = history.data?.items.find(
          (item) => item.body === request.body.body,
        );
        assert.ok(first?.unread);
        const read = await client.POST(
          '/api/v1/me/communication-threads/{threadId}/messages/{messageId}/read',
          {
            headers,
            params: { path: { threadId, messageId: first.messageId } },
          },
        );
        assert.equal(read.response.status, 200);
        const reply = await client.POST(
          '/api/v1/me/communication-threads/{threadId}/messages',
          {
            headers,
            params: { path },
            body: {
              body: 'I reviewed the assignment.',
              replyToId: first.messageId,
              idempotencyKey: 'com-01-reply',
            },
          },
        );
        assert.equal(reply.response.status, 200, JSON.stringify(reply.error));
        const replyId = reply.data?.messageId;
        assert.ok(replyId);
        await signIn('teacher-a');
        const returned = await client.GET(
          '/api/v1/me/communication-threads/{threadId}/messages',
          { headers, params: { path } },
        );
        assert.equal(returned.response.status, 200);
        assert.ok(
          returned.data?.items.some(
            (item) =>
              item.messageId === replyId && item.replyToId === first.messageId,
          ),
        );
        await signIn('learner-b');
        const denied = await client.GET(
          '/api/v1/me/communication-threads/{threadId}/messages',
          { headers, params: { path } },
        );
        assert.ok([403, 404].includes(denied.response.status));
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM communication_messages WHERE thread_id='${threadId}'`,
          ).trim(),
          '2',
        );
      });
      await test('COM-02 live classroom chat follows the canonical delivery run', async () => {
        // The seeded Harbor reading studio, its teacher and Ada. Curriculum,
        // adoption, the session and its activity plan come from the API.
        const classId = IDS.reading;
        const learnerId = IDS.ada;
        const occurrenceId = 'f1000000-0000-4000-8000-0000000000e1';
        const runId = 'f1000000-0000-4000-8000-0000000000e2';
        const eventId = 'f1000000-0000-4000-8000-0000000000e3';
        const headers = {
          'x-becomuna-organization': IDS.harbor,
          'x-becomuna-operation': IDS.harborOperation,
        };
        // Catalog and delivery authority for the teacher, granted by the
        // organization administrator and accepted through the API.
        const grants = [
          {
            assignmentId: 'f1000000-0000-4000-8000-0000000000e7',
            roleCode: 'registrar' as const,
            scopeKind: 'operation' as const,
            scopeId: IDS.harborOperation,
          },
          {
            assignmentId: 'f1000000-0000-4000-8000-0000000000ea',
            roleCode: 'teacher' as const,
            scopeKind: 'operation' as const,
            scopeId: IDS.harborOperation,
          },
        ];
        await signIn('staff-a');
        for (const grant of grants) {
          const granted = await client.POST(
            '/api/v1/organizations/{organizationId}/role-assignments',
            {
              headers,
              params: { path: { organizationId: IDS.harbor } },
              body: {
                ...grant,
                personId: 'f1000000-0000-4000-8000-000000000021',
              },
            },
          );
          assert.equal(
            granted.response.status,
            201,
            JSON.stringify(granted.error),
          );
        }
        await signIn('teacher-a');
        for (const grant of grants) {
          const accepted = await client.POST(
            '/api/v1/role-assignments/{assignmentId}/acceptance',
            { headers, params: { path: { assignmentId: grant.assignmentId } } },
          );
          assert.equal(
            accepted.response.status,
            200,
            JSON.stringify(accepted.error),
          );
        }
        const draft = await client.POST('/api/v1/curriculum/drafts', {
          headers,
          body: {
            operationId: IDS.harborOperation,
            title: 'COM-02 live discussion',
            code: 'COM02-CHAT',
            revision: 1,
            units: [
              {
                title: 'Discussion',
                lessons: [
                  {
                    title: 'Live prompt',
                    activities: [
                      { title: 'Discussion prompt', kind: 'reading' },
                    ],
                  },
                ],
              },
            ],
            idempotencyKey: 'com-02-curriculum-draft',
          },
        });
        assert.equal(draft.response.status, 200, JSON.stringify(draft.error));
        const courseVersionId = draft.data?.courseVersionId;
        assert.ok(courseVersionId);
        const reviewed = await client.POST('/api/v1/curriculum/reviews', {
          headers,
          body: {
            operationId: IDS.harborOperation,
            courseVersionId,
            decision: 'approved',
            idempotencyKey: 'com-02-curriculum-review',
          },
        });
        assert.equal(
          reviewed.response.status,
          200,
          JSON.stringify(reviewed.error),
        );
        const published = await client.POST('/api/v1/curriculum/publications', {
          headers,
          body: {
            operationId: IDS.harborOperation,
            courseVersionId,
            idempotencyKey: 'com-02-curriculum-publish',
          },
        });
        assert.equal(
          published.response.status,
          200,
          JSON.stringify(published.error),
        );
        const adopted = await client.POST(
          '/api/v1/classes/{classId}/curriculum-adoptions',
          {
            headers,
            params: { path: { classId } },
            body: {
              courseVersionId,
              idempotencyKey: 'com-02-curriculum-adopt',
            },
          },
        );
        assert.equal(
          adopted.response.status,
          200,
          JSON.stringify(adopted.error),
        );
        const scheduled = await client.POST(
          '/api/v1/classes/{classId}/sessions',
          {
            headers,
            params: { path: { classId } },
            body: {
              occurrenceId,
              eventId,
              calendarId: IDS.harborCalendar,
              title: 'Live chat session',
              startsAt: new Date(Date.now() - 5 * 60_000).toISOString(),
              endsAt: new Date(Date.now() + 30 * 60_000).toISOString(),
            },
          },
        );
        assert.equal(
          scheduled.response.status,
          200,
          JSON.stringify(scheduled.error),
        );
        const planned = await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/activity-plan/sync',
          { headers, params: { path: { occurrenceId } } },
        );
        assert.equal(
          planned.response.status,
          200,
          JSON.stringify(planned.error),
        );
        assert.equal(planned.data?.items.length, 1);
        const opened = await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/open',
          {
            headers,
            params: { path: { occurrenceId } },
            body: { runId },
          },
        );
        assert.equal(opened.response.status, 200, JSON.stringify(opened.error));
        const inboxRequest = {
          headers,
          params: { query: { sessionRunId: runId } },
        };
        const inbox = await client.GET(
          '/api/v1/me/communication-threads',
          inboxRequest,
        );
        assert.equal(inbox.response.status, 200);
        assert.equal(inbox.data?.items.length, 1);
        const conversation = inbox.data?.items[0];
        assert.ok(conversation);
        assert.equal(conversation.threadKind, 'session_chat');
        assert.equal(conversation.sessionRunId, runId);
        assert.equal(conversation.canPost, true);
        assert.equal(conversation.canModerate, true);
        const threadId = conversation.threadId;
        const path = { threadId };
        const messageRequest = {
          headers,
          params: { path },
          body: {
            body: 'Synthetic live session prompt.',
            idempotencyKey: 'com-02-prompt',
          },
        };
        const prompt = await client.POST(
          '/api/v1/me/communication-threads/{threadId}/messages',
          messageRequest,
        );
        assert.equal(prompt.response.status, 200);
        const promptId = prompt.data?.messageId;
        assert.ok(promptId);
        await signIn('learner-a');
        const unjoined = await client.GET(
          '/api/v1/me/communication-threads',
          inboxRequest,
        );
        assert.equal(unjoined.response.status, 200);
        assert.equal(unjoined.data?.items.length, 0);
        // Synthetic joined-device evidence; device pairing has its own
        // canonical delivery acceptance, not a second chat identity.
        psql(
          DATABASE,
          `INSERT INTO session_device_connections(id,run_id,participant_id,client_id,connected_at)
           SELECT gen_random_uuid(),'${runId}',sp.id,gen_random_uuid(),clock_timestamp()
           FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
           WHERE sp.session_id='${occurrenceId}' AND ce.person_id='${learnerId}';`,
        );
        const joined = await client.GET(
          '/api/v1/me/communication-threads',
          inboxRequest,
        );
        assert.equal(joined.response.status, 200);
        assert.equal(joined.data?.items[0]?.threadId, threadId);
        assert.equal(joined.data?.items[0]?.unreadCount, 1);
        assert.equal(joined.data?.items[0]?.canModerate, false);
        const read = await client.POST(
          '/api/v1/me/communication-threads/{threadId}/messages/{messageId}/read',
          { headers, params: { path: { threadId, messageId: promptId } } },
        );
        assert.equal(read.response.status, 200);
        const replyRequest = {
          headers,
          params: { path },
          body: {
            body: 'Synthetic live session reply.',
            replyToId: promptId,
            idempotencyKey: 'com-02-reply',
          },
        };
        const reply = await client.POST(
          '/api/v1/me/communication-threads/{threadId}/messages',
          replyRequest,
        );
        assert.equal(reply.response.status, 200);
        const replay = await client.POST(
          '/api/v1/me/communication-threads/{threadId}/messages',
          replyRequest,
        );
        assert.equal(replay.response.status, 200);
        assert.equal(replay.data?.messageId, reply.data?.messageId);
        await signIn('learner-b');
        const denied = await client.GET(
          '/api/v1/me/communication-threads/{threadId}/messages',
          { headers, params: { path } },
        );
        assert.ok([403, 404].includes(denied.response.status));
        await signIn('teacher-a');
        const finished = await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/finish',
          {
            headers,
            params: { path: { occurrenceId } },
            body: {
              runId,
              eventId: 'f1000000-0000-4000-8000-0000000000e4',
              requestId: 'f1000000-0000-4000-8000-0000000000e5',
            },
          },
        );
        assert.equal(
          finished.response.status,
          200,
          JSON.stringify(finished.error),
        );
        const closed = await client.GET(
          '/api/v1/me/communication-threads',
          inboxRequest,
        );
        assert.equal(closed.response.status, 200);
        assert.equal(closed.data?.items[0]?.state, 'closed');
        assert.equal(closed.data?.items[0]?.canPost, false);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM communication_messages m
             JOIN communication_threads t ON t.id=m.thread_id
             JOIN session_delivery_runs r ON r.id=t.session_run_id
             WHERE t.id='${threadId}' AND r.id='${runId}'
               AND r.state='ended' AND t.state='closed'`,
          ).trim(),
          '2',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM communication_read_states
             WHERE message_id='${promptId}' AND person_id='${learnerId}'`,
          ).trim(),
          '1',
        );
      });
      await test('CARE-01 authenticated safeguarding receipt, triage and closure', async () => {
        const learner = await signIn('learner-b');
        assert.ok(learner?.credential);
        const learnerHeaders = {
          authorization: 'Bearer ' + learner.credential,
        };
        const body = {
          operationId: IDS.fieldsOperation,
          personId: IDS.milo,
          contextKind: 'self',
          contextId: null,
          observedAt: new Date(Date.now() - 60_000).toISOString(),
          category: 'bullying',
          source: 'disclosed',
          observation: 'Synthetic safeguarding intake acceptance.',
          actionTaken: 'Synthetic staff contact.',
          idempotencyKey: 'care-01-learner-report',
        };
        const submit = () =>
          app.inject({
            method: 'POST',
            url: '/api/v1/safeguarding-reports',
            headers: learnerHeaders,
            payload: body,
          });
        const unavailable = await submit();
        assert.equal(unavailable.statusCode, 422);
        psql(
          DATABASE,
          `INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled)
             SELECT 'f5000000-0000-4000-8000-000000000201','${IDS.fieldsOperation}',id,code,true
             FROM capabilities WHERE code='safeguarding_intake';
           INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
             SELECT 'f5000000-0000-4000-8000-000000000202','${IDS.grace}',ra.role_id,ra.scope_id,now()-interval '1 minute'
             FROM role_assignments ra JOIN roles role ON role.id=ra.role_id
             JOIN entity_refs ref ON ref.id=ra.scope_id
             WHERE ra.person_id='${IDS.owen}' AND role.code='registrar'
               AND ref.kind='operation' AND ref.operation_id='${IDS.fieldsOperation}' LIMIT 1;`,
        );
        const first = await submit();
        assert.equal(first.statusCode, 200, first.body);
        const receipt = first.json<{
          reportId: string;
          receivedAt: string;
          state: string;
        }>();
        assert.equal(receipt.state, 'received');
        assert.deepEqual(Object.keys(receipt).sort(), [
          'receivedAt',
          'reportId',
          'state',
        ]);
        assert.equal(first.headers['cache-control'], 'private, no-store');
        const replay = await submit();
        assert.equal(replay.statusCode, 200, replay.body);
        assert.deepEqual(replay.json(), receipt);
        const changed = await app.inject({
          method: 'POST',
          url: '/api/v1/safeguarding-reports',
          headers: learnerHeaders,
          payload: { ...body, observation: 'Changed synthetic observation' },
        });
        assert.equal(changed.statusCode, 409);
        const queueUrl =
          '/api/v1/safeguarding-intake?operationId=' + IDS.fieldsOperation;
        const deniedQueue = await app.inject({
          method: 'GET',
          url: queueUrl,
          headers: learnerHeaders,
        });
        assert.ok([403, 404].includes(deniedQueue.statusCode));
        const receiptUrl =
          '/api/v1/safeguarding-reports/' + receipt.reportId + '/receipt';
        const ownReceipt = await app.inject({
          method: 'GET',
          url: receiptUrl,
          headers: learnerHeaders,
        });
        assert.equal(ownReceipt.statusCode, 200);
        assert.deepEqual(ownReceipt.json(), receipt);
        const outsider = await signIn('outsider');
        assert.ok(outsider?.credential);
        const deniedReceipt = await app.inject({
          method: 'GET',
          url: receiptUrl,
          headers: { authorization: 'Bearer ' + outsider.credential },
        });
        assert.equal(deniedReceipt.statusCode, 404);

        const responder = await signIn('teacher-b');
        assert.ok(responder?.credential);
        const responderHeaders = {
          authorization: 'Bearer ' + responder.credential,
          'x-becomuna-organization': IDS.fields,
          'x-becomuna-operation': IDS.fieldsOperation,
        };
        const queue = await app.inject({
          method: 'GET',
          url: queueUrl,
          headers: responderHeaders,
        });
        assert.equal(queue.statusCode, 200, queue.body);
        assert.ok(
          queue
            .json<{ items: { reportId: string }[] }>()
            .items.some((item) => item.reportId === receipt.reportId),
        );
        const triage = await app.inject({
          method: 'POST',
          url: '/api/v1/safeguarding-reports/' + receipt.reportId + '/triage',
          headers: responderHeaders,
          payload: {
            operationId: IDS.fieldsOperation,
            reason: 'Synthetic authorized review.',
            idempotencyKey: 'care-01-triage',
          },
        });
        assert.equal(triage.statusCode, 200, triage.body);
        const { caseId } = triage.json<{ caseId: string }>();
        const caseUrl = '/api/v1/safeguarding-cases/' + caseId;
        const intake = await app.inject({
          method: 'GET',
          url: caseUrl + '/intake?operationId=' + IDS.fieldsOperation,
          headers: responderHeaders,
        });
        assert.equal(intake.statusCode, 200, intake.body);
        assert.equal(
          intake.json<{ items: { reportId: string }[] }>().items[0]?.reportId,
          receipt.reportId,
        );
        const deniedIntake = await app.inject({
          method: 'GET',
          url: caseUrl + '/intake?operationId=' + IDS.fieldsOperation,
          headers: learnerHeaders,
        });
        assert.ok([403, 404].includes(deniedIntake.statusCode));
        for (const [expectedState, nextState] of [
          ['triaged', 'investigating'],
          ['investigating', 'resolved'],
          ['resolved', 'closed'],
        ]) {
          const transition = await app.inject({
            method: 'POST',
            url: caseUrl + '/transitions',
            headers: responderHeaders,
            payload: {
              operationId: IDS.fieldsOperation,
              expectedState,
              nextState,
              reason: 'Synthetic lifecycle acceptance.',
              idempotencyKey: 'care-01-' + nextState,
            },
          });
          assert.equal(transition.statusCode, 200, transition.body);
          assert.equal(transition.json<{ state: string }>().state, nextState);
        }
        assert.equal(
          psql(
            DATABASE,
            `SELECT c.state||'|'||count(e.id)::text
             FROM safeguarding_cases c
             JOIN safeguarding_reports r ON r.case_id=c.id
             JOIN safeguarding_events e ON e.case_id=c.id
             WHERE r.id='${receipt.reportId}' AND c.id='${caseId}'
             GROUP BY c.state`,
          ).trim(),
          'closed|4',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM safeguarding_case_access
             WHERE case_id='${caseId}' AND person_id='${IDS.milo}'`,
          ).trim(),
          '0',
        );
        psql(
          DATABASE,
          `UPDATE operation_capabilities SET enabled=false WHERE id='f5000000-0000-4000-8000-000000000201';
           UPDATE role_assignments SET revoked_at=now() WHERE id='f5000000-0000-4000-8000-000000000202';`,
        );
      });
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

        // Earlier subtests sign in; this request must carry no credential.
        credentials.replace('');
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

        const calendarOptions = {
          baseUrl: `http://127.0.0.1:${apiPort}`,
          accessToken: credentials.accessToken,
        };
        const calendar = await exportClassCalendar(calendarOptions, {
          classId: IDS.writing,
        });
        assert.equal(calendar.occurrenceCount, 2);
        assert.ok(calendar.content.includes('SUMMARY:Writing session'));
        assert.ok(
          calendar.content.includes(
            'UID:f1000000-0000-4000-8000-000000000047@becomuna',
          ),
        );
        await assert.rejects(
          exportClassCalendar(calendarOptions, {
            classId: IDS.composition,
          }),
        );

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
        const mine = await client.GET(
          '/api/v1/classes/{classId}/my-submissions',
          { params: { path: { classId: IDS.writing } } },
        );
        assert.equal(mine.response.status, 200);
        assert.equal(mine.data?.items.length, 1);
        assert.equal(mine.data?.items[0]?.id, submissionId);
        assert.ok(mine.data?.items[0]?.submittedAt);
        assert.equal('points' in (mine.data?.items[0] ?? {}), false);
        for (const route of [
          '/api/v1/classes/{classId}/staff-assignments',
          '/api/v1/classes/{classId}/staff-gradebook',
          '/api/v1/classes/{classId}/submissions',
        ] as const) {
          const denied = await client.GET(route, {
            params: { path: { classId: IDS.writing } },
          });
          assert.ok([403, 404].includes(denied.response.status));
        }

        await signIn('learner-b');
        const otherHistory = await client.GET(
          '/api/v1/classes/{classId}/my-submissions',
          { params: { path: { classId: IDS.writing } } },
        );
        assert.ok(
          [403, 404].includes(otherHistory.response.status) ||
            otherHistory.data?.items.every((item) => item.id !== submissionId),
        );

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
        // Grace's Class role resolves the operation's placement site as
        // metadata only; her authority is not narrowed to it.
        assert.equal(harborWorkspace.data?.workspace.siteScoped, false);
        const harborSite = await client.GET('/api/v1/auth/sessions/current', {
          headers: {
            'x-becomuna-organization': IDS.harbor,
            'x-becomuna-site': 'f1000000-0000-4000-8000-000000000004',
          },
        });
        assert.equal(harborSite.response.status, 200);
        assert.equal(harborSite.data?.workspace.siteScoped, true);
        const otherSite = await client.GET('/api/v1/auth/sessions/current', {
          headers: {
            'x-becomuna-organization': IDS.harbor,
            'x-becomuna-site': IDS.fieldsSite,
          },
        });
        assert.equal(otherSite.response.status, 404);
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
        assert.equal(visible.responseText, 'A useful paragraph.');
        assert.ok(visible.assignmentTitle);
        assert.ok(visible.submittedAt);
        assert.deepEqual(visible.attachments, []);
        assert.equal(visible.releasableGradeRevisionId, null);
        evaluationId = field(visible, 'evaluationId');
        const staff = await client.GET(
          '/api/v1/classes/{classId}/staff-assignments',
          { params: { path: { classId: IDS.writing } } },
        );
        assert.equal(staff.response.status, 200);
        assert.ok(
          staff.data?.items.some(
            (item) => item.assignmentId === IDS.assignment,
          ),
        );
        for (const route of [
          '/api/v1/classes/{classId}/staff-assignments',
          '/api/v1/classes/{classId}/staff-gradebook',
        ] as const) {
          const denied = await client.GET(route, {
            params: { path: { classId: IDS.composition } },
          });
          assert.equal(denied.response.status, 404);
        }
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
        const grades = await client.GET(
          '/api/v1/classes/{classId}/staff-gradebook',
          { params: { path: { classId: IDS.writing } } },
        );
        assert.equal(grades.response.status, 200);
        const grade = grades.data?.items.find(
          (item) => item.revisionId === gradeRevision,
        );
        assert.ok(grade);
        assert.equal(grade.learnerPersonId, IDS.ada);
        assert.equal(grade.releasedAt, null);
        assert.equal(Number(grade.points), 18.5);
        const review = await client.GET(
          '/api/v1/classes/{classId}/submissions',
          { params: { path: { classId: IDS.writing } } },
        );
        assert.equal(review.response.status, 200);
        assert.equal(
          review.data?.items.find((item) => item.id === submissionId)
            ?.releasableGradeRevisionId,
          gradeRevision,
        );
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
        workspaceOrganization = IDS.harbor;
        const review = await client.GET(
          '/api/v1/classes/{classId}/submissions',
          { params: { path: { classId: IDS.writing } } },
        );
        assert.equal(review.response.status, 200);
        assert.equal(
          review.data?.items.find((item) => item.id === submissionId)
            ?.releasableGradeRevisionId,
          null,
        );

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

      await test('REF-04b missing work for past-due assignment work', async () => {
        await signIn('teacher-a');
        workspaceOrganization = IDS.harbor;
        // A published assignment already past due, with nothing submitted.
        const missingIds = {
          assignment: 'f1350000-0000-4000-8000-000000000001',
          revision: 'f1350000-0000-4000-8000-000000000002',
          recipient: 'f1350000-0000-4000-8000-000000000003',
          item: 'f1350000-0000-4000-8000-000000000004',
          evaluation: 'f1350000-0000-4000-8000-000000000005',
        };
        psql(
          DATABASE,
          `WITH ce AS (
             SELECT id FROM class_enrollments
             WHERE class_id='${IDS.writing}' AND person_id='${IDS.ada}' AND state='active'
             LIMIT 1),
           a AS (INSERT INTO assignments(id,class_id,title,state)
             VALUES ('${missingIds.assignment}','${IDS.writing}','Reading log','published')),
           r AS (INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,due_at,published_at)
             VALUES ('${missingIds.revision}','${missingIds.assignment}',1,'Log your reading.',
               now()-interval '1 day',now()-interval '3 days')),
           g AS (INSERT INTO gradebook_items(id,class_id,assignment_id,administration_key,title,category,max_points)
             VALUES ('${missingIds.item}','${IDS.writing}','${missingIds.assignment}','none','Reading log','assignment',10)),
           rc AS (INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id)
             SELECT '${missingIds.recipient}','${missingIds.revision}',ce.id FROM ce)
           INSERT INTO evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
           SELECT '${missingIds.evaluation}','${missingIds.item}','none',ce.id,'${IDS.writing}' FROM ce`,
        );
        const outstanding = await client.GET(
          '/api/v1/classes/{classId}/outstanding-work',
          { params: { path: { classId: IDS.writing } } },
        );
        assert.equal(outstanding.response.status, 200);
        const due = outstanding.data?.items.find(
          (item) => item.evaluationId === missingIds.evaluation,
        );
        assert.ok(due);
        assert.equal(due.learnerPersonId, IDS.ada);
        assert.equal(due.recordedMissing, false);
        assert.equal(due.expectedHead, 0);
        assert.ok(
          !outstanding.data?.items.some(
            (item) => item.evaluationId === evaluationId,
          ),
          'submitted work is not outstanding',
        );
        const foreign = await client.GET(
          '/api/v1/classes/{classId}/outstanding-work',
          { params: { path: { classId: IDS.composition } } },
        );
        assert.equal(foreign.response.status, 404);
        const submitted = await client.POST(
          '/api/v1/classes/{classId}/evaluations/{evaluationId}/missing-work',
          {
            params: { path: { classId: IDS.writing, evaluationId } },
            body: { expectedHead: 1, idempotencyKey: 'missing-submitted' },
          },
        );
        assert.equal(submitted.response.status, 422);
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const recorded = await client.POST(
            '/api/v1/classes/{classId}/evaluations/{evaluationId}/missing-work',
            {
              params: {
                path: {
                  classId: IDS.writing,
                  evaluationId: missingIds.evaluation,
                },
              },
              body: { expectedHead: 0, idempotencyKey: 'missing-key-01' },
            },
          );
          assert.equal(recorded.response.status, 200);
          assert.equal(recorded.data?.disposition, 'missing');
        }
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) || '|' || bool_and(released_at IS NOT NULL)
               FROM evaluation_revisions
              WHERE evaluation_id='${missingIds.evaluation}' AND disposition='missing'`,
          ).trim(),
          '1|true',
        );
        // The grade producer notified Ada that work is missing.
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM notifications
              WHERE person_id='${IDS.ada}' AND kind='academic'
                AND payload->>'event'='missing'
                AND payload->>'evaluationId'='${missingIds.evaluation}'`,
          ).trim(),
          '1',
        );
        const readback = await client.GET(
          '/api/v1/classes/{classId}/outstanding-work',
          { params: { path: { classId: IDS.writing } } },
        );
        assert.equal(
          readback.data?.items.find(
            (item) => item.evaluationId === missingIds.evaluation,
          )?.recordedMissing,
          true,
        );
        const stale = await client.POST(
          '/api/v1/classes/{classId}/evaluations/{evaluationId}/missing-work',
          {
            params: {
              path: {
                classId: IDS.writing,
                evaluationId: missingIds.evaluation,
              },
            },
            body: { expectedHead: 0, idempotencyKey: 'missing-key-02' },
          },
        );
        assert.equal(stale.response.status, 409);
      });

      await test('REF-04c class announcements and organization alerts', async () => {
        await signIn('teacher-a');
        workspaceOrganization = IDS.harbor;
        const announcementBody = {
          title: 'Field trip on Friday',
          body: 'Bring a packed lunch.',
          idempotencyKey: 'announce-key-01',
        };
        let announcementId: string | undefined;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const posted = await client.POST(
            '/api/v1/classes/{classId}/announcements',
            {
              params: { path: { classId: IDS.writing } },
              body: announcementBody,
            },
          );
          assert.equal(
            posted.response.status,
            200,
            JSON.stringify(posted.error),
          );
          announcementId ??= posted.data?.announcementId;
          assert.equal(posted.data?.announcementId, announcementId);
        }
        const conflicting = await client.POST(
          '/api/v1/classes/{classId}/announcements',
          {
            params: { path: { classId: IDS.writing } },
            body: { ...announcementBody, body: 'Changed.' },
          },
        );
        assert.equal(conflicting.response.status, 409);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM notifications
              WHERE person_id='${IDS.ada}' AND kind='announcement'
                AND payload->>'announcementId'='${announcementId}'`,
          ).trim(),
          '1',
        );
        await signIn('learner-a');
        const visible = await client.GET(
          '/api/v1/classes/{classId}/announcements',
          { params: { path: { classId: IDS.writing } } },
        );
        assert.equal(visible.response.status, 200);
        assert.equal(visible.data?.canPost, false);
        assert.ok(
          visible.data?.items.some(
            (item) => item.announcementId === announcementId,
          ),
        );
        const learnerPost = await client.POST(
          '/api/v1/classes/{classId}/announcements',
          {
            params: { path: { classId: IDS.writing } },
            body: { ...announcementBody, idempotencyKey: 'announce-key-02' },
          },
        );
        assert.equal(learnerPost.response.status, 404);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM class_announcements
              WHERE class_id='${IDS.writing}'`,
          ).trim(),
          '1',
        );
        await signIn('outsider');
        const hidden = await client.GET(
          '/api/v1/classes/{classId}/announcements',
          { params: { path: { classId: IDS.writing } } },
        );
        assert.equal(hidden.response.status, 404);
        await signIn('teacher-a');
        workspaceOrganization = IDS.harbor;
        const withdrawn = await client.POST(
          '/api/v1/class-announcements/{announcementId}/withdraw',
          { params: { path: { announcementId: announcementId ?? '' } } },
        );
        assert.equal(withdrawn.response.status, 200);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM notifications
              WHERE payload->>'announcementId'='${announcementId}'
                AND state <> 'archived'`,
          ).trim(),
          '0',
        );

        await signIn('teacher-a');
        workspaceOrganization = IDS.harbor;
        const teacherAlert = await client.POST(
          '/api/v1/organizations/{organizationId}/alerts',
          {
            params: { path: { organizationId: IDS.harbor } },
            body: {
              title: 'Not allowed',
              body: 'Teachers do not send alerts.',
              idempotencyKey: 'alert-key-00',
            },
          },
        );
        assert.equal(teacherAlert.response.status, 404);
        assert.equal(
          psql(DATABASE, 'SELECT count(*) FROM organization_alerts').trim(),
          '0',
        );
        await signIn('staff-a');
        workspaceOrganization = IDS.harbor;
        const sent = await client.POST(
          '/api/v1/organizations/{organizationId}/alerts',
          {
            params: { path: { organizationId: IDS.harbor } },
            body: {
              title: 'Early dismissal',
              body: 'School closes at noon because of snow.',
              idempotencyKey: 'alert-key-01',
            },
          },
        );
        assert.equal(sent.response.status, 200, JSON.stringify(sent.error));
        const alertId = sent.data?.alertId ?? '';
        assert.equal(
          psql(
            DATABASE,
            `SELECT a.recipient_count = count(n.id) AND count(n.id) > 0
               FROM organization_alerts a
               JOIN notifications n
                 ON n.kind='safety' AND n.payload->>'alertId'=a.id::text
              WHERE a.id='${alertId}'
              GROUP BY a.recipient_count`,
          ).trim(),
          't',
        );
        const listed = await client.GET(
          '/api/v1/organizations/{organizationId}/alerts',
          { params: { path: { organizationId: IDS.harbor } } },
        );
        assert.equal(listed.response.status, 200);
        assert.ok(listed.data?.items.some((item) => item.alertId === alertId));
        const read = await client.GET('/api/v1/alerts/{alertId}', {
          params: { path: { alertId } },
        });
        assert.equal(read.response.status, 200);
        await signIn('outsider');
        const denied = await client.GET('/api/v1/alerts/{alertId}', {
          params: { path: { alertId } },
        });
        assert.equal(denied.response.status, 404);
      });

      await test('REF-04d web push subscriptions', async () => {
        const endpoint = 'https://fcm.googleapis.com/fcm/send/ref-04d';
        const keys = { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) };
        await signIn('learner-a');
        const listed = await client.GET('/api/v1/me/push-subscriptions');
        assert.equal(listed.response.status, 200);
        assert.equal(listed.data?.publicKey, WEB_PUSH_PUBLIC_KEY);
        assert.deepEqual(listed.data?.items, []);
        let subscriptionId: string | undefined;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const saved = await client.PUT('/api/v1/me/push-subscriptions', {
            body: {
              endpoint,
              keys,
              userAgent: 'Synthetic browser',
              idempotencyKey: 'push-key-01',
            },
          });
          assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
          subscriptionId ??= saved.data?.subscriptionId;
          assert.equal(saved.data?.subscriptionId, subscriptionId);
        }
        const mine = await client.GET('/api/v1/me/push-subscriptions');
        assert.deepEqual(
          mine.data?.items.map((item) => item.endpoint),
          [endpoint],
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM notification_push_subscriptions
              WHERE person_id='${IDS.ada}' AND revoked_at IS NULL`,
          ).trim(),
          '1',
        );
        // Another person cannot see the subscription or remove it.
        await signIn('outsider');
        const theirs = await client.GET('/api/v1/me/push-subscriptions');
        assert.deepEqual(theirs.data?.items, []);
        const notRemoved = await client.POST(
          '/api/v1/me/push-subscriptions/removal',
          { body: { endpoint } },
        );
        assert.equal(notRemoved.response.status, 200);
        assert.equal(notRemoved.data?.removed, false);
        // An urgent alert is queued as a push for the subscribed learner.
        await signIn('staff-a');
        workspaceOrganization = IDS.harbor;
        const sent = await client.POST(
          '/api/v1/organizations/{organizationId}/alerts',
          {
            params: { path: { organizationId: IDS.harbor } },
            body: {
              title: 'Late start',
              body: 'School opens two hours late.',
              idempotencyKey: 'alert-key-02',
            },
          },
        );
        assert.equal(sent.response.status, 200, JSON.stringify(sent.error));
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM notification_deliveries d
              JOIN notifications n ON n.id=d.notification_id
              WHERE n.person_id='${IDS.ada}' AND d.channel='push'
                AND n.payload->>'alertId'='${sent.data?.alertId ?? ''}'`,
          ).trim(),
          '1',
        );
        await signIn('learner-a');
        const removed = await client.POST(
          '/api/v1/me/push-subscriptions/removal',
          { body: { endpoint } },
        );
        assert.equal(removed.data?.removed, true);
        const again = await client.POST(
          '/api/v1/me/push-subscriptions/removal',
          { body: { endpoint } },
        );
        assert.equal(again.data?.removed, false);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM notification_push_subscriptions
              WHERE person_id='${IDS.ada}' AND revoked_at IS NULL`,
          ).trim(),
          '0',
        );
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
        const changedBookingPayload = await client.POST(
          '/api/v1/conference-bookings',
          {
            body: {
              slotId: IDS.slotC,
              learnerId: IDS.ada,
              idempotencyKey: 'book-slot-a',
            },
          },
        );
        assert.equal(changedBookingPayload.response.status, 409);
        assert.equal(
          becomunaError(changedBookingPayload.error)?.code,
          'conflict',
        );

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
        const replayedReplacement = await client.POST(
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
        assert.equal(replayedReplacement.response.status, 200);
        assert.equal(
          field(replayedReplacement.data ?? {}, 'bookingId'),
          replacementId,
        );
        const changedReplacementPayload = await client.POST(
          '/api/v1/conference-bookings/{bookingId}/replacement',
          {
            params: { path: { bookingId } },
            body: {
              slotId: IDS.slotB,
              learnerId: IDS.ada,
              idempotencyKey: 'replace-01',
            },
          },
        );
        assert.equal(changedReplacementPayload.response.status, 409);
        const failedReplacement = await client.POST(
          '/api/v1/conference-bookings/{bookingId}/replacement',
          {
            params: { path: { bookingId: replacementId } },
            body: {
              slotId: IDS.slotB,
              learnerId: IDS.ada,
              idempotencyKey: 'replace-full',
            },
          },
        );
        assert.equal(failedReplacement.response.status, 409);
        const preservedReplacement = psql(
          DATABASE,
          `SELECT state FROM conference_bookings WHERE id = '${replacementId}'`,
        ).trim();
        assert.equal(preservedReplacement, 'booked');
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
        const bookingEvents = psql(
          DATABASE,
          `SELECT count(*) FROM domain_events
           WHERE aggregate_type = 'conference_booking'
             AND aggregate_id IN ('${bookingId}', '${replacementId}')
             AND event_kind IN (
               'conference.booking.created',
               'conference.booking.cancelled'
             )`,
        ).trim();
        assert.equal(Number(bookingEvents) >= 2, true);
      });

      await test('API-E2E-06 teacher conference lifecycle and restricted follow-up', async () => {
        await signIn('teacher-a');
        workspaceOrganization = IDS.harbor;
        const created = await client.POST('/api/v1/conference-series', {
          body: {
            operationId: IDS.harborOperation,
            title: 'Fall progress conferences',
            idempotencyKey: 'create-progress-series',
          },
        });
        assert.equal(created.response.status, 201);
        const seriesId = field(created.data ?? {}, 'seriesId');
        assert.deepEqual(created.data, { seriesId, state: 'draft' });
        const startsAt = new Date(Date.now() + 86_400_000).toISOString();
        const endsAt = new Date(Date.now() + 87_600_000).toISOString();
        const slot = await client.POST(
          '/api/v1/conference-series/{seriesId}/slots',
          {
            params: { path: { seriesId } },
            body: {
              calendarId: IDS.harborCalendar,
              title: 'Progress conference',
              startsAt,
              endsAt,
              capacity: 1,
              idempotencyKey: 'create-progress-slot',
            },
          },
        );
        assert.equal(slot.response.status, 201);
        const slotId = field(slot.data ?? {}, 'slotId');
        assert.deepEqual(slot.data, {
          slotId,
          eventId: field(slot.data ?? {}, 'eventId'),
          seriesId,
          startsAt,
          endsAt,
          capacity: 1,
        });
        const published = await client.POST(
          '/api/v1/conference-series/{seriesId}/publication',
          { params: { path: { seriesId } } },
        );
        assert.equal(published.response.status, 200);
        assert.deepEqual(published.data, { seriesId, state: 'published' });
        // Office hours: three 15-minute slots a week for two weeks.
        const firstStartsAt = new Date(
          Math.ceil((Date.now() + 2 * 86_400_000) / 60_000) * 60_000,
        ).toISOString();
        const runBody = {
          calendarId: IDS.harborCalendar,
          title: 'Office hours',
          firstStartsAt,
          slotMinutes: 15,
          slotsPerDay: 3,
          weeks: 2,
          capacity: 1,
          idempotencyKey: 'create-office-hours',
        };
        const run = await client.POST(
          '/api/v1/conference-series/{seriesId}/slot-runs',
          { params: { path: { seriesId } }, body: runBody },
        );
        assert.equal(run.response.status, 201, JSON.stringify(run.error));
        const runSlots = run.data?.slots ?? [];
        assert.equal(runSlots.length, 6);
        assert.equal(runSlots[0]?.startsAt, firstStartsAt);
        assert.equal(
          Date.parse(runSlots[1]?.startsAt ?? '') - Date.parse(firstStartsAt),
          15 * 60_000,
        );
        const weekGap =
          Date.parse(runSlots[3]?.startsAt ?? '') - Date.parse(firstStartsAt);
        assert.ok(Math.abs(weekGap - 7 * 86_400_000) <= 3_600_000);
        const runReplay = await client.POST(
          '/api/v1/conference-series/{seriesId}/slot-runs',
          { params: { path: { seriesId } }, body: runBody },
        );
        assert.equal(runReplay.response.status, 201);
        assert.deepEqual(runReplay.data, run.data);
        const tooLong = await client.POST(
          '/api/v1/conference-series/{seriesId}/slot-runs',
          {
            params: { path: { seriesId } },
            body: { ...runBody, weeks: 27, idempotencyKey: 'too-long' },
          },
        );
        assert.equal(tooLong.response.status, 400);
        const series = await client.GET('/api/v1/conference-series', {
          params: { query: { operationId: IDS.harborOperation } },
        });
        assert.equal(series.response.status, 200);
        const publishedSeries = series.data?.items.find(
          (item) => field(item, 'id') === seriesId,
        );
        assert.ok(publishedSeries);
        assert.equal(field(publishedSeries, 'state'), 'published');
        assert.equal(
          field(publishedSeries, 'operationId'),
          IDS.harborOperation,
        );

        await signIn('guardian-a');
        const discovered = await client.GET('/api/v1/conference-slots', {
          params: { query: { learnerId: IDS.ada } },
        });
        assert.equal(discovered.response.status, 200);
        assert.equal(
          discovered.data?.items.some((item) => field(item, 'id') === slotId),
          true,
        );
        const booked = await client.POST('/api/v1/conference-bookings', {
          body: {
            slotId,
            learnerId: IDS.ada,
            idempotencyKey: 'book-created-series',
          },
        });
        assert.equal(booked.response.status, 201);
        const bookingId = field(booked.data ?? {}, 'bookingId');
        assert.deepEqual(booked.data, {
          bookingId,
          slotId,
          learnerId: IDS.ada,
          state: 'booked',
        });
        const bookings = await client.GET('/api/v1/conference-bookings');
        assert.equal(bookings.response.status, 200);
        const currentBooking = bookings.data?.items.find(
          (item) => field(item, 'id') === bookingId,
        );
        assert.ok(currentBooking);
        assert.equal(field(currentBooking, 'learnerId'), IDS.ada);
        assert.equal(field(currentBooking, 'state'), 'booked');
        const family = await loadGuardianWorkspace(sdkOptions, IDS.harbor);
        const dependent = family.items.find(
          (item) => item.dependent.personId === IDS.ada,
        );
        assert.ok(dependent);
        assert.deepEqual(
          dependent.conferences.find((item) => item.id === bookingId),
          currentBooking,
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM conference_bookings
              WHERE id='${bookingId}' AND learner_id='${IDS.ada}'`,
          ).trim(),
          '1',
        );

        await signIn('teacher-a');
        workspaceOrganization = IDS.harbor;
        const prepared = await client.POST(
          '/api/v1/conference-bookings/{bookingId}/preparation',
          {
            params: { path: { bookingId } },
            body: {
              idempotencyKey: 'prepare-created-series',
              body: 'Review writing samples and attendance evidence.',
              visibility: 'staff_private',
            },
          },
        );
        assert.equal(prepared.response.status, 200);
        assert.deepEqual(prepared.data, {
          bookingId,
          noteId: field(prepared.data ?? {}, 'noteId'),
          visibility: 'staff_private',
          state: 'prepared',
        });
        const completed = await client.POST(
          '/api/v1/conference-bookings/{bookingId}/completion',
          {
            params: { path: { bookingId } },
            body: {
              idempotencyKey: 'complete-created-series',
              outcome: 'held',
              note: 'Send the next-step learning plan to the guardian.',
              visibility: 'authorized_participants',
              followUp: { title: 'Review next writing steps' },
            },
          },
        );
        assert.equal(completed.response.status, 200);
        assert.deepEqual(completed.data, {
          bookingId,
          noteId: field(completed.data ?? {}, 'noteId'),
          outcome: 'held',
          state: 'completed',
          visibility: 'authorized_participants',
        });
        const exactCompletionReplay = await client.POST(
          '/api/v1/conference-bookings/{bookingId}/completion',
          {
            params: { path: { bookingId } },
            body: {
              idempotencyKey: 'complete-created-series',
              outcome: 'held',
              note: 'Send the next-step learning plan to the guardian.',
              visibility: 'authorized_participants',
              followUp: { title: 'Review next writing steps' },
            },
          },
        );
        assert.equal(exactCompletionReplay.response.status, 200);
        assert.deepEqual(exactCompletionReplay.data, completed.data);
        const changedCompletionReplay = await client.POST(
          '/api/v1/conference-bookings/{bookingId}/completion',
          {
            params: { path: { bookingId } },
            body: {
              idempotencyKey: 'complete-created-series',
              outcome: 'held',
              note: 'Send the next-step learning plan to the guardian.',
              visibility: 'authorized_participants',
            },
          },
        );
        assert.equal(changedCompletionReplay.response.status, 409);

        await signIn('guardian-a');
        const notes = await client.GET(
          '/api/v1/conference-bookings/{bookingId}/notes',
          { params: { path: { bookingId } } },
        );
        assert.equal(notes.response.status, 200);
        assert.equal(notes.data?.items.length, 1);
        assert.equal(
          field(notes.data?.items[0] ?? {}, 'body'),
          'Send the next-step learning plan to the guardian.',
        );
        assert.equal(field(notes.data?.items[0] ?? {}, 'bookingId'), bookingId);
        assert.equal(
          field(notes.data?.items[0] ?? {}, 'visibility'),
          'authorized_participants',
        );
        const feed = await client.GET('/api/v1/me/notifications', {
          params: { query: { limit: 10 } },
        });
        assert.equal(feed.response.status, 200);
        assert.equal(
          feed.response.headers.get('cache-control'),
          'private, no-store',
        );
        // A well-formed cursor naming no notification of this person is the
        // caller's invalid request, not a server fault.
        const foreignCursor = await client.GET('/api/v1/me/notifications', {
          params: {
            query: {
              limit: 10,
              cursor: Buffer.from(randomUUID(), 'utf8').toString('base64url'),
            },
          },
        });
        assert.equal(foreignCursor.response.status, 400);
        assert.equal(foreignCursor.error?.code, 'invalid_request');
        const notification = feed.data?.items.find(
          (item) => item.payload['bookingId'] === bookingId,
        );
        assert.ok(notification);
        assert.equal(notification.kind, 'reminder');
        assert.equal(notification.state, 'unread');
        const notificationId = notification.id;
        const producerEventId = psql(
          DATABASE,
          `SELECT id FROM domain_events
            WHERE aggregate_id='${bookingId}'
              AND aggregate_type='conference_booking'
              AND event_kind='conference.booking.created'`,
        ).trim();
        assert.ok(producerEventId);
        assert.deepEqual(notification.payload, {
          source: 'conference_booking',
          eventId: producerEventId,
          bookingId,
          eventKind: 'conference.booking.created',
        });
        const persistedNotification: unknown = JSON.parse(
          psql(
            DATABASE,
            `SELECT jsonb_build_object(
               'personId', person_id, 'kind', kind,
               'state', state, 'payload', payload
             ) FROM notifications WHERE id='${notificationId}'`,
          ),
        );
        assert.deepEqual(persistedNotification, {
          personId: IDS.ruth,
          kind: notification.kind,
          state: notification.state,
          payload: notification.payload,
        });

        for (const subject of ['teacher-a', 'learner-b']) {
          await signIn(subject);
          const otherFeed = await client.GET('/api/v1/me/notifications', {
            params: { query: { limit: 99 } },
          });
          assert.equal(otherFeed.response.status, 200);
          assert.ok(
            otherFeed.data?.items.every((item) => item.id !== notificationId),
          );
          const deniedRead = await client.POST(
            '/api/v1/me/notifications/{notificationId}/read',
            { params: { path: { notificationId } } },
          );
          assert.equal(deniedRead.response.status, 404);
          const deniedDismiss = await client.POST(
            '/api/v1/me/notifications/{notificationId}/dismiss',
            { params: { path: { notificationId } } },
          );
          assert.equal(deniedDismiss.response.status, 404);
          const deniedThrough = await client.POST(
            '/api/v1/me/notifications/read-all',
            { body: { through: notificationId } },
          );
          assert.equal(deniedThrough.response.status, 404);
          const otherUnread = await client.GET('/api/v1/me/notifications', {
            params: { query: { limit: 99, state: 'unread' } },
          });
          assert.equal(otherUnread.response.status, 200);
          assert.ok(
            otherUnread.data?.items.every((item) => item.id !== notificationId),
          );
        }
        assert.equal(
          psql(
            DATABASE,
            `SELECT state FROM notifications WHERE id='${notificationId}'`,
          ).trim(),
          'unread',
        );
        await signIn('guardian-a');
        const unreadBefore = await client.GET(
          '/api/v1/me/notifications/summary',
        );
        assert.equal(unreadBefore.response.status, 200);
        assert.equal(
          unreadBefore.data?.unread,
          Number(
            psql(
              DATABASE,
              `SELECT count(*) FROM notifications
                WHERE person_id='${IDS.ruth}' AND state='unread'`,
            ).trim(),
          ),
        );
        const unreadFeed = await client.GET('/api/v1/me/notifications', {
          params: { query: { limit: 99, state: 'unread' } },
        });
        assert.equal(unreadFeed.response.status, 200);
        assert.ok(
          unreadFeed.data?.items.some((item) => item.id === notificationId),
        );
        assert.ok(
          unreadFeed.data?.items.every((item) => item.state === 'unread'),
        );
        const read = await client.POST(
          '/api/v1/me/notifications/{notificationId}/read',
          {
            params: {
              path: { notificationId: field(notification, 'id') },
            },
          },
        );
        assert.equal(read.response.status, 200);
        assert.equal(field(read.data ?? {}, 'state'), 'read');
        const readReplay = await client.POST(
          '/api/v1/me/notifications/{notificationId}/read',
          { params: { path: { notificationId } } },
        );
        assert.equal(readReplay.response.status, 200);
        assert.deepEqual(readReplay.data, read.data);
        const updatedFeed = await client.GET('/api/v1/me/notifications', {
          params: { query: { limit: 10 } },
        });
        assert.equal(updatedFeed.response.status, 200);
        assert.deepEqual(
          updatedFeed.data?.items.find((item) => item.id === notificationId),
          { ...notification, state: 'read' },
        );
        const unreadAfter = await client.GET(
          '/api/v1/me/notifications/summary',
        );
        assert.equal(unreadAfter.response.status, 200);
        assert.equal(
          unreadAfter.data?.unread,
          (unreadBefore.data?.unread ?? 0) - 1,
        );
        const unreadAfterFeed = await client.GET('/api/v1/me/notifications', {
          params: { query: { limit: 99, state: 'unread' } },
        });
        assert.ok(
          unreadAfterFeed.data?.items.every(
            (item) => item.id !== notificationId,
          ),
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM notifications
              WHERE id='${notificationId}' AND state='read'`,
          ).trim(),
          '1',
        );
        const unreadAgain = await client.POST(
          '/api/v1/me/notifications/{notificationId}/unread',
          { params: { path: { notificationId } } },
        );
        assert.equal(unreadAgain.response.status, 200);
        assert.equal(unreadAgain.data?.state, 'unread');
        const unreadRestored = await client.GET(
          '/api/v1/me/notifications/summary',
        );
        assert.equal(unreadRestored.data?.unread, unreadBefore.data?.unread);
        const readAll = await client.POST('/api/v1/me/notifications/read-all', {
          body: { through: notificationId },
        });
        assert.equal(readAll.response.status, 200);
        assert.ok((readAll.data?.read ?? 0) >= 1);
        assert.equal(
          psql(
            DATABASE,
            `SELECT state FROM notifications WHERE id='${notificationId}'`,
          ).trim(),
          'read',
        );
        const dismissed = await client.POST(
          '/api/v1/me/notifications/{notificationId}/dismiss',
          { params: { path: { notificationId } } },
        );
        assert.equal(dismissed.response.status, 200);
        assert.equal(dismissed.data?.state, 'archived');
        const dismissedAgain = await client.POST(
          '/api/v1/me/notifications/{notificationId}/dismiss',
          { params: { path: { notificationId } } },
        );
        assert.equal(dismissedAgain.response.status, 200);
        const readAfterDismiss = await client.POST(
          '/api/v1/me/notifications/{notificationId}/read',
          { params: { path: { notificationId } } },
        );
        assert.equal(readAfterDismiss.response.status, 404);
        assert.equal(
          psql(
            DATABASE,
            `SELECT state FROM notifications WHERE id='${notificationId}'`,
          ).trim(),
          'archived',
        );
        const noQuiet = await client.GET('/api/v1/me/notification-quiet-hours');
        assert.equal(noQuiet.response.status, 200);
        assert.equal(noQuiet.data?.quietHours, null);
        const badZone = await client.PUT(
          '/api/v1/me/notification-quiet-hours',
          {
            body: { startsAt: '21:00', endsAt: '07:00', timeZone: 'Mars/Base' },
          },
        );
        assert.equal(badZone.response.status, 400);
        const sameTimes = await client.PUT(
          '/api/v1/me/notification-quiet-hours',
          { body: { startsAt: '07:00', endsAt: '07:00', timeZone: 'UTC' } },
        );
        assert.equal(sameTimes.response.status, 400);
        const quiet = await client.PUT('/api/v1/me/notification-quiet-hours', {
          body: {
            startsAt: '21:30',
            endsAt: '07:00',
            timeZone: 'America/Chicago',
          },
        });
        assert.equal(quiet.response.status, 200);
        assert.equal(quiet.data?.quietHours?.startsAt, '21:30');
        assert.equal(quiet.data?.quietHours?.endsAt, '07:00');
        assert.equal(quiet.data?.quietHours?.timeZone, 'America/Chicago');
        assert.equal(
          psql(
            DATABASE,
            `SELECT to_char(starts_at,'HH24:MI')||'|'||to_char(ends_at,'HH24:MI')||'|'||time_zone
               FROM notification_quiet_hours WHERE person_id='${IDS.ruth}'`,
          ).trim(),
          '21:30|07:00|America/Chicago',
        );
        const quietRead = await client.GET(
          '/api/v1/me/notification-quiet-hours',
        );
        assert.deepEqual(quietRead.data, quiet.data);
        await signIn('teacher-a');
        const otherQuiet = await client.GET(
          '/api/v1/me/notification-quiet-hours',
        );
        assert.equal(otherQuiet.response.status, 200);
        assert.equal(otherQuiet.data?.quietHours, null);
        await signIn('guardian-a');
        const cleared = await client.DELETE(
          '/api/v1/me/notification-quiet-hours',
        );
        assert.equal(cleared.response.status, 200);
        assert.equal(cleared.data?.quietHours, null);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM notification_quiet_hours WHERE person_id='${IDS.ruth}'`,
          ).trim(),
          '0',
        );
        const noDigest = await client.GET('/api/v1/me/notification-digest');
        assert.equal(noDigest.response.status, 200);
        assert.equal(noDigest.data?.digest, null);
        const weeklyWithoutDay = await client.PUT(
          '/api/v1/me/notification-digest',
          { body: { cadence: 'weekly', sendAt: '08:00', timeZone: 'UTC' } },
        );
        assert.equal(weeklyWithoutDay.response.status, 400);
        const digestBadZone = await client.PUT(
          '/api/v1/me/notification-digest',
          {
            body: { cadence: 'daily', sendAt: '08:00', timeZone: 'Mars/Base' },
          },
        );
        assert.equal(digestBadZone.response.status, 400);
        const weekly = await client.PUT('/api/v1/me/notification-digest', {
          body: {
            cadence: 'weekly',
            sendAt: '17:30',
            weekday: 5,
            timeZone: 'Europe/London',
          },
        });
        assert.equal(weekly.response.status, 200);
        assert.deepEqual(
          {
            cadence: weekly.data?.digest?.cadence,
            sendAt: weekly.data?.digest?.sendAt,
            weekday: weekly.data?.digest?.weekday,
            timeZone: weekly.data?.digest?.timeZone,
          },
          {
            cadence: 'weekly',
            sendAt: '17:30',
            weekday: 5,
            timeZone: 'Europe/London',
          },
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT cadence||'|'||to_char(send_at,'HH24:MI')||'|'||weekday||'|'||time_zone
               FROM notification_digest_schedules WHERE person_id='${IDS.ruth}'`,
          ).trim(),
          'weekly|17:30|5|Europe/London',
        );
        const daily = await client.PUT('/api/v1/me/notification-digest', {
          body: { cadence: 'daily', sendAt: '07:15', timeZone: 'UTC' },
        });
        assert.equal(daily.response.status, 200);
        assert.equal(daily.data?.digest?.weekday, null);
        const digestRead = await client.GET('/api/v1/me/notification-digest');
        assert.deepEqual(digestRead.data, daily.data);
        await signIn('teacher-a');
        const otherDigest = await client.GET('/api/v1/me/notification-digest');
        assert.equal(otherDigest.response.status, 200);
        assert.equal(otherDigest.data?.digest, null);
        await signIn('guardian-a');
        const digestCleared = await client.DELETE(
          '/api/v1/me/notification-digest',
        );
        assert.equal(digestCleared.response.status, 200);
        assert.equal(digestCleared.data?.digest, null);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM notification_digest_schedules WHERE person_id='${IDS.ruth}'`,
          ).trim(),
          '0',
        );
        const persisted = psql(
          DATABASE,
          `SELECT b.state, count(DISTINCT n.id), max(de.event_kind),
                   count(DISTINCT intent.id)
             FROM conference_bookings b
             LEFT JOIN conference_notes n ON n.booking_id=b.id
             LEFT JOIN domain_events de ON de.aggregate_id=b.id
           LEFT JOIN notifications intent ON intent.payload->>'bookingId'=b.id::text
             WHERE b.id='${bookingId}'
             GROUP BY b.state`,
        ).trim();
        assert.match(
          persisted,
          /^completed\|2\|conference\.booking\.created\|1$/,
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM support_actions
             WHERE action='Review next writing steps' AND state='pending'`,
          ).trim(),
          '1',
        );
      });

      await test('API-E2E-07 and 15 formal SIS, restricted records and workspaces', async () => {
        psql(
          DATABASE,
          `INSERT INTO capabilities(id,code,name) VALUES
               ('f5000000-0000-4000-8000-000000000101','institutional_academic_record','Academic records')
             ON CONFLICT (code) DO NOTHING;
             INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled)
             VALUES ('f5000000-0000-4000-8000-000000000102','${IDS.fieldsOperation}',
               (SELECT id FROM capabilities WHERE code='institutional_academic_record'),
               'institutional_academic_record',true)
             ON CONFLICT (operation_id,capability_id) DO NOTHING;
             INSERT INTO grading_policies(id,owner_id,name)
             VALUES ('f5000000-0000-4000-8000-000000000103','f1000000-0000-4000-8000-000000000002','Letter policy')
             ON CONFLICT DO NOTHING;
             INSERT INTO grading_policy_versions(id,policy_id,revision,rules,state)
             VALUES ('f5000000-0000-4000-8000-000000000104','f5000000-0000-4000-8000-000000000103',1,'{}','published')
             ON CONFLICT DO NOTHING;
             INSERT INTO class_grade_checkpoints(id,class_id,code,title,kind)
             VALUES ('f5000000-0000-4000-8000-000000000105','${IDS.fieldsClass}','final','Final','final')
             ON CONFLICT DO NOTHING;
             INSERT INTO class_outcomes(
               id,class_enrollment_id,kind,result,policy_version_id,actor_id,
               decided_at,grade_checkpoint_id,class_id
             ) VALUES (
               'f5000000-0000-4000-8000-000000000106','${IDS.fieldsClassEnrollment}',
               'grade','{"grade":"A"}','f5000000-0000-4000-8000-000000000104',
               '${IDS.owen}',now(),'f5000000-0000-4000-8000-000000000105','${IDS.fieldsClass}'
             ) ON CONFLICT DO NOTHING;
             INSERT INTO calendars(id,operation_id,name,timezone)
             VALUES ('f5000000-0000-4000-8000-000000000107','${IDS.fieldsOperation}','Fields school calendar','America/Los_Angeles')
             ON CONFLICT DO NOTHING;
             INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
             VALUES ('f5000000-0000-4000-8000-000000000108','f5000000-0000-4000-8000-000000000107',
               'School day','supervision',now()-interval '1 hour',now()+interval '1 hour','scheduled')
             ON CONFLICT DO NOTHING;
             INSERT INTO spaces(id,site_id,name,capacity,kind,status)
             VALUES ('f5000000-0000-4000-8000-000000000109','${IDS.fieldsSite}','Learning room',30,'classroom','active')
             ON CONFLICT DO NOTHING;
             INSERT INTO supervision_blocks(id,operation_id,event_id,space_id)
             VALUES ('f5000000-0000-4000-8000-00000000010a','${IDS.fieldsOperation}',
               'f5000000-0000-4000-8000-000000000108','f5000000-0000-4000-8000-000000000109')
             ON CONFLICT DO NOTHING;
             INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at)
             VALUES ('f5000000-0000-4000-8000-00000000010b','f5000000-0000-4000-8000-00000000010a',
               '${IDS.fieldsEnrollment}','${IDS.milo}','${IDS.sam}',now()-interval '45 minutes')
             ON CONFLICT DO NOTHING;`,
        );

        await signIn('teacher-b');
        workspaceOrganization = IDS.fields;
        const year = await client.POST('/api/v1/academic-years', {
          body: {
            operationId: IDS.fieldsOperation,
            name: '2026-2027',
            startsOn: '2026-08-15',
            endsOn: '2027-06-15',
            idempotencyKey: 'fields-year-2026',
          },
        });
        assert.equal(year.response.status, 200);
        const yearId = field(year.data ?? {}, 'academicYearId');
        assert.deepEqual(year.data, { academicYearId: yearId });
        const term = await client.POST('/api/v1/academic-terms', {
          body: {
            academicYearId: yearId,
            name: 'Fall 2026',
            startsOn: '2026-08-15',
            endsOn: '2026-12-18',
            idempotencyKey: 'fields-term-fall',
          },
        });
        assert.equal(term.response.status, 200);
        const termId = field(term.data ?? {}, 'academicTermId');
        assert.deepEqual(term.data, {
          academicTermId: termId,
          academicYearId: yearId,
        });
        const student = await client.POST('/api/v1/academic-students', {
          body: {
            operationId: IDS.fieldsOperation,
            personId: IDS.milo,
            studentNumber: 'FIELDS-2026-0001',
            idempotencyKey: 'milo-student-record',
          },
        });
        assert.equal(student.response.status, 200);
        const studentRecordId = field(student.data ?? {}, 'studentRecordId');
        assert.deepEqual(student.data, { studentRecordId, status: 'active' });
        const placement = await client.POST('/api/v1/academic-placements', {
          body: {
            studentRecordId,
            enrollmentId: IDS.fieldsEnrollment,
            academicYearId: yearId,
            gradeLevel: '10',
            validFrom: '2026-08-15T00:00:00Z',
            idempotencyKey: 'milo-grade-10',
          },
        });
        assert.equal(placement.response.status, 200);
        assert.deepEqual(placement.data, {
          academicPlacementId: field(
            placement.data ?? {},
            'academicPlacementId',
          ),
          studentRecordId,
        });

        // Evidence belongs to the physical site's local day, not the
        // database session's date or the calendar's time zone.
        const [attendanceDate, otherDate] = psql(
          DATABASE,
          `SELECT (p.arrived_at AT TIME ZONE site.timezone)::date,
                  (p.arrived_at AT TIME ZONE site.timezone)::date - 1
           FROM physical_presence p
           JOIN supervision_blocks sb ON sb.id=p.block_id
           JOIN spaces sp ON sp.id=sb.space_id
           JOIN sites site ON site.id=sp.site_id
           WHERE p.id='f5000000-0000-4000-8000-00000000010b'`,
        )
          .trim()
          .split('|');
        assert.ok(attendanceDate);
        assert.ok(otherDate);
        const mismatchedAttendance = await client.POST(
          '/api/v1/daily-attendance',
          {
            body: {
              enrollmentId: IDS.fieldsEnrollment,
              attendanceDate: otherDate,
              state: 'present',
              presenceIds: ['f5000000-0000-4000-8000-00000000010b'],
              idempotencyKey: 'milo-wrong-local-day',
            },
          },
        );
        assert.equal(mismatchedAttendance.response.status, 422);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM daily_attendance
             WHERE enrollment_id='${IDS.fieldsEnrollment}'
               AND attendance_date='${otherDate}'`,
          ).trim(),
          '0',
        );
        const attendance = await client.POST('/api/v1/daily-attendance', {
          body: {
            enrollmentId: IDS.fieldsEnrollment,
            attendanceDate,
            state: 'present',
            presenceIds: ['f5000000-0000-4000-8000-00000000010b'],
            idempotencyKey: 'milo-present-01',
          },
        });
        assert.equal(
          attendance.response.status,
          200,
          JSON.stringify(attendance.error),
        );
        const attendanceId = field(attendance.data ?? {}, 'attendanceId');
        assert.deepEqual(attendance.data, {
          attendanceId,
          state: 'present',
          isCurrent: true,
        });
        const correctedAttendance = await client.POST(
          '/api/v1/daily-attendance',
          {
            body: {
              enrollmentId: IDS.fieldsEnrollment,
              attendanceDate,
              state: 'late',
              priorAttendanceId: attendanceId,
              presenceIds: ['f5000000-0000-4000-8000-00000000010b'],
              idempotencyKey: 'milo-late-correction',
            },
          },
        );
        assert.equal(
          correctedAttendance.response.status,
          200,
          JSON.stringify(correctedAttendance.error),
        );

        const correctedAttendanceId = field(
          correctedAttendance.data ?? {},
          'attendanceId',
        );
        const attendanceReplay = await client.POST('/api/v1/daily-attendance', {
          body: {
            enrollmentId: IDS.fieldsEnrollment,
            attendanceDate,
            state: 'late',
            priorAttendanceId: attendanceId,
            presenceIds: ['f5000000-0000-4000-8000-00000000010b'],
            idempotencyKey: 'milo-late-correction',
          },
        });
        assert.equal(attendanceReplay.response.status, 200);
        assert.equal(
          field(attendanceReplay.data ?? {}, 'attendanceId'),
          correctedAttendanceId,
        );
        const staleCorrection = await client.POST('/api/v1/daily-attendance', {
          body: {
            enrollmentId: IDS.fieldsEnrollment,
            attendanceDate,
            state: 'excused',
            priorAttendanceId: attendanceId,
            presenceIds: [],
            idempotencyKey: 'milo-stale-correction',
          },
        });
        assert.equal(staleCorrection.response.status, 422);
        const attendanceRows: unknown = JSON.parse(
          psql(
            DATABASE,
            `SELECT json_agg(json_build_object(
                'id', id, 'state', state, 'isCurrent', is_current,
                'supersedesId', supersedes_id
              ) ORDER BY is_current)
              FROM daily_attendance
              WHERE enrollment_id='${IDS.fieldsEnrollment}'
                AND attendance_date='${attendanceDate}'`,
          ),
        );
        assert.deepEqual(attendanceRows, [
          {
            id: attendanceId,
            state: 'present',
            isCurrent: false,
            supersedesId: null,
          },
          {
            id: correctedAttendanceId,
            state: 'late',
            isCurrent: true,
            supersedesId: attendanceId,
          },
        ]);

        const adopted = await client.POST('/api/v1/official-academic-grades', {
          body: {
            studentRecordId,
            outcomeId: 'f5000000-0000-4000-8000-000000000106',
            termId,
            idempotencyKey: 'milo-final-grade-a',
          },
        });
        assert.equal(adopted.response.status, 200);
        const gradeId = field(adopted.data ?? {}, 'officialGradeId');
        assert.deepEqual(adopted.data, {
          officialGradeId: gradeId,
          isCurrent: true,
        });
        const credit = await client.POST('/api/v1/academic-credit-awards', {
          body: {
            officialGradeId: gradeId,
            credits: '1',
            subject: 'Composition',
            idempotencyKey: 'milo-composition-credit',
          },
        });
        assert.equal(credit.response.status, 200);
        const creditAwardId = field(credit.data ?? {}, 'creditAwardId');
        assert.deepEqual(credit.data, {
          creditAwardId,
          credits: '1',
          officialGradeId: gradeId,
        });
        const transcript = await client.POST('/api/v1/academic-transcripts', {
          body: {
            studentRecordId,
            operationId: IDS.fieldsOperation,
            idempotencyKey: 'milo-transcript-1',
          },
        });
        assert.equal(transcript.response.status, 200);
        const issuanceId = field(transcript.data ?? {}, 'issuanceId');
        assert.deepEqual(transcript.data, {
          issuanceId,
          studentRecordId,
          kind: 'transcript',
          supersedesId: null,
        });

        const originalSnapshot = psql(
          DATABASE,
          `SELECT snapshot::text FROM academic_record_issuances
             WHERE id='${issuanceId}'`,
        ).trim();
        const replay = await client.POST('/api/v1/academic-transcripts', {
          body: {
            studentRecordId,
            operationId: IDS.fieldsOperation,
            idempotencyKey: 'milo-transcript-1',
          },
        });
        assert.equal(replay.response.status, 200);
        assert.deepEqual(replay.data, transcript.data);

        psql(
          DATABASE,
          `UPDATE class_outcomes SET is_current=false
               WHERE id='f5000000-0000-4000-8000-000000000106';
           INSERT INTO class_outcomes(
               id,class_enrollment_id,kind,result,policy_version_id,actor_id,
               decided_at,supersedes_id,is_current,grade_checkpoint_id,class_id
             ) VALUES (
               'f5000000-0000-4000-8000-000000000110','${IDS.fieldsClassEnrollment}',
               'grade','{"grade":"A-"}','f5000000-0000-4000-8000-000000000104',
               '${IDS.owen}',now(),'f5000000-0000-4000-8000-000000000106',true,
               'f5000000-0000-4000-8000-000000000105','${IDS.fieldsClass}'
             );`,
        );
        const correctedGrade = await client.POST(
          '/api/v1/official-academic-grades',
          {
            body: {
              studentRecordId,
              outcomeId: 'f5000000-0000-4000-8000-000000000110',
              termId,
              priorGradeId: gradeId,
              idempotencyKey: 'milo-final-grade-a-minus',
            },
          },
        );
        assert.equal(correctedGrade.response.status, 200);
        const transcriptCorrection = await client.POST(
          '/api/v1/academic-transcripts',
          {
            body: {
              studentRecordId,
              operationId: IDS.fieldsOperation,
              priorIssuanceId: issuanceId,
              idempotencyKey: 'milo-transcript-2',
            },
          },
        );
        assert.equal(transcriptCorrection.response.status, 200);
        assert.deepEqual(transcriptCorrection.data, {
          issuanceId: field(transcriptCorrection.data ?? {}, 'issuanceId'),
          studentRecordId,
          kind: 'transcript',
          supersedesId: issuanceId,
        });

        const correctionReplay = await client.POST(
          '/api/v1/academic-transcripts',
          {
            body: {
              studentRecordId,
              operationId: IDS.fieldsOperation,
              priorIssuanceId: issuanceId,
              idempotencyKey: 'milo-transcript-2',
            },
          },
        );
        assert.equal(correctionReplay.response.status, 200);
        assert.deepEqual(correctionReplay.data, transcriptCorrection.data);
        const staleTranscriptCorrection = await client.POST(
          '/api/v1/academic-transcripts',
          {
            body: {
              studentRecordId,
              operationId: IDS.fieldsOperation,
              priorIssuanceId: issuanceId,
              idempotencyKey: 'milo-transcript-stale',
            },
          },
        );
        assert.ok(
          [400, 409, 422].includes(staleTranscriptCorrection.response.status),
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT snapshot::text FROM academic_record_issuances
               WHERE id='${issuanceId}'`,
          ).trim(),
          originalSnapshot,
        );

        psql(
          DATABASE,
          `INSERT INTO requirements(id,owner_id,code,title)
             VALUES ('f5000000-0000-4000-8000-000000000111','f1000000-0000-4000-8000-000000000002',
               'composition-credit','Composition credit');
             INSERT INTO requirement_versions(id,requirement_id,revision,criteria,state)
             VALUES ('f5000000-0000-4000-8000-000000000112','f5000000-0000-4000-8000-000000000111',1,'{}','published');
             INSERT INTO graduation_requirements(id,operation_id,revision,state)
             VALUES ('f5000000-0000-4000-8000-000000000113','${IDS.fieldsOperation}',1,'published');
             INSERT INTO graduation_requirement_lines(id,graduation_requirement_id,requirement_version_id,required)
             VALUES ('f5000000-0000-4000-8000-000000000114','f5000000-0000-4000-8000-000000000113',
               'f5000000-0000-4000-8000-000000000112',true);
             INSERT INTO academic_requirement_fulfillments(
               id,student_record_id,requirement_set_id,requirement_key,credit_award_id,decided_by,decided_at
             ) VALUES ('f5000000-0000-4000-8000-000000000115','${studentRecordId}',
               'f5000000-0000-4000-8000-000000000113','composition-credit','${creditAwardId}',
               '${IDS.owen}',now());`,
        );
        const eligibility = await client.GET('/api/v1/graduation-eligibility', {
          params: {
            query: {
              studentRecordId,
              requirementId: 'f5000000-0000-4000-8000-000000000113',
            },
          },
        });
        assert.equal(eligibility.response.status, 200);
        assert.equal(eligibility.data?.['eligible'], true);
        const graduation = await client.POST('/api/v1/graduation-decisions', {
          body: {
            studentRecordId,
            requirementId: 'f5000000-0000-4000-8000-000000000113',
            decision: 'approved',
            idempotencyKey: 'milo-graduation-approved',
          },
        });
        assert.equal(graduation.response.status, 200);
        assert.deepEqual(graduation.data, {
          graduationDecisionId: field(
            graduation.data ?? {},
            'graduationDecisionId',
          ),
          decision: 'approved',
          isCurrent: true,
        });

        const healthDetails = { observation: 'Synthetic health visit' };
        const health = await client.POST('/api/v1/student-health-visits', {
          body: {
            operationId: IDS.fieldsOperation,
            personId: IDS.milo,
            occurredAt: new Date().toISOString(),
            details: healthDetails,
            idempotencyKey: 'milo-health-visit',
          },
        });
        assert.equal(health.response.status, 200, JSON.stringify(health.error));
        const healthId = field(health.data ?? {}, 'healthVisitId');
        const goals = { milestones: ['Review writing plan'] };
        const support = await client.POST('/api/v1/student-support-plans', {
          body: {
            operationId: IDS.fieldsOperation,
            personId: IDS.milo,
            goals,
            idempotencyKey: 'milo-support-plan',
          },
        });
        assert.equal(
          support.response.status,
          200,
          JSON.stringify(support.error),
        );
        const supportId = field(support.data ?? {}, 'supportPlanId');
        assert.deepEqual(
          JSON.parse(
            psql(
              DATABASE,
              `SELECT details FROM health_visits WHERE id='${healthId}'`,
            ),
          ),
          healthDetails,
        );
        assert.deepEqual(
          JSON.parse(
            psql(
              DATABASE,
              `SELECT goals FROM support_plans WHERE id='${supportId}'`,
            ),
          ),
          goals,
        );
        const sensitive = await client.POST(
          '/api/v1/student-safeguarding-cases',
          {
            body: {
              operationId: IDS.fieldsOperation,
              personId: IDS.milo,
              details: { category: 'restricted-integration-test' },
              idempotencyKey: 'milo-safeguarding-case',
            },
          },
        );
        assert.equal(sensitive.response.status, 200);
        assert.deepEqual(sensitive.data, {
          safeguardingCaseId: field(sensitive.data ?? {}, 'safeguardingCaseId'),
          state: 'open',
        });
        const safeguardingId = field(
          sensitive.data ?? {},
          'safeguardingCaseId',
        );
        const scopedRecords = await client.GET(
          '/api/v1/restricted-student-records',
          {
            params: {
              query: {
                operationId: IDS.fieldsOperation,
                personId: IDS.milo,
              },
            },
          },
        );
        assert.equal(scopedRecords.response.status, 200);
        assert.deepEqual(
          scopedRecords.data?.records.find(
            (item) => item.recordId === safeguardingId,
          )?.details,
          { category: 'restricted-integration-test' },
        );
        assert.deepEqual(
          JSON.parse(
            psql(
              DATABASE,
              `SELECT details FROM safeguarding_cases WHERE id='${safeguardingId}'`,
            ),
          ),
          { category: 'restricted-integration-test' },
        );
        const custody = await client.POST('/api/v1/student-custody-holds', {
          body: {
            operationId: IDS.fieldsOperation,
            personId: IDS.milo,
            reason: 'Restricted custody fixture',
            validFrom: new Date(Date.now() - 60_000).toISOString(),
            idempotencyKey: 'milo-custody-hold',
          },
        });
        assert.equal(custody.response.status, 200);
        assert.deepEqual(custody.data, {
          custodyHoldId: field(custody.data ?? {}, 'custodyHoldId'),
          state: 'active',
        });

        await signIn('teacher-a');
        workspaceOrganization = IDS.fields;
        const deniedSensitiveRead = await client.GET(
          '/api/v1/restricted-student-records',
          {
            params: {
              query: {
                operationId: IDS.fieldsOperation,
                personId: IDS.milo,
              },
            },
          },
        );
        assert.equal(deniedSensitiveRead.response.status, 200);
        assert.deepEqual(deniedSensitiveRead.data, {
          personId: IDS.milo,
          records: [],
        });

        await signIn('teacher-b');
        workspaceOrganization = IDS.fields;
        const query = { operationId: IDS.fieldsOperation };
        const students = await client.GET('/api/v1/academic-students', {
          params: { query },
        });
        assert.equal(students.response.status, 200);
        const studentProjection = students.data?.items.find(
          (item) => item.id === studentRecordId,
        );
        assert.ok(studentProjection);
        assert.equal(studentProjection.personId, IDS.milo);
        assert.equal(studentProjection.studentNumber, 'FIELDS-2026-0001');

        const transcripts = await client.GET('/api/v1/academic-transcripts', {
          params: { query },
        });
        assert.equal(transcripts.response.status, 200);
        const correctedIssuanceId = field(
          transcriptCorrection.data ?? {},
          'issuanceId',
        );
        const issued = transcripts.data?.items.find(
          (item) => item.id === correctedIssuanceId,
        );
        assert.ok(issued);
        assert.equal(issued.studentRecordId, studentRecordId);
        assert.equal(issued.learnerId, IDS.milo);
        assert.equal(issued.supersedesId, issuanceId);
        const persistedSnapshot = psql(
          DATABASE,
          `SELECT snapshot::text FROM academic_record_issuances
             WHERE id='${correctedIssuanceId}'`,
        ).trim();
        assert.deepEqual(issued.snapshot, JSON.parse(persistedSnapshot));
        assert.equal(issued.snapshot.student_number, 'FIELDS-2026-0001');
        assert.equal(issued.snapshot.grades.length, 1);
        assert.equal(issued.snapshot.grades[0]?.class_id, IDS.fieldsClass);
        assert.deepEqual(issued.snapshot.grades[0]?.result, { grade: 'A-' });
        assert.equal(issued.snapshot.grades[0]?.credits, 1);

        const identity = issued.snapshot.metadata;
        assert.ok(identity);
        assert.equal(identity.version, 2);
        assert.equal(identity.issuer_id, IDS.fields);
        assert.equal(identity.operation_id, IDS.fieldsOperation);
        assert.equal(
          identity.student_name,
          psql(
            DATABASE,
            `SELECT concat_ws(' ',given_name,family_name)
               FROM persons WHERE id='${IDS.milo}'`,
          ).trim(),
        );
        assert.equal(
          identity.issuer_name,
          psql(
            DATABASE,
            `SELECT coalesce(legal_name,name) FROM organizations
               WHERE id='${IDS.fields}'`,
          ).trim(),
        );
        const coursework = issued.snapshot.grades[0]?.metadata;
        assert.ok(coursework);
        assert.equal(coursework.term_id, termId);
        assert.equal(coursework.term_name, 'Fall 2026');
        assert.equal(coursework.year_name, '2026-2027');
        assert.equal(
          coursework.class_title,
          psql(
            DATABASE,
            `SELECT title FROM classes WHERE id='${IDS.fieldsClass}'`,
          ).trim(),
        );
        assert.equal(Number(coursework.recorded_credit_units), 1);
        assert.equal(coursework.credit_awards.length, 1);
        assert.equal(coursework.credit_awards[0]?.award_id, creditAwardId);
        assert.equal(coursework.credit_awards[0]?.grade_id, gradeId);
        assert.equal(coursework.credit_awards[0]?.subject, 'Composition');
        assert.equal(Number(coursework.credit_awards[0]?.credit_units), 1);
        const original = transcripts.data?.items.find(
          (item) => item.id === issuanceId,
        );
        assert.ok(original);
        assert.deepEqual(original.snapshot, JSON.parse(originalSnapshot));
        assert.equal(
          psql(
            DATABASE,
            `SELECT grade_id FROM academic_record_grade_pins
               WHERE issuance_id='${correctedIssuanceId}'`,
          ).trim(),
          field(correctedGrade.data ?? {}, 'officialGradeId'),
        );

        const formalRead = psql(
          DATABASE,
          `SELECT
              (SELECT count(*) FROM academic_record_issuances WHERE student_record_id='${studentRecordId}') AS issuances,
              (SELECT count(*) FROM official_academic_grades WHERE student_record_id='${studentRecordId}') AS grades,
              (SELECT count(*) FROM daily_attendance WHERE enrollment_id='${IDS.fieldsEnrollment}') AS attendance,
              (SELECT count(*) FROM credit_awards WHERE student_record_id='${studentRecordId}') AS credits`,
        ).trim();
        assert.equal(formalRead, '2|2|2|1');

        await signIn('learner-b');
        const learnerWorkspace = await client.GET('/api/v1/workspaces/me');
        assert.equal(learnerWorkspace.response.status, 200);
        assert.equal(Boolean(learnerWorkspace.data?.sections), true);
        await signIn('teacher-a');
        workspaceOrganization = IDS.harbor;
        const teacherWorkspace = await client.GET('/api/v1/workspaces/me');
        assert.equal(teacherWorkspace.response.status, 200);
        await signIn('guardian-a');
        const guardianWorkspace = await client.GET('/api/v1/workspaces/me');
        assert.equal(guardianWorkspace.response.status, 200);
        await signIn('teacher-b');
        workspaceOrganization = IDS.fields;
        const registrarWorkspace = await client.GET('/api/v1/workspaces/me');
        assert.equal(registrarWorkspace.response.status, 200);

        psql(
          DATABASE,
          `INSERT INTO staff_assignments(
               id,operation_id,person_id,role,valid_from,valid_to
             ) VALUES (
               'f5000000-0000-4000-8000-000000000120','${IDS.fieldsOperation}','${IDS.sam}',
               'room_facilitator',now(),now()+interval '1 day'
             ) ON CONFLICT DO NOTHING;
             INSERT INTO supervision_staff(
               id,block_id,person_id,role,staff_assignment_id,operation_id,
               assigned_by,assigned_at
             ) VALUES (
               'f5000000-0000-4000-8000-000000000121','f5000000-0000-4000-8000-00000000010a',
               '${IDS.sam}','primary','f5000000-0000-4000-8000-000000000120',
               '${IDS.fieldsOperation}','${IDS.owen}',now()
             ) ON CONFLICT DO NOTHING;
             INSERT INTO role_assignments(
               id,person_id,role_id,scope_id,valid_from
             ) VALUES (
               'f5000000-0000-4000-8000-000000000125','${IDS.sam}',
               (SELECT id FROM roles WHERE code='room_facilitator'),
               'f1000000-0000-4000-8000-000000000072',now()
             ) ON CONFLICT DO NOTHING;
             INSERT INTO notifications(id,person_id,kind,payload,state)
             VALUES
               ('f5000000-0000-4000-8000-000000000122','${IDS.ruth}','announcement',
                '{"title":"Second","position":2,"effectiveFrom":"2020-01-01T00:00:00Z"}','unread'),
               ('f5000000-0000-4000-8000-000000000123','${IDS.ruth}','announcement',
                '{"title":"First","position":1,"effectiveFrom":"2020-01-01T00:00:00Z"}','unread'),
               ('f5000000-0000-4000-8000-000000000124','${IDS.ruth}','announcement',
                '{"title":"Future","position":0,"effectiveFrom":"2099-01-01T00:00:00Z"}','unread');`,
        );
        await signIn('staff-a');
        workspaceOrganization = IDS.fields;
        const pickup = await client.POST('/api/v1/pickup-decisions', {
          body: {
            presenceId: 'f5000000-0000-4000-8000-00000000010b',
            collectorId: IDS.ruth,
            idempotencyKey: 'milo-pickup-denied',
          },
        });
        assert.equal(pickup.response.status, 200);
        assert.deepEqual(pickup.data, {
          pickupId: field(pickup.data ?? {}, 'pickupId'),
          decision: 'denied',
        });
        const facilitatorWorkspace = await client.GET('/api/v1/workspaces/me');
        assert.equal(facilitatorWorkspace.response.status, 200);
        await signIn('guardian-a');
        const highlights = await client.GET('/api/v1/dashboard-highlights');
        assert.equal(highlights.response.status, 200);
        assert.deepEqual(
          highlights.data?.items.map((item) => item.title),
          ['First', 'Second'],
        );
      });

      await test('SCHOOL-OPS-01 trips, course changes, transfer, release, health and diploma', async () => {
        const chess = 'f5000000-0000-4000-8000-000000000201';
        const algebra = 'f5000000-0000-4000-8000-000000000205';
        const closed = 'f5000000-0000-4000-8000-000000000206';
        psql(
          DATABASE,
          `INSERT INTO classes(id,deployment_id,title,state,delivery_mode)
             VALUES ('${chess}','${IDS.fieldsDeployment}','Chess','active','onsite'),
               ('${algebra}','${IDS.fieldsDeployment}','Algebra','active','onsite'),
               ('${closed}','${IDS.fieldsDeployment}','Closed studio','active','onsite');
           INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state)
             VALUES ('f5000000-0000-4000-8000-000000000203','${IDS.fieldsDeployment}','${chess}',
               now()-interval '1 day','enrolled','{}','open'),
               ('f5000000-0000-4000-8000-000000000204','${IDS.fieldsDeployment}','${algebra}',
               now()-interval '1 day','enrolled','{}','open');
           INSERT INTO guardian_authorities(
             id,guardian_id,dependent_id,scope,verified_by,valid_from
           ) VALUES ('f5000000-0000-4000-8000-000000000202','${IDS.ruth}','${IDS.milo}',
             '{"enrollment":true}','${IDS.owen}',now()-interval '1 day');`,
        );
        const inFields = async (subject: string) => {
          await signIn(subject);
          workspaceOrganization = IDS.fields;
        };
        const guardian = async () => {
          await signIn('guardian-a');
        };
        const operation = { query: { operationId: IDS.fieldsOperation } };
        const refused = (result: { response: Response }, status = 404) =>
          assert.equal(result.response.status, status);

        // Field trip: staff propose and authorize, the guardian consents, staff take attendance.
        await inFields('teacher-b');
        const tripBody = {
          operationId: IDS.fieldsOperation,
          title: 'Tide pools',
          destination: 'North beach',
          startsAt: '2027-02-01T17:00:00.000Z',
          endsAt: '2027-02-01T21:00:00.000Z',
          permissionText: 'I permit this trip.',
          permissionVersion: '1',
          idempotencyKey: 'ops-trip-0001',
        };
        const trip = await client.POST('/api/v1/field-trips', {
          body: tripBody,
        });
        assert.equal(trip.response.status, 200, JSON.stringify(trip.error));
        const tripId = field(trip.data ?? {}, 'tripId');
        const tripReplay = await client.POST('/api/v1/field-trips', {
          body: tripBody,
        });
        assert.deepEqual(tripReplay.data, trip.data);
        const tripPath = { params: { path: { tripId } } };
        const invite = (key: string) =>
          client.POST('/api/v1/field-trips/{tripId}/participants', {
            ...tripPath,
            body: { enrollmentId: IDS.fieldsEnrollment, idempotencyKey: key },
          });
        refused(await invite('ops-invite-early'), 422);
        const authorized = await client.POST(
          '/api/v1/field-trips/{tripId}/authorization',
          { ...tripPath, body: {} },
        );
        assert.equal(authorized.data?.state, 'authorized');
        const candidates = await client.GET(
          '/api/v1/field-trips/{tripId}/candidates',
          tripPath,
        );
        assert.deepEqual(
          candidates.data?.items.map((item) => item.enrollmentId),
          [IDS.fieldsEnrollment],
        );
        const invited = await invite('ops-invite-0001');
        const participantId = field(invited.data ?? {}, 'participantId');
        assert.equal((await invite('ops-invite-0002')).response.status, 409);
        const participantPath = { params: { path: { participantId } } };
        const attend = (state: 'present' | 'absent', key: string) =>
          client.POST(
            '/api/v1/field-trip-participants/{participantId}/attendance',
            { ...participantPath, body: { state, idempotencyKey: key } },
          );
        refused(await attend('present', 'ops-attend-early'), 422);

        const permit = () =>
          client.POST(
            '/api/v1/field-trip-participants/{participantId}/permission',
            { ...participantPath, body: { decision: 'granted' } },
          );
        await signIn('learner-b');
        refused(await permit());
        await guardian();
        const family = await client.GET('/api/v1/me/field-trips');
        assert.equal(family.data?.items[0]?.givenName, 'Milo');
        const permitted = await permit();
        assert.equal(
          permitted.response.status,
          200,
          JSON.stringify(permitted.error),
        );
        const familyTrip = await client.GET(
          '/api/v1/field-trips/{tripId}',
          tripPath,
        );
        assert.deepEqual(familyTrip.data?.participants, []);
        refused(
          await client.GET('/api/v1/field-trips/{tripId}/candidates', tripPath),
        );

        await inFields('teacher-b');
        assert.equal(
          (await attend('absent', 'ops-attend-0001')).response.status,
          200,
        );
        assert.equal(
          (await attend('present', 'ops-attend-0002')).response.status,
          200,
        );
        assert.equal(
          (await attend('absent', 'ops-attend-0002')).response.status,
          409,
        );
        const finished = await client.POST(
          '/api/v1/field-trips/{tripId}/completion',
          { ...tripPath, body: {} },
        );
        assert.equal(finished.data?.state, 'completed');
        refused(await attend('absent', 'ops-attend-late'), 422);

        // Course change: a minor's request waits for the guardian, then the registrar places the learner.
        await signIn('learner-b');
        const classes = await client.GET('/api/v1/course-change-classes', {
          params: { query: { learnerId: IDS.milo } },
        });
        assert.equal(
          classes.data?.items.find((item) => item.classId === chess)?.placed,
          false,
        );
        refused(
          await client.GET('/api/v1/course-change-classes', {
            params: { query: { learnerId: IDS.ada } },
          }),
        );
        const change = await client.POST('/api/v1/course-change-requests', {
          body: {
            learnerId: IDS.milo,
            kind: 'add',
            classId: chess,
            idempotencyKey: 'ops-change-0001',
          },
        });
        assert.equal(change.response.status, 200, JSON.stringify(change.error));
        const requestId = field(change.data ?? {}, 'requestId');
        const changePath = { params: { path: { requestId } } };
        const guardianDecision = () =>
          client.POST(
            '/api/v1/course-change-requests/{requestId}/guardian-decision',
            { ...changePath, body: { decision: 'approved' } },
          );
        const decide = () =>
          client.POST('/api/v1/course-change-requests/{requestId}/decision', {
            ...changePath,
            body: {
              decision: 'approved',
              creditMode: 'audit',
              idempotencyKey: 'ops-change-decide',
            },
          });
        refused(await guardianDecision());
        await inFields('teacher-b');
        refused(await decide(), 422);
        await guardian();
        const mine = await client.GET('/api/v1/me/course-change-requests');
        assert.equal(mine.data?.items[0]?.canApprove, true);
        assert.equal((await guardianDecision()).response.status, 200);
        refused(await decide());
        await inFields('teacher-b');
        const decided = await decide();
        assert.equal(
          decided.data?.state,
          'approved',
          JSON.stringify(decided.error),
        );
        assert.equal((await decide()).response.status, 200);
        assert.equal(
          psql(
            DATABASE,
            `SELECT string_agg(state||':'||credit_mode, ',') FROM class_enrollments
               WHERE class_id='${chess}' AND person_id='${IDS.milo}'`,
          ).trim(),
          'active:audit',
        );

        // For credit: placement uses the admission the learner already accepted.
        await guardian();
        const forCredit = await client.POST('/api/v1/course-change-requests', {
          body: {
            learnerId: IDS.milo,
            kind: 'add',
            classId: algebra,
            idempotencyKey: 'ops-change-0002',
          },
        });
        assert.equal(forCredit.response.status, 200);
        const notOpen = await client.POST('/api/v1/course-change-requests', {
          body: {
            learnerId: IDS.milo,
            kind: 'add',
            classId: closed,
            idempotencyKey: 'ops-change-0003',
          },
        });
        refused(notOpen, 422);
        await inFields('teacher-b');
        const creditDecision = () =>
          client.POST('/api/v1/course-change-requests/{requestId}/decision', {
            params: {
              path: { requestId: field(forCredit.data ?? {}, 'requestId') },
            },
            body: {
              decision: 'approved',
              creditMode: 'credit',
              idempotencyKey: 'ops-credit-decide',
            },
          });
        refused(await creditDecision(), 422);
        psql(
          DATABASE,
          `UPDATE offering_versions SET configuration='{"creditEligible":true}'
             WHERE id=(SELECT offering_version_id FROM deployments WHERE id='${IDS.fieldsDeployment}');
           INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name)
             VALUES ('f5000000-0000-4000-8000-000000000210','${IDS.milo}','${IDS.fieldsOperation}','Milo Learner')
             ON CONFLICT DO NOTHING;
           INSERT INTO applications(id,deployment_id,person_id,state)
             VALUES ('f5000000-0000-4000-8000-000000000207','${IDS.fieldsDeployment}','${IDS.milo}','decided');
           INSERT INTO admission_decisions(id,application_id,actor_id,decision,reason,decided_at)
             VALUES ('f5000000-0000-4000-8000-000000000208','f5000000-0000-4000-8000-000000000207',
               '${IDS.owen}','admit','Synthetic admission',now());
           INSERT INTO admission_offers(id,decision_id,state)
             VALUES ('f5000000-0000-4000-8000-000000000209','f5000000-0000-4000-8000-000000000208','accepted');`,
        );
        const credited = await creditDecision();
        assert.equal(
          credited.response.status,
          200,
          JSON.stringify(credited.error),
        );

        // Leaving a class ends that placement only.
        await guardian();
        const drop = await client.POST('/api/v1/course-change-requests', {
          body: {
            learnerId: IDS.milo,
            kind: 'drop',
            classId: chess,
            idempotencyKey: 'ops-change-0004',
          },
        });
        assert.equal(drop.response.status, 200, JSON.stringify(drop.error));
        await inFields('teacher-b');
        const dropped = await client.POST(
          '/api/v1/course-change-requests/{requestId}/decision',
          {
            params: {
              path: { requestId: field(drop.data ?? {}, 'requestId') },
            },
            body: { decision: 'approved', idempotencyKey: 'ops-drop-decide' },
          },
        );
        assert.equal(
          dropped.response.status,
          200,
          JSON.stringify(dropped.error),
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT string_agg(c.title||':'||ce.state, ',' ORDER BY c.title)
               FROM class_enrollments ce JOIN classes c ON c.id=ce.class_id
               WHERE ce.person_id='${IDS.milo}' AND ce.class_id IN ('${chess}','${algebra}')`,
          ).trim(),
          'Algebra:active,Chess:withdrawn',
        );

        // Records transfer: only the learner's own current transcript can be handed off.
        await guardian();
        const transfer = await client.POST(
          '/api/v1/records-transfer-requests',
          {
            body: {
              learnerId: IDS.milo,
              destinationName: 'Hillside School',
              lastDay: '2027-01-29',
              idempotencyKey: 'ops-transfer-0001',
            },
          },
        );
        assert.equal(
          transfer.response.status,
          200,
          JSON.stringify(transfer.error),
        );
        const ownTransfers = await client.GET(
          '/api/v1/me/records-transfer-requests',
        );
        assert.deepEqual(ownTransfers.data?.items[0]?.transcripts, []);
        await inFields('teacher-b');
        const transfers = await client.GET(
          '/api/v1/records-transfer-requests',
          { params: operation },
        );
        const transcripts = transfers.data?.items[0]?.transcripts ?? [];
        assert.equal(transcripts.length, 1);
        const currentTranscript = transcripts[0]?.id ?? '';
        const supersededTranscript = psql(
          DATABASE,
          `SELECT supersedes_id FROM academic_record_issuances WHERE id='${currentTranscript}'`,
        ).trim();
        const handoff = (transcriptId: string) =>
          client.POST('/api/v1/records-transfer-requests/{requestId}/handoff', {
            params: {
              path: { requestId: field(transfer.data ?? {}, 'requestId') },
            },
            body: {
              transcriptId,
              deliveryMethod: 'Registered mail',
              receipt: 'R-100',
            },
          });
        refused(await handoff(supersededTranscript), 422);
        const handed = await handoff(currentTranscript);
        assert.equal(handed.response.status, 200, JSON.stringify(handed.error));

        // Credential release: named recipient only, each opening recorded, revocation final.
        const releasable = await client.GET('/api/v1/releasable-records', {
          params: operation,
        });
        const recipients = releasable.data?.items.find(
          (item) => item.issuanceId === currentTranscript,
        )?.recipients;
        assert.ok(recipients?.some((item) => item.personId === IDS.ruth));
        const release = (recipientId: string, key: string) =>
          client.POST('/api/v1/credential-releases', {
            body: {
              issuanceId: currentTranscript,
              recipientId,
              purpose: 'guardian',
              expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
              idempotencyKey: key,
            },
          });
        assert.notEqual(
          (await release(IDS.sam, 'ops-release-wrong')).response.status,
          200,
        );
        const released = await release(IDS.ruth, 'ops-release-0001');
        assert.equal(
          released.response.status,
          200,
          JSON.stringify(released.error),
        );
        const releasePath = {
          params: {
            path: { releaseId: field(released.data ?? {}, 'releaseId') },
          },
        };
        const open = () =>
          client.POST('/api/v1/credential-releases/{releaseId}/access', {
            ...releasePath,
            body: {},
          });
        refused(await open());
        await guardian();
        const inbox = await client.GET('/api/v1/me/credential-releases');
        assert.equal(inbox.data?.items[0]?.canOpen, true);
        const opened = await open();
        assert.equal(opened.response.status, 200, JSON.stringify(opened.error));
        assert.equal(opened.data?.kind, 'transcript');
        assert.ok(opened.data?.snapshot['student_number']);
        await inFields('teacher-b');
        const revokedRelease = await client.POST(
          '/api/v1/credential-releases/{releaseId}/revocation',
          { ...releasePath, body: {} },
        );
        assert.equal(revokedRelease.response.status, 200);
        const access = await client.GET(
          '/api/v1/credential-releases/{releaseId}/access',
          releasePath,
        );
        assert.deepEqual(access.data?.items.map((item) => item.action).sort(), [
          'downloaded',
          'revoked',
        ]);
        await guardian();
        assert.notEqual((await open()).response.status, 200);

        // Health update: the guardian proposes, health staff see the detail and decide.
        const update = (summary: string, key: string) =>
          client.POST('/api/v1/guardian-health-updates', {
            body: {
              learnerId: IDS.milo,
              details: { summary },
              idempotencyKey: key,
            },
          });
        const health = await update('Peanut allergy', 'ops-health-0001');
        assert.equal(health.response.status, 200, JSON.stringify(health.error));
        assert.equal(
          (await update('Something else', 'ops-health-0001')).response.status,
          409,
        );
        const review = () =>
          client.POST('/api/v1/guardian-health-updates/{updateId}/decision', {
            params: {
              path: { updateId: field(health.data ?? {}, 'updateId') },
            },
            body: { decision: 'returned', note: 'Please add the care plan.' },
          });
        refused(await review());
        await inFields('teacher-b');
        const updates = await client.GET('/api/v1/guardian-health-updates', {
          params: operation,
        });
        assert.deepEqual(updates.data?.items[0]?.details, {
          summary: 'Peanut allergy',
        });
        assert.equal((await review()).response.status, 200);

        // Diploma: one per approved graduation decision until it is revoked.
        const graduates = await client.GET('/api/v1/diploma-candidates', {
          params: operation,
        });
        const graduate = graduates.data?.items[0];
        assert.ok(graduate);
        const issue = (key: string) =>
          client.POST('/api/v1/diplomas', {
            body: {
              studentRecordId: graduate.studentRecordId,
              decisionId: graduate.decisionId,
              idempotencyKey: key,
            },
          });
        const diploma = await issue('ops-diploma-0001');
        assert.equal(
          diploma.response.status,
          200,
          JSON.stringify(diploma.error),
        );
        assert.deepEqual((await issue('ops-diploma-0001')).data, diploma.data);
        assert.notEqual((await issue('ops-diploma-0002')).response.status, 200);
        const diplomas = await client.GET('/api/v1/diplomas', {
          params: operation,
        });
        assert.equal(diplomas.data?.items.length, 1);
        const revoke = await client.POST(
          '/api/v1/diplomas/{issuanceId}/revocation',
          {
            params: {
              path: { issuanceId: diplomas.data?.items[0]?.id ?? '' },
            },
            body: {
              reason: 'Issued in error.',
              idempotencyKey: 'ops-diploma-revoke',
            },
          },
        );
        assert.equal(revoke.response.status, 200, JSON.stringify(revoke.error));

        // Saved sites come from the family's own schools.
        await guardian();
        const related = await client.GET('/api/v1/me/related-sites');
        assert.equal(related.response.status, 200);
        assert.ok(
          related.data?.items.some((item) => item.siteId === IDS.fieldsSite),
        );

        // A guardian whose authority ended loses every one of these reads.
        psql(
          DATABASE,
          `UPDATE guardian_authorities SET revoked_at=now()
             WHERE id='f5000000-0000-4000-8000-000000000202'`,
        );
        refused(
          await client.GET('/api/v1/course-change-classes', {
            params: { query: { learnerId: IDS.milo } },
          }),
        );
        refused(await update('After revocation', 'ops-health-0002'));
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
               WHERE n.nspname='becomuna_auth'
                 AND has_function_privilege('public', p.oid, 'EXECUTE')`,
          ).trim(),
          '0',
        );
      });

      await test('SCHOOL-OPS-02 public inquiry and seasons need a published website', async () => {
        const hostname = 'fields-inquiry.example.test';
        const formId = 'f5000000-0000-4000-8000-000000000301';
        const versionId = 'f5000000-0000-4000-8000-000000000302';
        const websiteId = 'f5000000-0000-4000-8000-000000000303';
        psql(
          DATABASE,
          `INSERT INTO website_templates(id,code,name)
             VALUES ('f5000000-0000-4000-8000-000000000304','ops-inquiry','Inquiry');
           INSERT INTO website_template_versions(id,template_id,revision,contract,state)
             VALUES ('f5000000-0000-4000-8000-000000000305','f5000000-0000-4000-8000-000000000304',1,'{}','published');
           INSERT INTO brands(id,owner_id,name) VALUES ('f5000000-0000-4000-8000-000000000306','${IDS.fields}','Inquiry');
           INSERT INTO brand_versions(id,brand_id,revision,tokens,state)
             VALUES ('f5000000-0000-4000-8000-000000000307','f5000000-0000-4000-8000-000000000306',1,'{}','published');
           INSERT INTO websites(id,owner_id,name,status) VALUES ('${websiteId}','${IDS.fields}','Fields inquiry','active');
           INSERT INTO website_domains(id,website_id,hostname,state)
             VALUES ('f5000000-0000-4000-8000-000000000308','${websiteId}','${hostname}','active');
           INSERT INTO website_forms(id,website_id,kind,configuration,state)
             VALUES ('${formId}','${websiteId}','inquiry','{}','active');
           INSERT INTO website_form_versions(id,form_id,revision,configuration,state,consent_text)
             VALUES ('${versionId}','${formId}',1,'{}','published','We reply by email.');
           INSERT INTO website_revisions(id,website_id,revision,template_version_id,brand_version_id,content,state)
             VALUES ('f5000000-0000-4000-8000-000000000309','${websiteId}',1,
               'f5000000-0000-4000-8000-000000000305','f5000000-0000-4000-8000-000000000307','{}','published');`,
        );
        // No credential at all: this is what a website visitor sends.
        const visitor = createBecomunaClient({
          baseUrl: `http://127.0.0.1:${apiPort}`,
        });
        const site = { params: { path: { hostname } } };
        const forms = () =>
          visitor.GET('/api/v1/public/websites/{hostname}/inquiry-forms', site);
        const inquire = (message: string) =>
          visitor.POST('/api/v1/public/websites/{hostname}/inquiries', {
            ...site,
            body: {
              formId,
              versionId,
              name: 'Synthetic visitor',
              email: 'visitor@example.test',
              message,
              idempotencyKey: 'ops-inquiry-0001',
            },
          });
        const seasons = () =>
          visitor.GET(
            '/api/v1/public/websites/{hostname}/enrichment-seasons',
            site,
          );

        const unpublishedForms = await forms();
        assert.deepEqual(unpublishedForms.data?.items, []);
        const unpublishedInquiry = await inquire('When do classes start?');
        assert.equal(unpublishedInquiry.response.status, 422);
        const unpublishedSeasons = await seasons();
        assert.deepEqual(unpublishedSeasons.data?.items, []);

        psql(
          DATABASE,
          `INSERT INTO website_publications(id,website_id,website_revision_id,published_by,published_at)
             VALUES ('f5000000-0000-4000-8000-00000000030a','${websiteId}',
               'f5000000-0000-4000-8000-000000000309','${IDS.owen}',now());
           -- This site has no launch approval, so publishing closed its domain.
           UPDATE website_domains SET state='active' WHERE website_id='${websiteId}';`,
        );
        const publishedForms = await forms();
        assert.equal(publishedForms.data?.items[0]?.formId, formId);
        assert.equal(
          publishedForms.data?.items[0]?.consentText,
          'We reply by email.',
        );
        const sentInquiry = await inquire('When do classes start?');
        assert.equal(sentInquiry.response.status, 200);
        const repeatedInquiry = await inquire('When do classes start?');
        assert.deepEqual(repeatedInquiry.data, sentInquiry.data);
        const changedInquiry = await inquire('Something else');
        assert.equal(changedInquiry.response.status, 409);
        const publishedSeasons = await seasons();
        assert.equal(publishedSeasons.response.status, 200);

        await signIn('learner-b');
        const hidden = await client.GET('/api/v1/website-inquiries', {
          params: { query: { operationId: IDS.fieldsOperation } },
        });
        assert.equal(hidden.response.status, 404);
        await signIn('teacher-b');
        workspaceOrganization = IDS.fields;
        const received = await client.GET('/api/v1/website-inquiries', {
          params: { query: { operationId: IDS.fieldsOperation } },
        });
        assert.equal(
          received.data?.items[0]?.message,
          'When do classes start?',
        );
      });

      await test('SCHOOL-OPS-03 a school year needs terms and grading periods', async () => {
        await signIn('teacher-b');
        workspaceOrganization = IDS.fields;
        const year = await client.POST('/api/v1/academic-years', {
          body: {
            operationId: IDS.fieldsOperation,
            name: '2027-2028',
            startsOn: '2027-08-15',
            endsOn: '2028-06-15',
            idempotencyKey: 'ops-year-2027',
          },
        });
        const yearId = field(year.data ?? {}, 'academicYearId');
        const activate = () =>
          client.POST('/api/v1/academic-years/{yearId}/activation', {
            params: { path: { yearId } },
            body: {},
          });
        assert.equal((await activate()).response.status, 422);
        const term = await client.POST('/api/v1/academic-terms', {
          body: {
            academicYearId: yearId,
            name: 'Fall 2027',
            startsOn: '2027-08-15',
            endsOn: '2027-12-20',
            idempotencyKey: 'ops-term-2027',
          },
        });
        assert.equal((await activate()).response.status, 422);
        const period = await client.POST('/api/v1/school-grading-periods', {
          body: {
            operationId: IDS.fieldsOperation,
            termId: field(term.data ?? {}, 'academicTermId'),
            code: 'Q1',
            title: 'Quarter 1',
            startsOn: '2027-08-15',
            endsOn: '2027-10-15',
            idempotencyKey: 'ops-period-2027',
          },
        });
        assert.equal(period.response.status, 200, JSON.stringify(period.error));
        assert.equal((await activate()).response.status, 200);
        const studio = await client.GET('/api/v1/academic-year-studio', {
          params: { query: { operationId: IDS.fieldsOperation } },
        });
        assert.equal(
          studio.data?.items.find((item) => item.id === yearId)?.state,
          'active',
        );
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
        workspaceOrganization = IDS.harbor;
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
      await test('REF-07 resource recognition, meeting association, and scope', async () => {
        const path = { organizationId: IDS.harbor };
        const body = {
          url: 'https://zoom.us/j/12345678901?pwd=synthetic-secret',
          idempotencyKey: 'resource-reference-01',
        };
        await signIn('staff-a');
        workspaceOrganization = IDS.harbor;
        const registered = await client.POST(
          '/api/v1/organizations/{organizationId}/external-resources',
          { params: { path }, body },
        );
        assert.equal(registered.response.status, 200);
        const resourceId = registered.data?.resourceId;
        const versionId = registered.data?.versionId;
        assert.ok(resourceId && versionId);
        const replay = await client.POST(
          '/api/v1/organizations/{organizationId}/external-resources',
          { params: { path }, body },
        );
        assert.deepEqual(replay.data, registered.data);
        const conflict = await client.POST(
          '/api/v1/organizations/{organizationId}/external-resources',
          {
            params: { path },
            body: { ...body, url: body.url + '-changed' },
          },
        );
        assert.equal(conflict.response.status, 409);
        const resourcePath = { ...path, resourceId };
        const detail = await client.GET(
          '/api/v1/organizations/{organizationId}/external-resources/{resourceId}',
          { params: { path: resourcePath } },
        );
        assert.equal(detail.response.status, 200);
        assert.equal(detail.data?.versionId, versionId);
        assert.equal(detail.data?.provider, 'zoom');
        assert.equal(detail.data?.access, 'unknown');
        assert.equal(
          detail.data?.canonicalUrl,
          'https://zoom.us/j/12345678901',
        );
        assert.equal(
          JSON.stringify(detail.data).includes('synthetic-secret'),
          false,
        );
        assert.equal(Object.hasOwn(detail.data ?? {}, 'accessEnvelope'), false);
        const meeting = await client.POST(
          '/api/v1/organizations/{organizationId}/external-resources/{resourceId}/virtual-meetings',
          {
            params: { path: resourcePath },
            body: { idempotencyKey: 'meeting-reference-01' },
          },
        );
        assert.equal(meeting.response.status, 200);
        const meetingId = meeting.data?.meetingId;
        assert.ok(meetingId);
        const eventId = 'f1000000-0000-4000-8000-000000000042';
        const attachPath = { ...path, eventId };
        const attachBody = {
          meetingId,
          versionId,
          grantId: null,
          idempotencyKey: 'association-reference-01',
        };
        const narrowed = await client.POST(
          '/api/v1/organizations/{organizationId}/calendar-events/{eventId}/virtual-meetings',
          {
            params: { path: attachPath },
            headers: { 'x-becomuna-operation': IDS.harborOperation },
            body: attachBody,
          },
        );
        assert.equal(narrowed.response.status, 403);
        const attached = await client.POST(
          '/api/v1/organizations/{organizationId}/calendar-events/{eventId}/virtual-meetings',
          { params: { path: attachPath }, body: attachBody },
        );
        assert.equal(attached.response.status, 200);
        assert.ok(attached.data?.associationId);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM event_virtual_meetings
              WHERE event_id='${eventId}' AND meeting_id='${meetingId}'
                AND resource_version_id='${versionId}'`,
          ).trim(),
          '1',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM external_resource_versions
              WHERE resource_id='${resourceId}' AND access_envelope LIKE 'v1.%'
                AND access_fingerprint IS NOT NULL
                AND access_envelope NOT LIKE '%synthetic-secret%'`,
          ).trim(),
          '1',
        );
        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        const foreign = await client.GET(
          '/api/v1/organizations/{organizationId}/external-resources/{resourceId}',
          { params: { path: resourcePath } },
        );
        assert.equal(foreign.response.status, 404);
        await signIn('learner-a');
        const learner = await client.GET(
          '/api/v1/organizations/{organizationId}/external-resources/{resourceId}',
          { params: { path: resourcePath } },
        );
        assert.equal(learner.response.status, 404);

        // Shared SDK uses the same commands and verifies the persisted
        // resource, meeting, association and idempotent replay.
        await signIn('staff-a');
        workspaceOrganization = IDS.harbor;
        const managedEventId = 'f3200000-0000-4000-8000-000000000315';
        psql(
          DATABASE,
          `INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
             VALUES ('${managedEventId}','${IDS.harborCalendar}',
               'Managed external meeting','meeting',now()+interval '20 minutes',
               now()+interval '80 minutes','scheduled');`,
        );
        const managedInput = {
          organizationId: IDS.harbor,
          eventId: managedEventId,
          url: 'https://zoom.us/j/22345678901?pwd=other-synthetic-secret',
          idempotencyKey: 'managed-meeting-integration-01',
        };
        const managedReceipt = await attachExternalMeetingToEvent(
          client,
          managedInput,
        );
        assert.equal(managedReceipt.eventId, managedEventId);
        assert.deepEqual(
          await attachExternalMeetingToEvent(client, managedInput),
          managedReceipt,
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM event_virtual_meetings
             WHERE id='${managedReceipt.associationId}'
               AND event_id='${managedEventId}'
               AND meeting_id='${managedReceipt.meetingId}'
               AND resource_version_id='${managedReceipt.versionId}'`,
          ).trim(),
          '1',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM external_resource_versions
             WHERE id='${managedReceipt.versionId}'
               AND access_envelope IS NOT NULL
               AND access_fingerprint IS NOT NULL
               AND access_envelope NOT LIKE '%other-synthetic-secret%'`,
          ).trim(),
          '1',
        );

        // National owner distributes one meeting to another operation.
        await signIn('staff-a');
        workspaceOrganization = IDS.harbor;
        const grantBody = {
          granteeId: IDS.fields,
          purpose: 'meeting' as const,
          validFrom: new Date(Date.now() - 60_000).toISOString(),
          validTo: null,
          idempotencyKey: 'resource-grant-reference-01',
        };
        const grantParams = {
          path: { organizationId: IDS.harbor, resourceId },
        };
        const issued = await client.POST(
          '/api/v1/organizations/{organizationId}/external-resources/{resourceId}/grants',
          { params: grantParams, body: grantBody },
        );
        assert.equal(issued.response.status, 200);
        const grant = issued.data;
        assert.ok(grant?.grantId);
        const issuedAgain = await client.POST(
          '/api/v1/organizations/{organizationId}/external-resources/{resourceId}/grants',
          { params: grantParams, body: grantBody },
        );
        assert.equal(issuedAgain.response.status, 200);
        assert.deepEqual(issuedAgain.data, grant);
        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        const discoveryParams = {
          path: { organizationId: IDS.fields },
          query: { direction: 'received' as const },
        };
        const received = await client.GET(
          '/api/v1/organizations/{organizationId}/external-resource-grants',
          { params: discoveryParams },
        );
        assert.equal(received.response.status, 200);
        const discovery = received.data;
        assert.equal(discovery?.items.length, 1);
        assert.equal(discovery?.items[0]?.grantId, grant.grantId);
        assert.equal(discovery?.items[0]?.meetingId, meetingId);
        assert.equal(discovery?.items[0]?.versionId, versionId);
        assert.equal(
          JSON.stringify(discovery).includes('synthetic-secret'),
          false,
        );

        // Arrange a live local occurrence using existing Class enrollment.
        const localEvent = 'f3200000-0000-4000-8000-000000000101';
        const occurrenceId = 'f3200000-0000-4000-8000-000000000102';
        psql(
          DATABASE,
          `INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
             VALUES ('${localEvent}','f1000000-0000-4000-8000-000000000041',
               'Shared meeting','instruction',now()-interval '1 minute',
               now()+interval '1 hour','scheduled');
           INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state)
             VALUES ('${occurrenceId}','${IDS.fieldsClass}','online_live',
               '${localEvent}','scheduled');`,
        );
        const localAssociation = await client.POST(
          '/api/v1/organizations/{organizationId}/calendar-events/{eventId}/virtual-meetings',
          {
            params: {
              path: { organizationId: IDS.fields, eventId: localEvent },
            },
            body: {
              meetingId,
              versionId,
              grantId: grant.grantId,
              idempotencyKey: 'resource-association-local-01',
            },
          },
        );
        assert.equal(localAssociation.response.status, 200);
        const launchPath =
          '/api/v1/class-sessions/{occurrenceId}/meeting-launch';
        const launchParams = { path: { occurrenceId } };
        const unauthorized = await client.POST(launchPath, {
          params: launchParams,
        });
        assert.equal(unauthorized.response.status, 404);
        const learnerB = await signIn('learner-b');
        assert.equal(learnerB?.workspace.state, 'none');
        const launched = await client.POST(launchPath, {
          params: launchParams,
        });
        assert.equal(launched.response.status, 200);
        assert.equal(
          launched.response.headers.get('cache-control'),
          'private, no-store',
        );
        assert.equal(
          launched.response.headers.get('referrer-policy'),
          'no-referrer',
        );
        assert.deepEqual(launched.data, {
          occurrenceId,
          meetingId,
          provider: 'zoom',
          url: body.url,
        });

        await signIn('staff-a');
        workspaceOrganization = IDS.harbor;
        const revoked = await client.POST(
          '/api/v1/organizations/{organizationId}/external-resources/{resourceId}/grants/{grantId}/revoke',
          {
            params: {
              path: { ...grantParams.path, grantId: grant.grantId },
            },
          },
        );
        assert.equal(revoked.response.status, 200);
        await signIn('learner-b');
        const denied = await client.POST(launchPath, {
          params: launchParams,
        });
        assert.equal(denied.response.status, 404);
        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        const hidden = await client.GET(
          '/api/v1/organizations/{organizationId}/external-resource-grants',
          { params: discoveryParams },
        );
        assert.equal(hidden.response.status, 200);
        assert.deepEqual(hidden.data, { items: [], nextCursor: null });
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM audit_events
               WHERE action='meeting.launch.authorized'
                 AND object_id='${occurrenceId}' AND actor_id='${IDS.milo}'`,
          ).trim(),
          '1',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM external_resource_grants
               WHERE id='${grant.grantId}' AND revoked_at IS NOT NULL`,
          ).trim(),
          '1',
        );
      });
      await test('REF-07N native online video through the generated SDK', async () => {
        const nativeEvent = 'f3200000-0000-4000-8000-000000000201';
        const nativeOccurrence = 'f3200000-0000-4000-8000-000000000202';
        psql(
          DATABASE,
          `INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
             VALUES ('${nativeEvent}','f1000000-0000-4000-8000-000000000041',
               'Native video','instruction',now()-interval '1 minute',
               now()+interval '1 hour','scheduled');
           INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state)
             VALUES ('${nativeOccurrence}','${IDS.fieldsClass}','online_live',
               '${nativeEvent}','scheduled');`,
        );
        const session = {
          params: { path: { occurrenceId: nativeOccurrence } },
        };
        const account = {
          params: { path: { organizationId: IDS.fields } },
        };
        const accountPath =
          '/api/v1/organizations/{organizationId}/native-media';

        // Before activation: the learner sees no meeting and cannot join.
        await signIn('learner-b');
        const learnerBefore = await client.GET(
          '/api/v1/class-sessions/{occurrenceId}/meeting',
          session,
        );
        assert.equal(learnerBefore.response.status, 200);
        assert.equal(learnerBefore.data?.meetingKind, 'none');
        assert.equal(learnerBefore.data?.canManage, false);
        assert.equal(
          (await client.GET(accountPath, account)).response.status,
          404,
        );

        // The teacher cannot provision until the organization activates.
        await signIn('teacher-b');
        workspaceOrganization = IDS.fields;
        const teacherBefore = await client.GET(
          '/api/v1/class-sessions/{occurrenceId}/meeting',
          session,
        );
        assert.equal(teacherBefore.response.status, 200);
        assert.equal(teacherBefore.data?.canManage, true);
        assert.equal(teacherBefore.data?.nativeAvailable, false);
        assert.equal(
          (
            await client.POST(
              '/api/v1/class-sessions/{occurrenceId}/native-media',
              session,
            )
          ).response.status,
          422,
        );

        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        const inactive = await client.GET(accountPath, account);
        assert.equal(inactive.response.status, 200);
        assert.equal(inactive.data?.configured, true);
        assert.equal(inactive.data?.state, 'inactive');
        const activated = await client.PUT(accountPath, account);
        assert.equal(activated.response.status, 200);
        assert.equal(activated.data?.state, 'active');
        assert.equal(
          (await client.PUT(accountPath, account)).data?.state,
          'active',
        );

        await signIn('teacher-b');
        workspaceOrganization = IDS.fields;
        const provisioned = await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/native-media',
          session,
        );
        assert.equal(provisioned.response.status, 200);
        const replay = await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/native-media',
          session,
        );
        assert.equal(
          replay.data?.associationId,
          provisioned.data?.associationId,
        );
        const teacherStatus = await client.GET(
          '/api/v1/class-sessions/{occurrenceId}/meeting',
          session,
        );
        assert.equal(teacherStatus.data?.meetingKind, 'native');
        assert.equal(teacherStatus.data?.canManage, true);
        assert.equal(
          teacherStatus.response.headers.get('cache-control'),
          'private, no-store',
        );

        // The enrolled learner joins with a short-lived server credential.
        await signIn('learner-b');
        const learnerStatus = await client.GET(
          '/api/v1/class-sessions/{occurrenceId}/meeting',
          session,
        );
        assert.equal(learnerStatus.data?.meetingKind, 'native');
        assert.equal(learnerStatus.data?.canJoin, true);
        assert.equal(learnerStatus.data?.canManage, false);
        const joined = await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/native-media-join',
          { ...session, body: { idempotencyKey: 'native-join-learner-b-01' } },
        );
        assert.equal(joined.response.status, 200);
        assert.equal(joined.data?.participation, 'participant');
        assert.equal(joined.data?.serverUrl, 'wss://media.test.invalid/');
        assert.equal(typeof joined.data?.participantToken, 'string');
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM native_meeting_connections
               WHERE revoked_at IS NULL AND participation='participant'`,
          ).trim() !== '0',
          true,
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM audit_events a
               WHERE a::text LIKE '%${joined.data?.participantToken ?? 'none'}%'`,
          ).trim(),
          '0',
        );
        // The signed LiveKit callback records a provider observation through
        // the restricted worker; a tampered body is refused.
        const [identity, roomName] = psql(
          DATABASE,
          `SELECT mc.provider_identity,
                  becomuna_auth.native_media_room_name('${IDS.fields}', mc.room_instance_id)
             FROM native_meeting_connections mc
            WHERE mc.revoked_at IS NULL
            ORDER BY mc.authorized_at DESC LIMIT 1`,
        )
          .trim()
          .split('|');
        const receiptBody = Buffer.from(
          JSON.stringify({
            id: 'EV_ref_participant_joined',
            event: 'participant_joined',
            createdAt: String(Math.floor(Date.now() / 1000)),
            room: { name: roomName, sid: 'RM_reference' },
            participant: { identity, sid: 'PA_reference' },
          }),
        );
        const receiptToken = await new SignJWT({
          sha256: createHash('sha256').update(receiptBody).digest('base64'),
        })
          .setProtectedHeader({ alg: 'HS256' })
          .setIssuer('synthetic-livekit-key')
          .setIssuedAt()
          .setExpirationTime('1m')
          .sign(Buffer.from(LIVEKIT_SECRET));
        const callback = (body: Buffer) =>
          globalThis.fetch(
            `${sdkOptions.baseUrl}/api/v1/provider-callbacks/livekit`,
            {
              method: 'POST',
              headers: {
                'content-type': 'application/webhook+json',
                authorization: receiptToken,
              },
              body,
            },
          );
        const tamperedReceipt = await callback(
          Buffer.from(
            receiptBody.toString().replace('PA_reference', 'PA_other'),
          ),
        );
        assert.equal(tamperedReceipt.status, 401);
        const receipt = await callback(receiptBody);
        assert.equal(receipt.status, 204);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM native_media_observations
               WHERE provider_event_id='EV_ref_participant_joined'`,
          ).trim(),
          '1',
        );
        assert.equal(
          (
            await client.POST(
              '/api/v1/class-sessions/{occurrenceId}/native-media/detach',
              session,
            )
          ).response.status,
          404,
        );

        // Detach closes the room; the learner can no longer join.
        await signIn('teacher-b');
        workspaceOrganization = IDS.fields;
        const detached = await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/native-media/detach',
          session,
        );
        assert.equal(detached.response.status, 200);
        await signIn('learner-b');
        assert.equal(
          (
            await client.GET(
              '/api/v1/class-sessions/{occurrenceId}/meeting',
              session,
            )
          ).data?.meetingKind,
          'none',
        );

        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        const revoked = await client.POST(
          '/api/v1/organizations/{organizationId}/native-media/revoke',
          account,
        );
        assert.equal(revoked.response.status, 200);
        assert.equal(revoked.data?.state, 'revoked');
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM native_meeting_connections
               WHERE revoked_at IS NULL`,
          ).trim(),
          '0',
        );
      });
      await test('REF-07E organization event video through the generated SDK', async () => {
        const videoEvent = 'f3200000-0000-4000-8000-000000000211';
        psql(
          DATABASE,
          `INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
             VALUES ('${videoEvent}','f1000000-0000-4000-8000-000000000041',
               'Fields town hall','community_event',now()-interval '1 minute',
               now()+interval '1 hour','scheduled');
           INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state,revision)
             VALUES ('${videoEvent}','${videoEvent}','Fields town hall',
               'community','invited','published',1);
           INSERT INTO calendar_participants(id,event_id,person_id,role,response_state)
             VALUES ('f3200000-0000-4000-8000-000000000212','${videoEvent}',
               '${IDS.milo}','invitee','invited');`,
        );
        const event = { params: { path: { eventId: videoEvent } } };
        const videoPath = '/api/v1/me/calendar/events/{eventId}/video';
        const account = {
          params: { path: { organizationId: IDS.fields } },
        };

        // Someone who is not invited cannot see the event's video at all.
        await signIn('learner-a');
        assert.equal((await client.GET(videoPath, event)).response.status, 404);

        // The organization reactivates its account; an organizer adds video.
        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        assert.equal(
          (
            await client.PUT(
              '/api/v1/organizations/{organizationId}/native-media',
              account,
            )
          ).data?.state,
          'active',
        );
        const before = await client.GET(videoPath, event);
        assert.equal(before.response.status, 200);
        assert.equal(before.data?.meetingKind, 'none');
        assert.equal(before.data?.canManage, true);
        assert.equal(before.data?.nativeAvailable, true);
        const added = await client.POST(videoPath, event);
        assert.equal(added.response.status, 200);
        assert.equal(
          (await client.POST(videoPath, event)).data?.associationId,
          added.data?.associationId,
        );

        // The invitee joins from their own calendar, without a workspace,
        // as a participant; they cannot change the video.
        await signIn('learner-b');
        const invitee = await client.GET(videoPath, event);
        assert.equal(invitee.data?.meetingKind, 'native');
        assert.equal(invitee.data?.canJoin, true);
        assert.equal(invitee.data?.canManage, false);
        assert.equal(
          invitee.response.headers.get('cache-control'),
          'private, no-store',
        );
        const joined = await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/join',
          { ...event, body: { idempotencyKey: 'event-video-learner-b-01' } },
        );
        assert.equal(joined.response.status, 200);
        assert.equal(joined.data?.participation, 'participant');
        assert.equal(joined.data?.serverUrl, 'wss://media.test.invalid/');
        assert.equal(typeof joined.data?.participantToken, 'string');
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM audit_events a
               WHERE a::text LIKE '%${joined.data?.participantToken ?? 'none'}%'`,
          ).trim(),
          '0',
        );
        assert.equal(
          (
            await client.POST(
              '/api/v1/me/calendar/events/{eventId}/video/removal',
              event,
            )
          ).response.status,
          404,
        );

        // The organizer presents, then removes the video, which ends every
        // connection; the invitee can no longer join.
        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        const presenter = await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/join',
          { ...event, body: { idempotencyKey: 'event-video-organizer-01' } },
        );
        assert.equal(presenter.data?.participation, 'presenter');
        assert.equal(
          (
            await client.POST(
              '/api/v1/me/calendar/events/{eventId}/video/removal',
              event,
            )
          ).response.status,
          200,
        );
        await signIn('learner-b');
        assert.equal(
          (await client.GET(videoPath, event)).data?.meetingKind,
          'none',
        );
        assert.equal(
          (
            await client.POST(
              '/api/v1/me/calendar/events/{eventId}/video/join',
              {
                ...event,
                body: { idempotencyKey: 'event-video-learner-b-02' },
              },
            )
          ).response.status,
          404,
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM native_meeting_connections
               WHERE revoked_at IS NULL`,
          ).trim(),
          '0',
        );

        // The restricted media worker ends the removed room at LiveKit (0168).
        const providerCalls: string[] = [];
        const enforcement = await runNativeMediaEnforcementPass(
          createNativeMediaEnforcementRepository(
            mediaWorker,
            LIVEKIT_CONNECTION,
          ),
          {
            deleteRoom: (room) => {
              providerCalls.push(`delete ${room}`);
              return Promise.resolve();
            },
            removeParticipant: (room, identity) => {
              providerCalls.push(`remove ${room} ${identity}`);
              return Promise.resolve();
            },
          },
          100,
        );
        const eventRoom = psql(
          DATABASE,
          `SELECT mr.provider_room_name FROM native_meeting_room_instances mr
             JOIN event_virtual_meetings evm ON evm.id=mr.association_id
            WHERE evm.event_id='${videoEvent}'`,
        ).trim();
        assert.match(eventRoom, /^bc-room-[a-f0-9]{64}$/);
        assert.ok(providerCalls.includes(`delete ${eventRoom}`));
        assert.equal(enforcement.failed, 0);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM native_media_enforcements e
               JOIN native_meeting_room_instances mr ON mr.id=e.room_instance_id
              WHERE mr.provider_room_name='${eventRoom}'
                AND e.action='close_room' AND e.completed_at IS NOT NULL`,
          ).trim(),
          '1',
        );

        // Organizer controls (0169): a waiting room, a speaker, removal,
        // muting, who joined and attendance, on a second event.
        const panel = 'f3200000-0000-4000-8000-000000000213';
        psql(
          DATABASE,
          `INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
             VALUES ('${panel}','f1000000-0000-4000-8000-000000000041',
               'Fields panel','community_event',now()-interval '1 minute',
               now()+interval '1 hour','scheduled');
           INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state,revision)
             VALUES ('${panel}','${panel}','Fields panel','community','invited','published',1);
           INSERT INTO calendar_participants(id,event_id,person_id,role,response_state,responded_at)
             VALUES ('f3200000-0000-4000-8000-000000000214','${panel}','${IDS.milo}','invitee','accepted',now());
           INSERT INTO prospects(id,owner_id,person_id,status)
             VALUES ('f3200000-0000-4000-8000-000000000215','${IDS.fields}','${IDS.milo}','new');
           INSERT INTO interest_event_registrations(id,event_id,prospect_id,state)
             VALUES ('f3200000-0000-4000-8000-000000000216','${panel}',
               'f3200000-0000-4000-8000-000000000215','registered');`,
        );
        const panelEvent = { params: { path: { eventId: panel } } };
        const panelPerson = {
          params: { path: { eventId: panel, personId: IDS.milo } },
        };
        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        assert.equal(
          (await client.POST(videoPath, panelEvent)).response.status,
          200,
        );
        const settings = await client.PUT(
          '/api/v1/me/calendar/events/{eventId}/video/settings',
          { ...panelEvent, body: { admissionRequired: true } },
        );
        assert.equal(settings.data?.admissionRequired, true);

        await signIn('learner-b');
        const panelJoin = (key: string) =>
          client.POST('/api/v1/me/calendar/events/{eventId}/video/join', {
            ...panelEvent,
            body: { idempotencyKey: key },
          });
        assert.equal(
          (await panelJoin('panel-learner-b-01')).response.status,
          404,
        );
        const asked = await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/admission',
          panelEvent,
        );
        assert.equal(asked.data?.admission, 'waiting');
        const waiting = await client.GET(videoPath, panelEvent);
        assert.equal(waiting.data?.admissionRequired, true);
        assert.equal(waiting.data?.admission, 'waiting');
        assert.equal(waiting.data?.canJoin, false);
        assert.equal(
          (
            await client.GET(
              '/api/v1/me/calendar/events/{eventId}/video/participants',
              panelEvent,
            )
          ).response.status,
          404,
        );

        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        const listed = await client.GET(
          '/api/v1/me/calendar/events/{eventId}/video/participants',
          panelEvent,
        );
        const row = listed.data?.items.find((i) => i.personId === IDS.milo);
        assert.equal(row?.admission, 'waiting');
        assert.equal(row?.invited, true);
        assert.equal(row?.registrationState, 'registered');
        const speaker = await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/participants/{personId}/decision',
          { ...panelPerson, body: { state: 'admitted', presenter: true } },
        );
        assert.equal(speaker.data?.state, 'admitted');
        assert.equal(speaker.data?.presenter, true);

        await signIn('learner-b');
        const spoke = await panelJoin('panel-learner-b-02');
        assert.equal(spoke.data?.participation, 'presenter');

        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        const removed = await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/participants/{personId}/decision',
          { ...panelPerson, body: { state: 'removed', presenter: false } },
        );
        assert.equal(removed.data?.revokedConnections, 1);
        // A removed person has no live connection, so there is nothing to
        // mute and the provider is not called.
        assert.equal(
          (
            await client.POST(
              '/api/v1/me/calendar/events/{eventId}/video/participants/{personId}/mute',
              panelPerson,
            )
          ).data?.mutedTracks,
          0,
        );
        const attended = await client.POST(
          '/api/v1/me/calendar/events/{eventId}/video/attendance',
          {
            ...panelEvent,
            body: {
              registrationId: 'f3200000-0000-4000-8000-000000000216',
              state: 'attended',
            },
          },
        );
        assert.equal(attended.data?.state, 'attended');

        await signIn('learner-b');
        assert.equal(
          (await panelJoin('panel-learner-b-03')).response.status,
          404,
        );
        assert.equal(
          (await client.GET(videoPath, panelEvent)).data?.admission,
          'removed',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT state FROM interest_event_registrations
               WHERE id='f3200000-0000-4000-8000-000000000216'`,
          ).trim(),
          'attended',
        );

        // REF-08 lists this person's own event registrations.
        psql(
          DATABASE,
          `DELETE FROM interest_event_registrations
             WHERE id='f3200000-0000-4000-8000-000000000216';
           DELETE FROM prospects WHERE id='f3200000-0000-4000-8000-000000000215';`,
        );

        // Usage (0170): five minutes of provider-observed time, then a cap
        // the organization has reached refuses a new join; clearing it lets
        // the organizer in again.
        psql(
          DATABASE,
          `INSERT INTO native_media_observations(id,room_instance_id,provider_connection_id,
             connection_id,provider_event_id,event_kind,provider_room_sid,
             provider_participant_sid,occurred_at,payload_digest,signal_hash)
           SELECT gen_random_uuid(),mc.room_instance_id,mr.provider_connection_id,mc.id,
             'ref-usage-1','participant_joined','RM_ref_usage','PA_ref_usage',
             clock_timestamp()-interval '5 minutes',repeat('a',64),repeat('b',64)
             FROM native_meeting_connections mc
             JOIN native_meeting_room_instances mr ON mr.id=mc.room_instance_id
            WHERE mr.owner_id='${IDS.fields}'
            ORDER BY mc.authorized_at LIMIT 1;`,
        );
        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        const usagePath =
          '/api/v1/organizations/{organizationId}/native-media/usage';
        const usage = await client.GET(usagePath, account);
        assert.equal(usage.data?.state, 'none');
        assert.equal(usage.data?.monthlyParticipantMinutes, null);
        assert.ok((usage.data?.usedMinutes ?? 0) >= 4);
        const capped = await client.PUT(usagePath, {
          ...account,
          body: { monthlyParticipantMinutes: 1, revision: 0 },
        });
        assert.equal(capped.data?.state, 'reached');
        assert.equal(
          (
            await client.PUT(usagePath, {
              ...account,
              body: { monthlyParticipantMinutes: 2, revision: 0 },
            })
          ).response.status,
          409,
        );
        const refused = await panelJoin('panel-organizer-usage-01');
        assert.equal(refused.response.status, 409);
        assert.equal(refused.error?.code, 'usage_limit_reached');
        const cleared = await client.PUT(usagePath, {
          ...account,
          body: { monthlyParticipantMinutes: null, revision: 1 },
        });
        assert.equal(cleared.data?.state, 'none');
        assert.equal(
          (await panelJoin('panel-organizer-usage-02')).data?.participation,
          'presenter',
        );
        await signIn('learner-b');
        // Only the organization's managers see its usage.
        assert.ok(
          [403, 404].includes(
            (await client.GET(usagePath, account)).response.status,
          ),
        );

        // Appointment video (0171): the owner of an appointment on their own
        // calendar adds video, sees it marked in their calendar list and
        // presents; someone it does not involve cannot see it.
        const appointmentId = 'f3200000-0000-4000-8000-000000000221';
        psql(
          DATABASE,
          `INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id)
             VALUES ('f3200000-0000-4000-8000-000000000220','${IDS.fieldsOperation}',
               'Milo','UTC','${IDS.milo}')
             ON CONFLICT DO NOTHING;
           INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
             SELECT '${appointmentId}',c.id,'Advising','meeting',
               now()-interval '1 minute',now()+interval '1 hour','scheduled'
               FROM calendars c
              WHERE c.operation_id='${IDS.fieldsOperation}' AND c.owner_person_id='${IDS.milo}';
           INSERT INTO calendar_participants(id,event_id,person_id,role,response_state,responded_at)
             VALUES ('f3200000-0000-4000-8000-000000000222','${appointmentId}',
               '${IDS.milo}','organizer','accepted',now());`,
        );
        const appointment = { params: { path: { eventId: appointmentId } } };
        const appointmentPath =
          '/api/v1/me/calendar/appointments/{eventId}/video';
        await signIn('learner-a');
        assert.equal(
          (await client.GET(appointmentPath, appointment)).response.status,
          404,
        );
        await signIn('learner-b');
        const appointmentBefore = await client.GET(
          appointmentPath,
          appointment,
        );
        assert.equal(appointmentBefore.data?.meetingKind, 'none');
        assert.equal(appointmentBefore.data?.canManage, true);
        assert.equal(appointmentBefore.data?.nativeAvailable, true);
        assert.equal(
          (await client.POST(appointmentPath, appointment)).response.status,
          200,
        );
        const calendarList = await client.GET('/api/v1/me/calendar', {
          params: {
            query: {
              startsAt: new Date(Date.now() - 3_600_000).toISOString(),
              endsAt: new Date(Date.now() + 3_600_000).toISOString(),
            },
          },
        });
        assert.equal(
          calendarList.data?.items.find((item) => item.id === appointmentId)
            ?.onlineMeeting,
          'appointment',
        );
        const owned = await client.POST(
          '/api/v1/me/calendar/appointments/{eventId}/video/join',
          { ...appointment, body: { idempotencyKey: 'appointment-milo-01' } },
        );
        assert.equal(owned.data?.participation, 'presenter');
        // Recording (0174): the owner reads the recording state and lists
        // recordings; without recording storage nobody can record, and the
        // provider is never called.
        const recordingPath =
          '/api/v1/me/calendar/appointments/{eventId}/video/recording';
        const recordingState = await client.GET(recordingPath, appointment);
        assert.equal(recordingState.data?.recording, false);
        assert.equal(recordingState.data?.canRecord, false);
        assert.equal(recordingState.data?.mode, null);
        assert.equal(
          (
            await client.POST(recordingPath, {
              ...appointment,
              body: {
                idempotencyKey: 'appointment-recording-01',
                mode: 'room',
              },
            })
          ).response.status,
          503,
        );
        assert.deepEqual(
          (
            await client.GET(
              '/api/v1/me/calendar/appointments/{eventId}/video/recordings',
              appointment,
            )
          ).data?.items,
          [],
        );
        assert.equal(
          (
            await client.POST(
              '/api/v1/me/calendar/appointments/{eventId}/video/recording/stop',
              appointment,
            )
          ).data?.stopped,
          false,
        );
        await signIn('learner-a');
        assert.equal(
          (await client.GET(recordingPath, appointment)).response.status,
          404,
        );
        await signIn('learner-b');
        assert.equal(
          (
            await client.POST(
              '/api/v1/me/calendar/appointments/{eventId}/video/removal',
              appointment,
            )
          ).response.status,
          200,
        );
        assert.equal(
          (await client.GET(appointmentPath, appointment)).data?.meetingKind,
          'none',
        );

        // Leave the account revoked, as REF-07N does.
        await signIn('outsider');
        workspaceOrganization = IDS.fields;
        assert.equal(
          (
            await client.POST(
              '/api/v1/organizations/{organizationId}/native-media/revoke',
              account,
            )
          ).data?.state,
          'revoked',
        );
      });
      await test('REF-08 personal event history crosses organizers but not people', async () => {
        const prefix = 'f8100000-0000-4000-8000-';
        const id = (n: number) => prefix + String(n).padStart(12, '0');
        psql(
          DATABASE,
          `INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
             ('${id(1)}','${IDS.harborCalendar}','Harbor seminar','community_event',now()-interval '2 days',now()-interval '2 days'+interval '1 hour','completed'),
             ('${id(2)}','f1000000-0000-4000-8000-000000000041','Fields webinar','community_event',now()+interval '2 days',now()+interval '2 days 1 hour','scheduled');
           INSERT INTO interest_events(id,event_id,title) VALUES
             ('${id(3)}','${id(1)}','Harbor seminar'),
             ('${id(4)}','${id(2)}','Fields webinar');
           INSERT INTO prospects(id,owner_id,person_id,status) VALUES
             ('${id(5)}','${IDS.harbor}','${IDS.ada}','converted'),
             ('${id(6)}','${IDS.fields}','${IDS.ada}','converted'),
             ('${id(7)}','${IDS.fields}','${IDS.milo}','converted');
           INSERT INTO interest_event_registrations(id,event_id,prospect_id,state) VALUES
             ('${id(8)}','${id(3)}','${id(5)}','attended'),
             ('${id(9)}','${id(4)}','${id(6)}','registered'),
             ('${id(10)}','${id(4)}','${id(7)}','no_show');`,
        );
        await signIn('learner-a');
        const first = await client.GET('/api/v1/me/events', {
          params: { query: { limit: 1 } },
        });
        assert.equal(first.response.status, 200);
        assert.equal(first.data?.items[0]?.id, id(8));
        assert.equal(first.data?.items[0]?.organizationId, IDS.harbor);
        assert.equal(first.data?.items[0]?.registrationState, 'attended');
        assert.equal(first.data?.items[0]?.eventState, 'completed');
        assert.equal(
          first.response.headers.get('cache-control'),
          'private, no-store',
        );
        const cursor = first.data?.nextCursor;
        assert.ok(cursor);
        const second = await client.GET('/api/v1/me/events', {
          params: { query: { limit: 1, cursor } },
        });
        assert.equal(second.response.status, 200);
        assert.equal(second.data?.items[0]?.id, id(9));
        assert.equal(second.data?.items[0]?.organizationId, IDS.fields);
        assert.equal(second.data?.items[0]?.registrationState, 'registered');
        assert.equal(second.data?.nextCursor, null);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM interest_event_registrations r
               JOIN prospects p ON p.id=r.prospect_id
               WHERE p.person_id='${IDS.ada}'
                 AND r.id IN ('${id(8)}','${id(9)}')`,
          ).trim(),
          '2',
        );
        const range = {
          startsAt: new Date(Date.now() - 3 * 86400000).toISOString(),
          endsAt: new Date(Date.now() + 3 * 86400000).toISOString(),
        };
        const calendar = await client.GET('/api/v1/me/calendar', {
          params: { query: range },
        });
        assert.equal(calendar.response.status, 200);
        const calendarItems = calendar.data?.items ?? [];
        assert.ok(
          calendarItems.some(
            (item) => item.id === id(1) && item.organizationId === IDS.harbor,
          ),
        );
        assert.ok(
          calendarItems.some(
            (item) => item.id === id(2) && item.organizationId === IDS.fields,
          ),
        );
        assert.ok(calendarItems.some((item) => item.source === 'learning'));
        assert.equal(
          new Set(calendarItems.map((item) => item.id)).size,
          calendarItems.length,
        );
        const invalidRange = await client.GET('/api/v1/me/calendar', {
          params: {
            query: { startsAt: range.endsAt, endsAt: range.startsAt },
          },
        });
        assert.equal(invalidRange.response.status, 400);
        await signIn('learner-b');
        const other = await client.GET('/api/v1/me/events');
        assert.equal(other.response.status, 200);
        assert.deepEqual(
          other.data?.items.map((item) => item.id),
          [id(10)],
        );
        await signIn('guardian-a');
        const delegated = await client.POST('/api/v1/auth/context', {
          body: { grantId: IDS.delegated },
        });
        assert.equal(delegated.response.status, 200);
        credentials.replace(delegated.data?.credential ?? '');
        const denied = await client.GET('/api/v1/me/events');
        assert.equal(denied.response.status, 403);
        const deniedCalendar = await client.GET('/api/v1/me/calendar', {
          params: { query: range },
        });
        assert.equal(deniedCalendar.response.status, 403);
      });

      await test('REF-09 friendly site identity and scope', async () => {
        const owner = await signIn('staff-a');
        assert.ok(owner?.credential);
        const siteId = 'f1000000-0000-4000-8000-000000000004';
        const orgPath = `/api/v1/organizations/${IDS.harbor}`;
        const claimPath = `${orgPath}/sites/${siteId}/route-identity`;
        const slug = {
          organizationSlug: 'harbor-network',
          siteSlug: 'main-hall',
        };
        const lookupPath =
          '/api/v1/site-route-identities/harbor-network/main-hall';
        async function request(
          method: string,
          url: string,
          credential: string,
          selection: Record<string, string> = {},
          payload?: object,
        ) {
          return fetch('http://127.0.0.1:' + apiPort + url, {
            method,
            headers: {
              authorization: 'Bearer ' + credential,
              ...selection,
              ...(payload ? { 'content-type': 'application/json' } : {}),
            },
            ...(payload ? { body: JSON.stringify(payload) } : {}),
          });
        }
        const ownerSelection = { 'x-becomuna-organization': IDS.harbor };
        const claimed = await request(
          'POST',
          claimPath,
          owner.credential,
          ownerSelection,
          slug,
        );
        assert.equal(claimed.status, 200);
        const identity = {
          organizationId: IDS.harbor,
          siteId,
          ...slug,
        };
        assert.deepEqual(await claimed.json(), identity);
        const replay = await request(
          'POST',
          claimPath,
          owner.credential,
          ownerSelection,
          slug,
        );
        assert.equal(replay.status, 200);
        assert.deepEqual(await replay.json(), identity);
        const renamed = await request(
          'POST',
          claimPath,
          owner.credential,
          ownerSelection,
          { ...slug, siteSlug: 'new-hall' },
        );
        assert.equal(renamed.status, 200);
        // The old address opens the same site and reports its current name.
        const oldAddress = await request(
          'GET',
          lookupPath,
          owner.credential,
          ownerSelection,
        );
        assert.equal(oldAddress.status, 200);
        assert.deepEqual(await oldAddress.json(), {
          ...identity,
          siteSlug: 'new-hall',
        });
        const restored = await request(
          'POST',
          claimPath,
          owner.credential,
          ownerSelection,
          slug,
        );
        assert.equal(restored.status, 200);
        const narrowed = await request(
          'POST',
          claimPath,
          owner.credential,
          {
            ...ownerSelection,
            'x-becomuna-operation': IDS.harborOperation,
          },
          slug,
        );
        assert.equal(narrowed.status, 403);
        const resolved = await request(
          'GET',
          lookupPath,
          owner.credential,
          ownerSelection,
        );
        assert.equal(resolved.status, 200);
        assert.deepEqual(await resolved.json(), identity);
        const cacheControl = resolved.headers.get('cache-control');
        assert.equal(cacheControl, 'private, no-store');
        const outsider = await signIn('outsider');
        assert.ok(outsider?.credential);
        const hidden = await request('GET', lookupPath, outsider.credential, {
          'x-becomuna-organization': IDS.fields,
        });
        assert.equal(hidden.status, 404);
        const learner = await signIn('learner-a');
        assert.ok(learner?.credential);
        const privateRoute = await request(
          'GET',
          lookupPath,
          learner.credential,
        );
        assert.equal(privateRoute.status, 404);
        assert.equal(
          psql(
            DATABASE,
            `SELECT o.route_slug || '/' || s.route_slug
               FROM organizations o JOIN sites s ON s.owner_id=o.id
               WHERE o.id='${IDS.harbor}' AND s.id='${siteId}'`,
          ).trim(),
          'harbor-network/main-hall',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM audit_events
               WHERE action='route.site.claimed' AND object_id='${siteId}'`,
          ).trim(),
          '1',
        );
      });
      await test('REF-10 managed Go Link lifecycle and visibility', async () => {
        const owner = await signIn('staff-a');
        assert.ok(owner?.credential);
        const org = IDS.harbor;
        const siteId = 'f1000000-0000-4000-8000-000000000004';
        const path = '/api/v1/organizations/' + org + '/go-links';
        const code = 'fixture-http-managed-site';
        const destinationPath = '/api/v1/go/' + code + '/destination';
        const baseUrl = 'http://127.0.0.1:' + apiPort;
        const payload = {
          code,
          title: 'Harbor Hall link',
          siteId,
          classId: null,
          startsAt: new Date(Date.now() - 60000).toISOString(),
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
          idempotencyKey: 'managed-go-link-reference-01',
        };
        async function request(
          method: string,
          route: string,
          credential: string,
          organization: string,
          body?: object,
        ) {
          return fetch(baseUrl + route, {
            method,
            headers: {
              authorization: 'Bearer ' + credential,
              'x-becomuna-organization': organization,
              ...(body ? { 'content-type': 'application/json' } : {}),
            },
            ...(body ? { body: JSON.stringify(body) } : {}),
          });
        }
        const create = await request(
          'POST',
          path,
          owner.credential,
          org,
          payload,
        );
        assert.equal(create.status, 200);
        const result = (await create.json()) as { id: string };
        assert.ok(result.id);
        const replay = await request(
          'POST',
          path,
          owner.credential,
          org,
          payload,
        );
        assert.equal(replay.status, 200);
        assert.deepEqual(await replay.json(), result);
        const resolved = await fetch(baseUrl + destinationPath);
        assert.equal(resolved.status, 200);
        assert.equal(resolved.headers.get('cache-control'), 'no-store');
        assert.deepEqual(await resolved.json(), {
          id: result.id,
          kind: 'site',
          websiteId: null,
          destination: null,
          siteId,
          classId: null,
        });
        const list = await request(
          'GET',
          path + '?search=' + code,
          owner.credential,
          org,
        );
        assert.equal(list.status, 200);
        const page = (await list.json()) as { items: { id: string }[] };
        assert.equal(page.items.length, 1);
        assert.equal(page.items[0]?.id, result.id);
        const outsider = await signIn('outsider');
        assert.ok(outsider?.credential);
        const foreign = await request(
          'GET',
          path,
          outsider.credential,
          IDS.fields,
        );
        assert.equal(foreign.status, 404);
        const transition = path + '/' + result.id + '/transitions';
        for (const action of ['pause', 'resume', 'revoke'] as const) {
          const changed = await request(
            'POST',
            transition,
            owner.credential,
            org,
            { action },
          );
          assert.equal(changed.status, 200);
          const publicLink = await fetch(baseUrl + destinationPath);
          assert.equal(publicLink.status, action === 'resume' ? 200 : 404);
        }
        const denied = await request(
          'POST',
          transition,
          owner.credential,
          org,
          { action: 'resume' },
        );
        assert.equal(denied.status, 422);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM website_go_links
               WHERE id='${result.id}' AND state='disabled'
                 AND revoked_at IS NOT NULL AND site_id='${siteId}'`,
          ).trim(),
          '1',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM audit_events
               WHERE object_id='${result.id}' AND action='go_link.created'`,
          ).trim(),
          '1',
        );
      });
    } finally {
      await app.close();
      await new Promise<void>((resolve, reject) => {
        jwks.close((error) => (error ? reject(error) : resolve()));
      });
    }
  },
);
