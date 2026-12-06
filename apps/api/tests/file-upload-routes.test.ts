import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import Fastify from 'fastify';
import type { QueryResultRow } from 'pg';
import type { Database, Sql } from '../src/foundation/database.js';
import { ApiError } from '../src/foundation/errors.js';
import type { FileScanner } from '../src/modules/files/quarantine.js';
import { registerFileUploadRoutes } from '../src/modules/files/routes.js';
import { createR2Storage } from '../src/modules/files/storage.js';

const organization = '10000000-0000-4000-8000-000000000001';
const operation = '10000000-0000-4000-8000-000000000002';
const actor = '10000000-0000-4000-8000-000000000003';
const other = '10000000-0000-4000-8000-000000000004';
const draftRevision = '10000000-0000-4000-8000-000000000005';
const credential = 'synthetic-credential-for-tests';
const bytes = Buffer.from('synthetic upload');
const sha256 = createHash('sha256').update(bytes).digest('hex');

interface Intent {
  id: string;
  organization_id: string;
  operation_id: string;
  content_type: string;
  byte_size: number;
  sha256: string;
  state: 'pending' | 'verified' | 'cancelled';
  expires_at: Date;
  activated_asset_id: string | null;
  recipient_id: string | null;
  assignment_revision_id: string | null;
}

// This is a route/orchestration fixture, not evidence of database enforcement.
// Actual SQL authorization, contention and persistence require migration CI.
function fixture(scanner?: FileScanner) {
  const intents = new Map<string, Intent>();
  let providerReads = 0;
  let providerAvailable = true;
  let authenticated = true;
  let representedPerson = actor;
  let transactionActive = false;
  let teacherOnly = false;
  const sql: Sql = {
    query<T extends QueryResultRow>(
      text: string,
      values: readonly unknown[] = [],
    ) {
      let rows: QueryResultRow[] = [];
      if (text.includes('resolve_session')) {
        rows = authenticated
          ? [
              {
                session_id: actor,
                account_id: actor,
                actor_person_id: actor,
                represented_person_id: representedPerson,
                grant_id: actor,
                grant_kind: representedPerson === actor ? 'self' : 'guardian',
                given_name: 'Test',
                family_name: 'Actor',
                expires_at: new Date(Date.now() + 60_000),
                authentication_method: 'test',
                allowed: true,
              },
            ]
          : [];
      } else if (text.includes('actor_workspaces')) {
        rows = [
          {
            organization_id: organization,
            organization_name: 'Test organization',
            operation_id: operation,
            operation_name: 'Test operation',
            site_id: null,
            site_name: null,
            role_code: teacherOnly ? 'teacher' : 'administrator',
            permission_code: teacherOnly ? 'write_gradebook' : 'write_catalog',
            site_scoped: false,
          },
        ];
      } else if (text.includes('begin_file_upload')) {
        const id = values[3];
        assert.equal(typeof id, 'string');
        if (typeof id !== 'string') throw new Error('Missing upload ID');
        if (teacherOnly && values[8] !== draftRevision) {
          throw new ApiError(403, 'forbidden', 'Draft revision required');
        }
        const prior = intents.get(id);
        if (prior) {
          if (
            prior.content_type !== values[4] ||
            prior.byte_size !== values[5] ||
            prior.sha256 !== values[6] ||
            prior.recipient_id !== values[7] ||
            prior.assignment_revision_id !== values[8]
          ) {
            throw new ApiError(409, 'conflict', 'Payload conflict');
          }
          rows = [prior];
        } else {
          const row: Intent = {
            id,
            organization_id: organization,
            operation_id: operation,
            content_type: 'application/pdf',
            byte_size: bytes.length,
            sha256,
            state: 'pending',
            expires_at: new Date(Date.now() + 900_000),
            activated_asset_id: null,
            recipient_id: typeof values[7] === 'string' ? values[7] : null,
            assignment_revision_id:
              typeof values[8] === 'string' ? values[8] : null,
          };
          intents.set(id, row);
          rows = [row];
        }
      } else if (text.includes('file_upload')) {
        const id = values[3];
        const row = typeof id === 'string' ? intents.get(id) : undefined;
        if (row) {
          if (text.includes('verify_file_upload')) row.state = 'verified';
          if (text.includes('cancel_file_upload')) row.state = 'cancelled';
          if (text.includes('activate_file_upload')) {
            row.activated_asset_id = row.id;
            rows = [{ asset_id: row.id }];
          } else {
            rows = [row];
          }
        }
      }
      return Promise.resolve({
        rows: rows as T[],
        command: 'SELECT',
        rowCount: rows.length,
        oid: 0,
        fields: [],
      });
    },
  };
  const database: Database = {
    async run(_options, work) {
      assert.equal(transactionActive, false);
      transactionActive = true;
      try {
        return await work(sql);
      } finally {
        transactionActive = false;
      }
    },
    readiness: () => Promise.resolve({ ok: true }),
    close: () => Promise.resolve(),
  };
  const storage = createR2Storage(
    {
      accountId: 'a'.repeat(32),
      bucket: 'test-private',
      accessKeyId: 'test-key',
      secretAccessKey: 'test-secret',
      namespace: 'isolated-test',
    },
    () => {
      assert.equal(transactionActive, false);
      providerReads++;
      return Promise.resolve(
        new Response(new Uint8Array(bytes), {
          status: providerAvailable ? 200 : 404,
          headers: {
            'Content-Length': String(bytes.length),
            'Content-Type': 'application/pdf',
          },
        }),
      );
    },
  );
  const app = Fastify();
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.status(error.statusCode).send({
        code: error.code,
        message: error.message,
        correlationId: request.id,
      });
    }
    return reply.status(400).send({
      code: 'invalid_request',
      message: 'The request could not be validated.',
      correlationId: request.id,
    });
  });
  registerFileUploadRoutes(app, database, storage, scanner);
  const headers = { authorization: `Bearer ${credential}` };
  const body = {
    operationId: operation,
    contentType: 'application/pdf',
    size: bytes.length,
    sha256,
    idempotencyKey: 'synthetic-upload-01',
  };
  return {
    app,
    intents,
    headers,
    body,
    reads: () => providerReads,
    teacherOnly: () => {
      teacherOnly = true;
    },
    unavailable: () => {
      providerAvailable = false;
    },
    revoke: () => {
      authenticated = false;
    },
    represent: () => {
      representedPerson = other;
    },
    begin: () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/files/uploads',
        headers,
        payload: body,
      }),
  };
}

function uploadPath(id: string) {
  return `/api/v1/operations/${operation}/files/uploads/${id}`;
}

void test('HTTP upload initiation replays, completion verifies bytes, and completed replay does not read storage', async () => {
  const f = fixture();
  try {
    const first = await f.begin();
    assert.equal(first.statusCode, 200);
    assert.equal(first.headers['cache-control'], 'no-store');
    const { uploadId } = first.json<{ uploadId: string }>();
    const second = await f.begin();
    assert.equal(second.json<{ uploadId: string }>().uploadId, uploadId);
    assert.equal(f.intents.size, 1);
    const complete = () =>
      f.app.inject({
        method: 'POST',
        url: uploadPath(uploadId) + '/complete',
        headers: f.headers,
      });
    assert.equal(
      (await complete()).json<{ state: string }>().state,
      'verified',
    );
    assert.equal((await complete()).statusCode, 200);
    assert.equal(f.reads(), 1);
    assert.equal((await f.begin()).json<{ upload: null }>().upload, null);
  } finally {
    await f.app.close();
  }
});

void test('HTTP rejects failed verification, then cancellation prevents further provider reads', async () => {
  const f = fixture();
  try {
    const { uploadId } = (await f.begin()).json<{ uploadId: string }>();
    f.unavailable();
    const command = (verb: string) =>
      f.app.inject({
        method: 'POST',
        url: uploadPath(uploadId) + '/' + verb,
        headers: f.headers,
      });
    assert.equal((await command('complete')).statusCode, 422);
    assert.equal(f.intents.get(uploadId)?.state, 'pending');
    assert.equal(
      (await command('cancel')).json<{ state: string }>().state,
      'cancelled',
    );
    assert.equal((await command('complete')).statusCode, 422);
    assert.equal(f.reads(), 1);
  } finally {
    await f.app.close();
  }
});

void test('HTTP rejects foreign operation, representation and revoked session before storage access', async () => {
  const f = fixture();
  try {
    const { uploadId } = (await f.begin()).json<{ uploadId: string }>();
    const denied = await f.app.inject({
      method: 'POST',
      url: uploadPath(uploadId).replace(operation, other) + '/complete',
      headers: f.headers,
    });
    assert.equal(denied.statusCode, 404);
    f.represent();
    assert.equal((await f.begin()).statusCode, 403);
    f.revoke();
    assert.equal((await f.begin()).statusCode, 401);
    assert.equal(f.reads(), 0);
  } finally {
    await f.app.close();
  }
});

void test('verified bytes alone never authorize downloading', async () => {
  const f = fixture();
  try {
    const { uploadId } = (await f.begin()).json<{ uploadId: string }>();
    const command = (verb: string) =>
      f.app.inject({
        method: 'POST',
        url: uploadPath(uploadId) + '/' + verb,
        headers: f.headers,
      });
    assert.equal((await command('complete')).statusCode, 200);
    assert.equal((await command('download')).statusCode, 404);
    assert.equal((await command('activate')).statusCode, 503);
    assert.equal(f.intents.get(uploadId)?.activated_asset_id, null);
  } finally {
    await f.app.close();
  }
});

void test('scanner clearance enables scoped download and stable activation replay', async () => {
  let scans = 0;
  const f = fixture({
    scan: (object) => {
      scans++;
      return Promise.resolve({
        provider: 'fixture-scanner',
        reference: 'fixture-receipt',
        sha256: object.sha256,
        verdict: 'clean',
      });
    },
  });
  try {
    const { uploadId } = (await f.begin()).json<{ uploadId: string }>();
    const command = (verb: string) =>
      f.app.inject({
        method: 'POST',
        url: uploadPath(uploadId) + '/' + verb,
        headers: f.headers,
      });
    assert.equal((await command('complete')).statusCode, 200);
    const activated = await command('activate');
    assert.equal(activated.statusCode, 200);
    assert.equal(activated.json<{ assetId: string }>().assetId, uploadId);
    assert.equal((await command('activate')).statusCode, 200);
    assert.equal(scans, 1);
    const download = await command('download');
    assert.equal(download.statusCode, 200);
    assert.equal(download.headers['cache-control'], 'no-store');
    const target = download.json<{ url: string; expiresInSeconds: number }>();
    assert.equal(target.expiresInSeconds, 60);
    assert.equal(new URL(target.url).searchParams.get('X-Amz-Expires'), '60');
    f.revoke();
    assert.equal((await command('download')).statusCode, 401);
  } finally {
    await f.app.close();
  }
});

void test('batch upload shares individual identities and preserves input order', async () => {
  const f = fixture();
  try {
    const first = await f.begin();
    const { uploadId } = first.json<{ uploadId: string }>();
    const { operationId, ...file } = f.body;
    const second = { ...file, idempotencyKey: 'synthetic-upload-02' };
    const batch = (files: (typeof file)[]) =>
      f.app.inject({
        method: 'POST',
        url: '/api/v1/files/uploads/batch',
        headers: f.headers,
        payload: { operationId, files },
      });
    const result = await batch([second, file]);
    assert.equal(result.statusCode, 200);
    const { items } = result.json<{ items: { uploadId: string }[] }>();
    assert.equal(items[1]?.uploadId, uploadId);
    assert.notEqual(items[0]?.uploadId, uploadId);
    assert.equal(f.intents.size, 2);
    const replay = await batch([file, second]);
    assert.equal(replay.statusCode, 200);
    const replayed = replay.json<{ items: { uploadId: string }[] }>();
    assert.equal(replayed.items[0]?.uploadId, uploadId);
    assert.equal(replayed.items[1]?.uploadId, items[0]?.uploadId);
    assert.equal((await batch([file, file])).statusCode, 400);
    assert.equal(f.intents.size, 2);
  } finally {
    await f.app.close();
  }
});

void test('teacher upload propagates an exclusive draft revision purpose', async () => {
  const f = fixture();
  try {
    f.teacherOnly();
    const begin = (payload: object) =>
      f.app.inject({
        method: 'POST',
        url: '/api/v1/files/uploads',
        headers: f.headers,
        payload,
      });
    assert.equal((await f.begin()).statusCode, 403);
    const body = { ...f.body, assignmentRevisionId: draftRevision };
    const result = await begin(body);
    assert.equal(result.statusCode, 200);
    const { uploadId } = result.json<{ uploadId: string }>();
    const intent = f.intents.get(uploadId);
    assert.equal(intent?.assignment_revision_id, draftRevision);
    const replay = await begin(body);
    assert.equal(replay.json<{ uploadId: string }>().uploadId, uploadId);
    const ambiguous = { ...body, recipientId: other };
    assert.equal((await begin(ambiguous)).statusCode, 400);
    assert.equal(f.intents.size, 1);
  } finally {
    await f.app.close();
  }
});
