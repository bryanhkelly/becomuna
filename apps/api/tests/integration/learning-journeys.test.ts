import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import {
  createBecomunaClient,
  credentialStore,
  loadDependentGrades,
  loadLearnerClasswork,
  loadMyLearning,
  loadTeacherReviewQueue,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createR2Storage } from '../../src/modules/files/storage.js';

const DATABASE = 'becomuna_test_ws04_api';
const ISSUER = 'https://identity.test.becomuna.local';
const AUDIENCE = 'becomuna-api';
const PASSWORD = 'foundation-test';
const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const suppliedRuntimeUrl = process.env['BECOMUNA_RUNTIME_URL'];
const IDS = {
  harbor: 'f1000000-0000-4000-8000-000000000001',
  operation: 'f1000000-0000-4000-8000-000000000006',
  deployment: 'f1000000-0000-4000-8000-000000000010',
  ada: 'f1000000-0000-4000-8000-000000000020',
  grace: 'f1000000-0000-4000-8000-000000000021',
  ruth: 'f1000000-0000-4000-8000-000000000022',
  guardianAuthority: 'd4000000-0000-4000-8000-000000000015',
  teacherRole: 'f1000000-0000-4000-8000-000000000073',
  readGradebookPermission: 'f1000000-0000-4000-8000-000000000076',
  learnerEnrollment: 'f1000000-0000-4000-8000-000000000033',
  classId: 'd4000000-0000-4000-8000-000000000001',
  enrollmentId: 'd4000000-0000-4000-8000-000000000002',
} as const;

function disposable(): void {
  assert.equal(process.env['BECOMUNA_DISPOSABLE'], '1');
  assert.ok(DATABASE.startsWith('becomuna_test_'));
}

function psql(database: string, sql: string, file?: string): string {
  if (!adminUrl) {
    throw new Error('BECOMUNA_ADMIN_URL is required for the WS-04 journey.');
  }
  const url = new URL(adminUrl);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  url.pathname = `/${database}`;
  const command = file ? ['-f', file] : ['-At', '-c', sql];
  return execFileSync(
    'psql',
    ['-v', 'ON_ERROR_STOP=1', '-X', '-d', url.toString(), ...command],
    { encoding: 'utf8' },
  );
}

function resetDatabase(): void {
  disposable();
  psql('postgres', `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  psql('postgres', `CREATE DATABASE ${DATABASE}`);
  const root = fileURLToPath(new URL('../../../../', import.meta.url));
  psql(
    DATABASE,
    '',
    fileURLToPath(
      new URL(
        '../../../../packages/database/schema/schema.sql',
        import.meta.url,
      ),
    ),
  );
  psql(
    DATABASE,
    '',
    fileURLToPath(
      new URL(
        '../../../../packages/database/schema/fixtures/api_foundation_seed.sql',
        import.meta.url,
      ),
    ),
  );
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
  psql(
    DATABASE,
    `INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at)
       VALUES('${IDS.classId}','${IDS.deployment}','WS-04 self-paced writing','active',
              'self_paced',now()-interval '1 day',now()+interval '30 days');
     INSERT INTO class_enrollments(
       id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id
     ) VALUES(
       '${IDS.enrollmentId}','${IDS.classId}','${IDS.learnerEnrollment}','${IDS.ada}',
       'active','noncredit',now()-interval '1 day','${IDS.deployment}','${IDS.operation}'
     );
     INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from)
       VALUES('d4000000-0000-4000-8000-000000000003','${IDS.classId}','${IDS.grace}',
              'teacher',now()-interval '1 day');
     INSERT INTO entity_refs(id,class_id,kind)
       VALUES('d4000000-0000-4000-8000-000000000004','${IDS.classId}','class');
     INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
       VALUES('d4000000-0000-4000-8000-000000000005','${IDS.grace}','${IDS.teacherRole}',
              'd4000000-0000-4000-8000-000000000004',now()-interval '1 day');
     INSERT INTO role_permissions(id,role_id,permission_id)
       VALUES('d4000000-0000-4000-8000-000000000013','${IDS.teacherRole}',
              'f1000000-0000-4000-8000-0000000000f3');
     INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
       VALUES('d4000000-0000-4000-8000-000000000014','${IDS.grace}',
              '${IDS.teacherRole}','f1000000-0000-4000-8000-0000000000e1',
              now()-interval '1 day');
     INSERT INTO individual_access_grants(
       id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,
       purpose,basis,consent_id,valid_from,valid_to
     ) VALUES(
       'd4000000-0000-4000-8000-000000000012','${IDS.ada}','${IDS.grace}',
       'd4000000-0000-4000-8000-000000000004',
       'd4000000-0000-4000-8000-000000000005',
       'f1000000-0000-4000-8000-000000000077','${IDS.ada}','instruction','consent',
       'f1000000-0000-4000-8000-000000000084',now()-interval '1 day',
       now()+interval '30 days'
     );
     INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
       VALUES('${IDS.guardianAuthority}','${IDS.ruth}','${IDS.ada}',
              '{"gradebook":true}'::jsonb,'${IDS.grace}',now()-interval '1 day');
     INSERT INTO roles(id,code,name)
       VALUES('d4000000-0000-4000-8000-000000000006','guardian','Guardian');
     INSERT INTO role_permissions(id,role_id,permission_id)
       VALUES('d4000000-0000-4000-8000-000000000007',
              'd4000000-0000-4000-8000-000000000006','${IDS.readGradebookPermission}');
     INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
       VALUES('d4000000-0000-4000-8000-000000000008','${IDS.ruth}',
              'd4000000-0000-4000-8000-000000000006',
              'd4000000-0000-4000-8000-000000000004',now()-interval '1 day');
     INSERT INTO individual_access_grants(
       id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,
       purpose,basis,guardian_authority_id,valid_from,valid_to
     ) VALUES(
       'd4000000-0000-4000-8000-000000000009','${IDS.ada}','${IDS.ruth}',
       'd4000000-0000-4000-8000-000000000004',
       'd4000000-0000-4000-8000-000000000008','${IDS.readGradebookPermission}',
       '${IDS.grace}','learning','guardian_authority','${IDS.guardianAuthority}',
       now()-interval '1 day',now()+interval '30 days'
     );
     INSERT INTO courses(id,publisher_id,title)
       VALUES('d4000000-0000-4000-8000-00000000000a','${IDS.harbor}',
              'Self-paced writing');
     INSERT INTO course_versions(id,course_id,revision,title,state,published_at)
       VALUES('d4000000-0000-4000-8000-00000000000b',
              'd4000000-0000-4000-8000-00000000000a',1,'Self-paced writing',
              'published',now()-interval '1 day');
     INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from)
       VALUES('d4000000-0000-4000-8000-00000000000c','${IDS.operation}',
              'd4000000-0000-4000-8000-00000000000b','${IDS.grace}',
              now()-interval '1 day');
     INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from)
       VALUES('d4000000-0000-4000-8000-00000000000d','${IDS.classId}',
              'd4000000-0000-4000-8000-00000000000c',now()-interval '1 day');
     INSERT INTO course_units(id,course_version_id,title,position)
       VALUES('d4000000-0000-4000-8000-00000000000e',
              'd4000000-0000-4000-8000-00000000000b','Start',1);
     INSERT INTO lessons(id,unit_id,title,position)
       VALUES('d4000000-0000-4000-8000-00000000000f',
              'd4000000-0000-4000-8000-00000000000e','Useful paragraph',1);
     INSERT INTO activities(id,lesson_id,title,kind,position,configuration)
       VALUES('d4000000-0000-4000-8000-000000000010',
              'd4000000-0000-4000-8000-00000000000f','Read and practice',
              'reading',1,'{}');
     INSERT INTO item_banks(id,owner_id,name)
       VALUES('d4000000-0000-4000-8000-000000000015','${IDS.harbor}',
              'WS-04 assessment bank');`,
  );
  assert.equal(
    root.length > 0,
    true,
    'The integration fixture must resolve inside the repository.',
  );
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

function text(row: { [key: string]: unknown }, key: string): string {
  const value = row[key];
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new Error(`Expected ${key} in ${JSON.stringify(row)}`);
  }
  return String(value);
}

void test(
  'WS04 self-paced assignment, study, release, and guardian journey',
  {
    skip:
      process.env['BECOMUNA_DISPOSABLE'] === '1'
        ? false
        : 'disposable database not requested',
  },
  async () => {
    resetDatabase();
    assert.ok(adminUrl);
    const { publicKey, privateKey } = await generateKeyPair('RS256', {
      extractable: true,
    });
    const jwk = await exportJWK(publicKey);
    const published: JWK = {
      ...jwk,
      alg: 'RS256',
      use: 'sig',
      kid: 'ws04-test',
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
    const runtimeUrl = suppliedRuntimeUrl
      ? (() => {
          const url = new URL(suppliedRuntimeUrl);
          url.pathname = `/${DATABASE}`;
          return url.toString();
        })()
      : `postgresql://becomuna_api_runtime:${PASSWORD}@${new URL(adminUrl).hostname}:${new URL(adminUrl).port || '5432'}/${DATABASE}`;
    const fileBytes = Buffer.from('PLAT-03 controlled provider fixture');
    const fileDigest = createHash('sha256').update(fileBytes).digest('hex');
    const fileStorage = createR2Storage(
      {
        accountId: 'a'.repeat(32),
        bucket: 'test-private',
        accessKeyId: 'test-key',
        secretAccessKey: 'test-secret',
        namespace: 'isolated-test',
      },
      () =>
        Promise.resolve(
          new Response(new Uint8Array(fileBytes), {
            headers: {
              'Content-Length': String(fileBytes.length),
              'Content-Type': 'application/pdf',
            },
          }),
        ),
    );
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
        fileStorage,
        fileScanner: {
          scan: (object) =>
            Promise.resolve({
              provider: 'fixture-scanner',
              reference: 'fixture-receipt',
              sha256: object.sha256,
              verdict: 'clean',
            }),
        },
      },
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    if (!address || typeof address === 'string') {
      throw new Error('API server did not bind.');
    }
    const credentials = credentialStore();
    let organization: string | undefined;
    const sdkOptions = {
      baseUrl: `http://127.0.0.1:${address.port}`,
      accessToken: credentials.accessToken,
    };
    const client = createBecomunaClient(sdkOptions);
    client.use({
      onRequest({ request }) {
        if (organization && !request.headers.has('x-becomuna-organization')) {
          request.headers.set('x-becomuna-organization', organization);
        }
        return request;
      },
    });
    const sign = async (subject: string) =>
      new SignJWT({ sub: subject })
        .setProtectedHeader({ alg: 'RS256', kid: 'ws04-test' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);
    const signIn = async (subject: string, organizationId?: string) => {
      organization = undefined;
      const result = await client.POST('/api/v1/auth/sessions', {
        body: { idToken: await sign(subject) },
      });
      assert.equal(result.response.status, 201);
      credentials.replace(result.data?.credential ?? '');
      organization = organizationId;
    };

    const uploadFile = async (
      idempotencyKey: string,
      purpose: { assignmentRevisionId: string } | { recipientId: string },
    ) => {
      const body = {
        operationId: IDS.operation,
        contentType: 'application/pdf',
        size: fileBytes.length,
        sha256: fileDigest,
        idempotencyKey,
        ...purpose,
      };
      const begun = await client.POST('/api/v1/files/uploads', { body });
      assert.equal(begun.response.status, 200, JSON.stringify(begun.error));
      const uploadId = text(begun.data ?? {}, 'uploadId');
      assert.ok(begun.data?.upload);
      const replay = await client.POST('/api/v1/files/uploads', { body });
      assert.equal(replay.data?.uploadId, uploadId);
      const params = { path: { operationId: IDS.operation, uploadId } };
      const completed = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
        { params },
      );
      assert.equal(completed.response.status, 200);
      assert.equal(completed.data?.state, 'verified');
      assert.equal(completed.data?.assetId, null);
      const activated = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
        { params },
      );
      assert.equal(
        activated.response.status,
        200,
        JSON.stringify(activated.error),
      );
      assert.equal(activated.data?.assetId, uploadId);
      return uploadId;
    };

    try {
      await signIn('teacher-a', IDS.harbor);
      const created = await client.POST(
        '/api/v1/classes/{classId}/assignments',
        {
          params: { path: { classId: IDS.classId } },
          body: {
            title: 'Write a useful paragraph',
            instructions: 'Draft one evidence-based paragraph.',
            idempotencyKey: 'ws04-assignment-create',
          },
        },
      );
      assert.equal(created.response.status, 201);
      const assignmentId = text(created.data ?? {}, 'assignmentId');
      const revisionId = text(created.data ?? {}, 'revisionId');
      const edited = await client.PATCH('/api/v1/assignments/{assignmentId}', {
        params: { path: { assignmentId } },
        body: {
          expectedRevision: 1,
          title: 'Write a concise paragraph',
          instructions: 'Use one claim and one supporting detail.',
        },
      });
      assert.equal(edited.response.status, 200);
      const drafts = await client.GET(
        '/api/v1/classes/{classId}/staff-assignments',
        { params: { path: { classId: IDS.classId } } },
      );
      assert.equal(drafts.response.status, 200);
      const reopened = drafts.data?.items.find(
        (item) => item.assignmentId === assignmentId,
      );
      assert.ok(reopened);
      assert.equal(reopened.state, 'draft');
      assert.equal(reopened.title, 'Write a concise paragraph');
      assert.equal(reopened.revisionId, revisionId);
      assert.equal(
        reopened.instructions,
        'Use one claim and one supporting detail.',
      );
      // PLAT-03 authenticated SDK attachment journey with persisted readback.
      const teacherUploadId = await uploadFile('ws04-teacher-upload', {
        assignmentRevisionId: revisionId,
      });
      const assignmentFileParams = {
        path: { classId: IDS.classId, assignmentId },
      };
      const attached = await client.PUT(
        '/api/v1/classes/{classId}/assignments/{assignmentId}/files',
        {
          params: assignmentFileParams,
          body: {
            revisionId,
            expectedAssetIds: [],
            uploadIds: [teacherUploadId],
          },
        },
      );
      assert.equal(attached.response.status, 200);
      assert.deepEqual(attached.data?.items, [
        { assetId: teacherUploadId, position: 1 },
      ]);
      const published = await client.POST(
        '/api/v1/assignments/{assignmentId}/publish',
        {
          params: { path: { assignmentId } },
          body: {
            revisionId,
            maxPoints: '100',
            recipientEnrollmentIds: [IDS.enrollmentId],
            idempotencyKey: 'ws04-assignment-publish',
          },
        },
      );
      assert.equal(published.response.status, 200);

      await signIn('learner-a');
      const resources = await client.GET(
        '/api/v1/classes/{classId}/assignments/{assignmentId}/files',
        { params: assignmentFileParams },
      );
      assert.equal(resources.response.status, 200);
      assert.deepEqual(resources.data?.items, [
        {
          assetId: teacherUploadId,
          position: 1,
          contentType: 'application/pdf',
          size: fileBytes.length,
        },
      ]);
      const curriculum = await client.GET(
        '/api/v1/classes/{classId}/curriculum/activities',
        { params: { path: { classId: IDS.classId } } },
      );
      assert.equal(curriculum.response.status, 200);
      assert.equal(curriculum.data?.items.length, 1);
      assert.deepEqual(curriculum.data?.items[0]?.configuration, {});
      const activityId = text(curriculum.data?.items[0] ?? {}, 'activityId');
      const lessonId = text(curriculum.data?.items[0] ?? {}, 'lessonId');
      const study = await client.POST(
        '/api/v1/class-enrollments/{enrollmentId}/study-sessions',
        {
          params: { path: { enrollmentId: IDS.enrollmentId } },
          body: {
            clientId: 'd4000000-0000-4000-8000-000000000011',
            idempotencyKey: 'ws04-study-01',
          },
        },
      );
      assert.equal(study.response.status, 201);
      const studyId = text(study.data ?? {}, 'studyId');
      await new Promise((resolve) => setTimeout(resolve, 20));
      const completedAt = new Date().toISOString();
      const activity = await client.POST(
        '/api/v1/study-sessions/{studyId}/activities',
        {
          params: { path: { studyId } },
          body: {
            activityId,
            eventKey: 'ws04-complete-01',
            kind: 'completed',
            occurredAt: completedAt,
            payload: { source: 'authenticated-client' },
          },
        },
      );
      assert.equal(activity.response.status, 201);
      const backward = await client.POST(
        '/api/v1/study-sessions/{studyId}/activities',
        {
          params: { path: { studyId } },
          body: {
            activityId,
            eventKey: 'ws04-backward-01',
            kind: 'completed',
            occurredAt: new Date(Date.now() - 60_000).toISOString(),
            payload: {},
          },
        },
      );
      assert.equal(backward.response.status, 422);
      const completion = await client.POST(
        '/api/v1/study-sessions/{studyId}/activities/{activityId}/completion',
        {
          params: { path: { studyId, activityId } },
          body: { idempotencyKey: 'ws04-completion-01' },
        },
      );
      assert.equal(completion.response.status, 201);
      const note = await client.PUT(
        '/api/v1/class-enrollments/{enrollmentId}/lessons/{lessonId}/note',
        {
          params: { path: { enrollmentId: IDS.enrollmentId, lessonId } },
          body: {
            expectedRevision: 0,
            body: 'Private learning note.',
            idempotencyKey: 'ws04-note-01',
          },
        },
      );
      assert.equal(note.response.status, 200);
      const progress = await client.GET(
        '/api/v1/classes/{classId}/learning-progress',
        { params: { path: { classId: IDS.classId } } },
      );
      assert.equal(progress.response.status, 200);
      assert.equal(progress.data?.completedActivityCount, 1);
      const learning = await loadMyLearning(sdkOptions, {
        organizationId: IDS.harbor,
      });
      const myClass = learning.items.find(
        (entry) => entry.class.id === IDS.classId,
      );
      assert.ok(myClass);
      assert.deepEqual(myClass.progress, progress.data);
      assert.equal(myClass.resumeActivity, null);
      assert.equal(myClass.recentCompletions[0]?.activityId, activityId);
      const ended = await client.POST('/api/v1/study-sessions/{studyId}/end', {
        params: { path: { studyId } },
      });
      assert.equal(ended.response.status, 200);

      const submissionBody = {
        response: { text: 'A concise paragraph.' },
        idempotencyKey: 'ws04-submit-01',
      };
      const submitted = await client.POST(
        '/api/v1/assignments/{assignmentId}/submissions',
        {
          params: { path: { assignmentId } },
          body: submissionBody,
        },
      );
      assert.equal(submitted.response.status, 201);
      const firstSubmissionId = text(submitted.data ?? {}, 'submissionId');
      // The learner's assignment read carries the recipient that a
      // submission attachment is bound to.
      const learnerAssignments = await client.GET(
        '/api/v1/classes/{classId}/assignments',
        { params: { path: { classId: IDS.classId } } },
      );
      assert.equal(learnerAssignments.response.status, 200);
      const learnerAssignment = learnerAssignments.data?.items.find(
        (item) => item.assignmentId === assignmentId,
      );
      assert.ok(learnerAssignment);
      const recipientId = learnerAssignment.id;
      assert.equal(recipientId, text(submitted.data ?? {}, 'recipientId'));
      assert.equal(learnerAssignment.revisionId, revisionId);
      const learnerFile = {
        contentType: 'application/pdf',
        size: fileBytes.length,
        sha256: fileDigest,
      };
      // An assignment-revision upload is a staff authoring purpose: a learner
      // is refused, so a submission attachment cannot begin that way.
      const staffPurpose = await client.POST('/api/v1/files/uploads/batch', {
        body: {
          operationId: IDS.operation,
          files: [
            {
              ...learnerFile,
              idempotencyKey: 'ws04-learner-staff-purpose',
              assignmentRevisionId: revisionId,
            },
          ],
        },
      });
      assert.equal(staffPurpose.response.status, 404);
      // The learner path the web uses: batch begin bound to the recipient,
      // complete, activate (malware scan), then submit.
      const learnerBegun = await client.POST('/api/v1/files/uploads/batch', {
        body: {
          operationId: IDS.operation,
          files: [
            {
              ...learnerFile,
              idempotencyKey: 'ws04-learner-upload',
              recipientId,
            },
          ],
        },
      });
      assert.equal(
        learnerBegun.response.status,
        200,
        JSON.stringify(learnerBegun.error),
      );
      const learnerUploadId = text(
        learnerBegun.data?.items[0] ?? {},
        'uploadId',
      );
      assert.ok(learnerBegun.data?.items[0]?.upload);
      const learnerUploadParams = {
        path: { operationId: IDS.operation, uploadId: learnerUploadId },
      };
      const learnerCompleted = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
        { params: learnerUploadParams },
      );
      assert.equal(learnerCompleted.response.status, 200);
      assert.equal(learnerCompleted.data?.state, 'verified');
      // A verified upload that was never scanned cannot be submitted.
      const unscanned = await client.POST(
        '/api/v1/assignments/{assignmentId}/submissions',
        {
          params: { path: { assignmentId } },
          body: {
            response: { text: 'A revised paragraph.' },
            uploadIds: [learnerUploadId],
            idempotencyKey: 'ws04-submit-02',
          },
        },
      );
      assert.equal(unscanned.response.status, 404);
      const learnerActivated = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
        { params: learnerUploadParams },
      );
      assert.equal(
        learnerActivated.response.status,
        200,
        JSON.stringify(learnerActivated.error),
      );
      assert.equal(learnerActivated.data?.assetId, learnerUploadId);
      const resubmitted = await client.POST(
        '/api/v1/assignments/{assignmentId}/submissions',
        {
          params: { path: { assignmentId } },
          body: {
            response: { text: 'A revised paragraph.' },
            uploadIds: [learnerUploadId],
            idempotencyKey: 'ws04-submit-02',
          },
        },
      );
      assert.equal(resubmitted.response.status, 201);
      const submissionId = text(resubmitted.data ?? {}, 'submissionId');
      assert.notEqual(submissionId, firstSubmissionId);

      await signIn('teacher-a', IDS.harbor);
      const submissions = await client.GET(
        '/api/v1/classes/{classId}/submissions',
        { params: { path: { classId: IDS.classId } } },
      );
      assert.equal(submissions.response.status, 200);
      const visible = submissions.data?.items.find(
        (row) => text(row, 'id') === submissionId,
      );
      assert.ok(visible);
      assert.equal(visible.responseText, 'A revised paragraph.');
      assert.deepEqual(visible.attachments, [
        { assetId: learnerUploadId, contentType: 'application/pdf' },
      ]);
      const teacherQueue = await loadTeacherReviewQueue(sdkOptions, {
        organizationId: IDS.harbor,
        classId: IDS.classId,
      });
      assert.ok(
        teacherQueue.awaitingGrade.some((row) => row.id === submissionId),
      );
      const submissionRevisionId = text(resubmitted.data ?? {}, 'revisionId');
      const download = await client.POST(
        '/api/v1/classes/{classId}/submission-revisions/{revisionId}/files/{assetId}/download',
        {
          params: {
            path: {
              classId: IDS.classId,
              revisionId: submissionRevisionId,
              assetId: learnerUploadId,
            },
          },
        },
      );
      assert.equal(download.response.status, 200);
      assert.equal(download.data?.assetId, learnerUploadId);
      const persistedFiles = psql(
        DATABASE,
        `SELECT
          (SELECT count(*) FROM file_upload_intents
            WHERE id IN ('${teacherUploadId}','${learnerUploadId}')
              AND state='verified' AND activated_asset_id=id),
          (SELECT count(*) FROM assignment_revision_assets
            WHERE revision_id='${revisionId}' AND asset_id='${teacherUploadId}'),
          (SELECT count(*) FROM submission_assets
            WHERE revision_id='${submissionRevisionId}' AND asset_id='${learnerUploadId}')`,
      ).trim();
      assert.equal(persistedFiles, '2|1|1');
      const grade = await client.POST(
        '/api/v1/submissions/{submissionId}/grades',
        {
          params: { path: { submissionId } },
          body: {
            points: '80',
            feedback: 'Good supporting evidence.',
            expectedHead: 0,
            idempotencyKey: 'ws04-grade-01',
          },
        },
      );
      assert.equal(grade.response.status, 200);
      const stale = await client.POST(
        '/api/v1/submissions/{submissionId}/grades',
        {
          params: { path: { submissionId } },
          body: {
            points: '81',
            feedback: 'Stale.',
            expectedHead: 0,
            idempotencyKey: 'ws04-grade-stale',
          },
        },
      );
      assert.equal(stale.response.status, 409);
      const corrected = await client.POST(
        '/api/v1/submissions/{submissionId}/grades',
        {
          params: { path: { submissionId } },
          body: {
            points: '85',
            feedback: 'Correction after reviewing the revision.',
            reason: 'Learner resubmission review',
            expectedHead: 1,
            idempotencyKey: 'ws04-grade-02',
          },
        },
      );
      assert.equal(corrected.response.status, 200);
      const correctedRevision = text(corrected.data ?? {}, 'revisionId');

      await signIn('learner-a');
      const hidden = await client.GET('/api/v1/classes/{classId}/gradebook', {
        params: { path: { classId: IDS.classId } },
      });
      assert.equal(hidden.response.status, 200);
      assert.equal(hidden.data?.items.length, 0);

      await signIn('teacher-a', IDS.harbor);
      const released = await client.POST(
        '/api/v1/grade-revisions/{revisionId}/release',
        { params: { path: { revisionId: correctedRevision } } },
      );
      assert.equal(released.response.status, 200);

      await signIn('learner-a');
      const gradebook = await client.GET(
        '/api/v1/classes/{classId}/gradebook',
        {
          params: { path: { classId: IDS.classId } },
        },
      );
      assert.equal(gradebook.response.status, 200);
      assert.equal(gradebook.data?.items.length, 1);
      assert.equal(gradebook.data?.items[0]?.points, '85.000000');
      const classwork = await loadLearnerClasswork(sdkOptions, {
        organizationId: IDS.harbor,
        classId: IDS.classId,
      });
      assert.deepEqual(classwork.grades, gradebook.data?.items);

      await signIn('guardian-a');
      const guardianView = await client.GET(
        '/api/v1/learners/{learnerId}/classes/{classId}/gradebook',
        {
          params: {
            path: { learnerId: IDS.ada, classId: IDS.classId },
          },
        },
      );
      assert.equal(guardianView.response.status, 200);
      assert.equal(guardianView.data?.items.length, 1);
      const dependentGrades = await loadDependentGrades(sdkOptions, {
        organizationId: IDS.harbor,
        learnerId: IDS.ada,
        classId: IDS.classId,
      });
      assert.deepEqual(dependentGrades.items, guardianView.data?.items);
      const privateNotes = await client.GET(
        '/api/v1/classes/{classId}/lesson-notes',
        { params: { path: { classId: IDS.classId } } },
      );
      assert.equal(privateNotes.response.status, 200);
      assert.equal(
        (privateNotes.data as { items?: unknown[] } | undefined)?.items?.length,
        0,
      );

      // People circles and contact sharing (0150).
      await signIn('learner-a');
      const learnerPeople = await client.GET('/api/v1/me/people');
      assert.equal(learnerPeople.response.status, 200);
      const learnerClass = learnerPeople.data?.circles.find(
        (circle) => circle.kind === 'class' && circle.id === IDS.classId,
      );
      assert.ok(learnerClass, JSON.stringify(learnerPeople.data));
      assert.equal(
        learnerPeople.data?.circles.some(
          (circle) => circle.kind === 'organization',
        ),
        false,
      );
      assert.deepEqual(
        learnerClass.people.map((person) => [
          person.personId,
          person.relationship,
        ]),
        [[IDS.grace, 'teacher']],
      );
      const sharingPath = {
        params: { path: { classId: IDS.classId, personId: IDS.ada } },
      };
      const choiceFor = async () => {
        const choices = await client.GET('/api/v1/me/contact-sharing');
        assert.equal(choices.response.status, 200);
        return choices.data?.items.find(
          (choice) => choice.classId === IDS.classId,
        );
      };
      const minorChoice = await choiceFor();
      assert.deepEqual(
        [minorChoice?.isSelf, minorChoice?.canDecide, minorChoice?.shared],
        [true, false, false],
      );
      // Without a birth date the learner counts as under 18.
      const minorShare = await client.PUT(
        '/api/v1/me/contact-sharing/{classId}/{personId}',
        sharingPath,
      );
      assert.equal(minorShare.response.status, 422);
      const profileId = 'd4000000-0000-4000-8000-0000000000a1';
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM person_operation_profiles
           WHERE person_id='${IDS.ada}' AND operation_id='${IDS.operation}'`,
        ).trim(),
        '0',
      );
      psql(
        DATABASE,
        `INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
           VALUES('${profileId}','${IDS.ada}','${IDS.operation}','Ada','1990-01-01');
         INSERT INTO person_contacts(id,person_id,kind,value)
           VALUES('d4000000-0000-4000-8000-0000000000a2','${IDS.ada}','email',
                  'ada-people@example.invalid')
           ON CONFLICT DO NOTHING;`,
      );
      for (const attempt of [1, 2]) {
        const shared = await client.PUT(
          '/api/v1/me/contact-sharing/{classId}/{personId}',
          sharingPath,
        );
        assert.equal(shared.response.status, 200, `share ${attempt}`);
        assert.equal(shared.data?.shared, true);
      }
      const adultChoice = await choiceFor();
      assert.equal(adultChoice?.canDecide, true);
      assert.equal(adultChoice?.shared, true);
      assert.ok(adultChoice?.sharedBy);
      assert.ok(adultChoice?.decidedAt);

      await signIn('teacher-a', IDS.harbor);
      const teacherPeople = await client.GET('/api/v1/me/people');
      assert.equal(teacherPeople.response.status, 200);
      const teaching = teacherPeople.data?.circles.find(
        (circle) => circle.kind === 'teaching' && circle.id === IDS.classId,
      );
      const taught = teaching?.people.find(
        (person) => person.personId === IDS.ada,
      );
      assert.equal(taught?.relationship, 'learner');
      // Staff read their directory for contact details; circles share them
      // only between learners.
      assert.equal(taught?.shared, null);
      // The other staff of the teacher's organization, by name and role (0200).
      const staff = teacherPeople.data?.circles.find(
        (circle) => circle.kind === 'organization' && circle.id === IDS.harbor,
      );
      assert.ok(staff?.people.length, JSON.stringify(teacherPeople.data));
      assert.ok(
        staff.people.every(
          (person) =>
            person.personId !== IDS.grace &&
            !['learner', 'guardian'].includes(person.relationship) &&
            person.shared === null,
        ),
      );
      const teacherShare = await client.PUT(
        '/api/v1/me/contact-sharing/{classId}/{personId}',
        sharingPath,
      );
      assert.equal(teacherShare.response.status, 404);

      // A gradebook-only guardian authority does not open a child's circle.
      await signIn('guardian-a');
      const guardianPeople = await client.GET('/api/v1/me/people');
      assert.equal(guardianPeople.response.status, 200);
      assert.equal(
        guardianPeople.data?.circles.some(
          (circle) => circle.kind === 'dependent',
        ),
        false,
      );
      const guardianShare = await client.DELETE(
        '/api/v1/me/contact-sharing/{classId}/{personId}',
        sharingPath,
      );
      assert.equal(guardianShare.response.status, 404);

      await signIn('learner-a');
      for (const attempt of [1, 2]) {
        const withdrawn = await client.DELETE(
          '/api/v1/me/contact-sharing/{classId}/{personId}',
          sharingPath,
        );
        assert.equal(withdrawn.response.status, 200, `withdraw ${attempt}`);
        assert.equal(withdrawn.data?.shared, false);
      }
      assert.equal(
        psql(
          DATABASE,
          `SELECT string_agg(decision || ':' || is_current, ',' ORDER BY recorded_at, is_current)
           FROM consents WHERE subject_id='${IDS.ada}' AND purpose='contact_sharing'`,
        ).trim(),
        'granted:false,revoked:true',
      );
      psql(
        DATABASE,
        `DELETE FROM person_operation_profiles WHERE id='${profileId}'`,
      );

      // People destinations and platform account search (0152).
      const learnerDestinations = await client.GET(
        '/api/v1/me/people/destinations',
      );
      assert.equal(learnerDestinations.response.status, 200);
      assert.equal(learnerDestinations.data?.platformAccounts, false);
      const learnerSearch = await client.GET('/api/v1/platform/accounts', {
        params: { query: { query: 'ada' } },
      });
      assert.equal(learnerSearch.response.status, 404);
      const platformAssignment = psql(
        DATABASE,
        `INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
         SELECT gen_random_uuid(),'${IDS.grace}',r.id,er.id,now()-interval '1 minute'
         FROM roles r, entity_refs er
         WHERE r.code='platform_operator' AND er.kind='organization'
           AND er.organization_id='${IDS.harbor}'
         RETURNING id`,
      )
        .trim()
        .split('\n')[0];
      assert.ok(platformAssignment);
      await signIn('teacher-a', IDS.harbor);
      const adminDestinations = await client.GET(
        '/api/v1/me/people/destinations',
      );
      assert.equal(adminDestinations.response.status, 200);
      assert.equal(adminDestinations.data?.platformAccounts, true);
      // A teacher has no organization directory: staff appear as a circle of
      // names and roles instead.
      assert.deepEqual(adminDestinations.data?.organizations, []);
      const shortSearch = await client.GET('/api/v1/platform/accounts', {
        params: { query: { query: 'a' } },
      });
      assert.equal(shortSearch.response.status, 400);
      const found = await client.GET('/api/v1/platform/accounts', {
        params: { query: { query: 'ADA' } },
      });
      assert.equal(found.response.status, 200, JSON.stringify(found.error));
      const adaAccount = found.data?.items.find(
        (account) => account.personId === IDS.ada,
      );
      assert.ok(adaAccount, JSON.stringify(found.data));
      assert.ok(
        adaAccount.organizations.some(
          (organization) => organization.organizationId === IDS.harbor,
        ),
      );
      assert.equal(
        psql(
          DATABASE,
          `SELECT details->>'query' || ':' || ((details->>'found')::int > 0)
           FROM audit_events
           WHERE action='platform.accounts.searched' AND actor_id='${IDS.grace}'
           ORDER BY occurred_at DESC LIMIT 1`,
        ).trim(),
        'ada:true',
      );
      psql(
        DATABASE,
        `UPDATE role_assignments SET revoked_at=now() WHERE id='${platformAssignment}'`,
      );

      // My contacts (0153): private to their owner.
      await signIn('learner-a');
      const contactId = 'c1530000-0000-4000-8000-000000000001';
      const contactPath = { params: { path: { contactId } } };
      const noContacts = await client.GET('/api/v1/me/contacts');
      assert.equal(noContacts.response.status, 200);
      assert.deepEqual(noContacts.data?.items, []);
      const added = await client.PUT('/api/v1/me/contacts/{contactId}', {
        ...contactPath,
        body: {
          name: ' Sam Tutor ',
          email: ' Sam@Example.org ',
          phone: '',
          organization: 'Harbor library',
        },
      });
      assert.equal(added.response.status, 200, JSON.stringify(added.error));
      assert.deepEqual(
        [added.data?.name, added.data?.email, added.data?.phone],
        ['Sam Tutor', 'sam@example.org', null],
      );
      const badEmail = await client.PUT('/api/v1/me/contacts/{contactId}', {
        ...contactPath,
        body: { name: 'Sam Tutor', email: 'not an email' },
      });
      assert.ok(
        badEmail.response.status >= 400 && badEmail.response.status < 500,
      );
      const listed = await client.GET('/api/v1/me/contacts');
      assert.deepEqual(
        listed.data?.items.map((item) => [item.contactId, item.organization]),
        [[contactId, 'Harbor library']],
      );
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM audit_events
           WHERE action='personal_contact.saved' AND object_id='${contactId}'
             AND NOT (details ? 'name') AND NOT (details ? 'email')`,
        ).trim(),
        '1',
      );
      await signIn('teacher-a', IDS.harbor);
      const othersContacts = await client.GET('/api/v1/me/contacts');
      assert.deepEqual(othersContacts.data?.items, []);
      const takeOver = await client.PUT('/api/v1/me/contacts/{contactId}', {
        ...contactPath,
        body: { name: 'Taken' },
      });
      assert.equal(takeOver.response.status, 404);
      const notDeleted = await client.DELETE(
        '/api/v1/me/contacts/{contactId}',
        contactPath,
      );
      assert.equal(notDeleted.data?.deleted, false);
      await signIn('learner-a');
      const deleted = await client.DELETE(
        '/api/v1/me/contacts/{contactId}',
        contactPath,
      );
      assert.equal(deleted.data?.deleted, true);
      assert.deepEqual(
        (await client.GET('/api/v1/me/contacts')).data?.items,
        [],
      );

      await signIn('teacher-a', IDS.harbor);
      const item = await client.POST(
        '/api/v1/assessment-item-banks/{bankId}/items',
        {
          params: {
            path: {
              bankId: 'd4000000-0000-4000-8000-000000000015',
            },
          },
          body: {
            kind: 'single_choice',
            prompt: { text: 'Which detail supports the main claim?' },
            maxPoints: '10',
            scoringKey: { correctChoice: 'evidence' },
            idempotencyKey: 'ws04-item-01',
          },
        },
      );
      assert.equal(item.response.status, 201);
      const itemVersionId = text(item.data ?? {}, 'versionId');
      const itemPublished = await client.POST(
        '/api/v1/assessment-item-versions/{versionId}/publish',
        { params: { path: { versionId: itemVersionId } } },
      );
      assert.equal(itemPublished.response.status, 200);
      const form = await client.POST('/api/v1/assessments', {
        body: {
          ownerId: IDS.harbor,
          title: 'Self-paced evidence check',
          configuration: {
            title: 'Self-paced evidence check',
            max_attempts: 1,
          },
          itemVersionIds: [itemVersionId],
          idempotencyKey: 'ws04-form-01',
        },
      });
      assert.equal(form.response.status, 201);
      const formVersionId = text(form.data ?? {}, 'versionId');
      const formPublished = await client.POST(
        '/api/v1/assessment-versions/{versionId}/publish',
        { params: { path: { versionId: formVersionId } } },
      );
      assert.equal(formPublished.response.status, 200);
      const administration = await client.POST(
        '/api/v1/classes/{classId}/assessment-administrations',
        {
          params: { path: { classId: IDS.classId } },
          body: {
            assessmentVersionId: formVersionId,
            opensAt: new Date(Date.now() - 60_000).toISOString(),
            closesAt: new Date(Date.now() + 3_600_000).toISOString(),
            purpose: 'assessed',
            requiresAccessGrant: false,
            requiresResultReview: true,
            idempotencyKey: 'ws04-administration-01',
          },
        },
      );
      assert.equal(administration.response.status, 201);
      const administrationId = text(
        administration.data ?? {},
        'administrationId',
      );
      const opened = await client.POST(
        '/api/v1/assessment-administrations/{administrationId}/open',
        { params: { path: { administrationId } } },
      );
      assert.equal(opened.response.status, 200);
      // Before anyone takes it, the gradebook lists the assessment and a
      // learner can be excused from it. A later result replaces that.
      const gradedWork = async () =>
        (
          await client.GET('/api/v1/classes/{classId}/gradebook-items', {
            params: { path: { classId: IDS.classId } },
          })
        ).data?.items.filter((row) => row.source === 'assessment');
      const untaken = await gradedWork();
      assert.equal(untaken?.length, 1);
      assert.equal(untaken?.[0]?.id, administrationId);
      assert.equal(Number(untaken?.[0]?.maxPoints), 10);
      assert.equal(untaken?.[0]?.recordedCount, 0);
      const recordAssessment = (
        disposition: 'excused' | 'missing' | 'scored',
        points?: string,
      ) =>
        client.POST(
          '/api/v1/classes/{classId}/gradebook-items/{itemId}/results',
          {
            params: {
              path: { classId: IDS.classId, itemId: administrationId },
            },
            body: {
              classEnrollmentId: IDS.enrollmentId,
              disposition,
              ...(points ? { points } : {}),
              reason: 'Away that week',
              expectedHead: 0,
              idempotencyKey: `ws04-assessment-${disposition}`,
            },
          },
        );
      assert.equal(
        (await recordAssessment('scored', '10')).response.status,
        422,
      );
      assert.equal((await recordAssessment('missing')).response.status, 422);
      const excusedAssessment = await recordAssessment('excused');
      assert.equal(
        excusedAssessment.response.status,
        200,
        JSON.stringify(excusedAssessment.error),
      );
      const appointment = await client.POST(
        '/api/v1/assessment-administrations/{administrationId}/scorers',
        {
          params: { path: { administrationId } },
          body: {
            scorerId: IDS.grace,
            roleAssignmentId: 'd4000000-0000-4000-8000-000000000005',
            validFrom: new Date(Date.now() - 60_000).toISOString(),
            validTo: new Date(Date.now() + 3_600_000).toISOString(),
            idempotencyKey: 'ws04-scorer-01',
          },
        },
      );
      assert.equal(appointment.response.status, 201);
      const scoringAssignmentId = text(
        appointment.data ?? {},
        'scoringAssignmentId',
      );

      await signIn('learner-a');
      const attempt = await client.POST(
        '/api/v1/assessment-administrations/{administrationId}/attempts',
        {
          params: { path: { administrationId } },
          body: {
            enrollmentId: IDS.enrollmentId,
            idempotencyKey: 'ws04-assessment-attempt-01',
          },
        },
      );
      assert.equal(attempt.response.status, 201);
      const attemptId = text(attempt.data ?? {}, 'attemptId');
      const attemptItems = await client.GET(
        '/api/v1/assessment-attempts/{attemptId}/items',
        { params: { path: { attemptId } } },
      );
      assert.equal(attemptItems.response.status, 200);
      assert.equal(attemptItems.data?.items.length, 1);
      assert.equal('scoringKey' in (attemptItems.data?.items[0] ?? {}), false);
      assert.deepEqual(attemptItems.data?.items[0]?.prompt, {
        text: 'Which detail supports the main claim?',
      });
      assert.equal(attemptItems.data?.items[0]?.responseRevision, 0);
      assert.equal(attemptItems.data?.items[0]?.response, null);
      const attemptItemId = text(attemptItems.data?.items[0] ?? {}, 'itemId');
      const assessmentResponse = await client.POST(
        '/api/v1/assessment-attempts/{attemptId}/items/{itemId}/responses',
        {
          params: { path: { attemptId, itemId: attemptItemId } },
          body: {
            expectedRevision: 0,
            response: { choice: 'evidence' },
            idempotencyKey: 'ws04-assessment-response-01',
          },
        },
      );
      assert.equal(assessmentResponse.response.status, 201);
      const answeredItems = await client.GET(
        '/api/v1/assessment-attempts/{attemptId}/items',
        { params: { path: { attemptId } } },
      );
      assert.equal(answeredItems.response.status, 200);
      assert.equal(answeredItems.data?.items[0]?.responseRevision, 1);
      assert.deepEqual(answeredItems.data?.items[0]?.response, {
        choice: 'evidence',
      });
      assert.equal('scoringKey' in (answeredItems.data?.items[0] ?? {}), false);
      const submittedAssessment = await client.POST(
        '/api/v1/assessment-attempts/{attemptId}/submit',
        { params: { path: { attemptId } } },
      );
      assert.equal(submittedAssessment.response.status, 200);
      const learnerScoringQueue = await client.GET(
        '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/responses',
        { params: { path: { scoringAssignmentId } } },
      );
      assert.equal(learnerScoringQueue.response.status, 200);
      assert.deepEqual(learnerScoringQueue.data, {
        items: [],
        nextCursor: null,
      });

      await signIn('teacher-a', IDS.harbor);
      const scoringQueue = await client.GET(
        '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/responses',
        { params: { path: { scoringAssignmentId } } },
      );
      assert.equal(scoringQueue.response.status, 200);
      assert.equal(scoringQueue.data?.items.length, 1);
      assert.deepEqual(scoringQueue.data?.items[0]?.scoringKey, {
        correctChoice: 'evidence',
      });
      assert.deepEqual(scoringQueue.data?.items[0]?.prompt, {
        text: 'Which detail supports the main claim?',
      });
      assert.deepEqual(scoringQueue.data?.items[0]?.response, {
        choice: 'evidence',
      });
      assert.equal(scoringQueue.data?.items[0]?.responseRevision, 1);
      const responseId = text(scoringQueue.data?.items[0] ?? {}, 'responseId');
      const score = await client.POST(
        '/api/v1/assessment-responses/{responseId}/scores',
        {
          params: { path: { responseId } },
          body: {
            scoringAssignmentId,
            expectedRevision: 0,
            points: '9',
            idempotencyKey: 'ws04-score-01',
          },
        },
      );
      assert.equal(score.response.status, 201);
      const result = await client.POST(
        '/api/v1/assessment-attempts/{attemptId}/results',
        {
          params: { path: { attemptId } },
          body: {
            expectedRevision: 0,
            idempotencyKey: 'ws04-result-01',
          },
        },
      );
      assert.equal(result.response.status, 201);
      const resultId = text(result.data ?? {}, 'resultId');
      const review = await client.POST(
        '/api/v1/assessment-results/{resultId}/reviews',
        {
          params: { path: { resultId } },
          body: {
            roleAssignmentId: 'd4000000-0000-4000-8000-000000000005',
            decision: 'accepted',
            reason: 'Verified assessed evidence.',
            idempotencyKey: 'ws04-review-01',
          },
        },
      );
      assert.equal(review.response.status, 201);
      const reviewId = text(review.data ?? {}, 'reviewId');
      const adopted = await client.POST(
        '/api/v1/assessment-results/{resultId}/adopt',
        {
          params: { path: { resultId } },
          body: {
            reviewId,
            expectedHead: 1,
            feedback: 'Nine of ten points.',
            idempotencyKey: 'ws04-adopt-01',
          },
        },
      );
      assert.equal(adopted.response.status, 200, JSON.stringify(adopted.error));
      const taken = await gradedWork();
      assert.equal(taken?.length, 1);
      assert.equal(taken?.[0]?.id, administrationId);
      assert.equal(taken?.[0]?.recordedCount, 1);
      const assessmentGradeRevisionId = text(adopted.data ?? {}, 'revisionId');
      const releasedAssessment = await client.POST(
        '/api/v1/grade-revisions/{revisionId}/release',
        { params: { path: { revisionId: assessmentGradeRevisionId } } },
      );
      assert.equal(releasedAssessment.response.status, 200);

      const persisted = psql(
        DATABASE,
        `SELECT
           (SELECT count(*) FROM learner_activity_events e
            JOIN learner_study_sessions s ON s.id=e.study_session_id
            WHERE s.id='${studyId}'),
           (SELECT count(*) FROM activity_completions
            WHERE class_enrollment_id='${IDS.enrollmentId}' AND activity_id='${activityId}'),
           (SELECT count(*) FROM submission_revisions sr
            JOIN submissions s ON s.id=sr.submission_id
            WHERE s.id IN ('${firstSubmissionId}','${submissionId}')),
           (SELECT count(*) FROM evaluation_revisions
            WHERE id='${correctedRevision}' AND released_at IS NOT NULL AND points=85),
           (SELECT count(*) FROM class_sessions WHERE class_id='${IDS.classId}'),
           (SELECT count(*) FROM credit_awards ca
            JOIN official_academic_grades g ON g.id=ca.grade_id
            JOIN class_enrollments ce ON ce.id=g.class_enrollment_id
             WHERE ce.class_id='${IDS.classId}'),
            (SELECT count(*) FROM assessment_result_score_pins
             WHERE result_id='${resultId}'),
            (SELECT count(*) FROM evaluation_revisions
             WHERE id='${assessmentGradeRevisionId}' AND assessment_result_id='${resultId}'
               AND assessment_attempt_id='${attemptId}' AND review_id='${reviewId}'
               AND released_at IS NOT NULL)`,
      )
        .trim()
        .split('|');
      assert.deepEqual(persisted, ['1', '1', '2', '1', '0', '0', '1', '1']);
    } finally {
      await app.close();
      await new Promise<void>((resolve, reject) => {
        jwks.close((error) => (error ? reject(error) : resolve()));
      });
    }
  },
);
