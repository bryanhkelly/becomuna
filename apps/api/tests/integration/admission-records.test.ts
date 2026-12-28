import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createR2Storage } from '../../src/modules/files/storage.js';

const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const supported = Boolean(
  adminUrl &&
  process.env['BECOMUNA_DISPOSABLE'] === '1' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname),
);
const schema = fileURLToPath(
  new URL('../../../../packages/database/schema/schema.sql', import.meta.url),
);
const PASSWORD = 'admission-records-test';

void test(
  'an application carries signed details and reviewed documents, staff enter an applicant, and an enrollment ends',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_admission_rec_' + randomBytes(6).toString('hex');
    const admin = new URL(adminUrl);
    admin.pathname = '/postgres';
    const database = new URL(admin);
    database.pathname = '/' + databaseName;
    const psql = (url: URL, sql: string) =>
      execFileSync(
        'psql',
        ['-v', 'ON_ERROR_STOP=1', '-X', '-qAt', '-d', url.toString()],
        { encoding: 'utf8', input: sql, stdio: ['pipe', 'pipe', 'pipe'] },
      ).trim();

    psql(admin, 'CREATE DATABASE ' + databaseName);
    let app: Awaited<ReturnType<typeof createApp>> | undefined;
    try {
      execFileSync(
        'psql',
        [
          '-v',
          'ON_ERROR_STOP=1',
          '-X',
          '-q',
          '-d',
          database.toString(),
          '-f',
          schema,
        ],
        { stdio: 'ignore' },
      );
      psql(
        database,
        `DO $$ BEGIN
           CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${PASSWORD}'
             NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
         EXCEPTION WHEN duplicate_object THEN
           ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
         END $$;
         GRANT becomuna_app TO becomuna_api_runtime;
         GRANT CONNECT ON DATABASE ${databaseName} TO becomuna_api_runtime;`,
      );
      const runtime = new URL(database);
      runtime.username = 'becomuna_api_runtime';
      runtime.password = PASSWORD;

      const bytes = Buffer.from('%PDF-1.7 fixture');
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      let verdict: 'clean' | 'infected' = 'clean';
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
            new Response(new Uint8Array(bytes), {
              headers: {
                'Content-Length': String(bytes.length),
                'Content-Type': 'application/pdf',
              },
            }),
          ),
      );
      const mailbox = new Map<string, string>();
      app = await createApp(
        loadConfig({
          NODE_ENV: 'test',
          HOST: '127.0.0.1',
          PORT: '3000',
          LOG_LEVEL: 'fatal',
          DATABASE_URL: runtime.toString(),
          DATABASE_NAME: databaseName,
          DB_POOL_MAX: '2',
        }),
        {
          fileStorage,
          fileScanner: {
            scan: (object) =>
              Promise.resolve({
                provider: 'fixture-scanner',
                reference: 'fixture-receipt',
                sha256: object.sha256,
                verdict,
              }),
          },
          accountEmail: {
            from: 'access@example.test',
            key: randomUUID(),
            provider: {
              send(message) {
                const code = message.text.match(/\b[0-9]{8}\b/)?.[0];
                if (code) mailbox.set(message.deliveryId, code);
                return Promise.resolve({ state: 'accepted' });
              },
            },
          },
        },
      );
      await app.listen({ host: '127.0.0.1', port: 0 });
      const bound = app.server.address();
      assert.ok(bound && typeof bound !== 'string');
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl: `http://127.0.0.1:${bound.port}`,
        accessToken: credentials.accessToken,
      });
      const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

      const codeFor = async (challengeId: string) => {
        await settle();
        return mailbox.get(challengeId) ?? '';
      };
      const as = (session: { credential?: string | null } | undefined) =>
        credentials.replace(session?.credential ?? '');

      const createSite = async (email: string, siteName: string) => {
        const sent = await client.POST('/api/v1/site-signups', {
          body: {
            email,
            givenName: 'Rosa',
            familyName: 'Registrar',
            siteName,
            timezone: 'America/New_York',
            siteKind: 'physical',
          },
        });
        const challengeId = sent.data?.challengeId ?? '';
        const created = await client.POST(
          '/api/v1/site-signups/{challengeId}/completion',
          {
            params: { path: { challengeId } },
            body: {
              email,
              code: await codeFor(challengeId),
              accessCode: 'School-Access-2026!',
            },
          },
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };
      const requestAccount = (email: string) =>
        client.POST('/api/v1/account-signups', {
          body: {
            email,
            givenName: 'Grace',
            familyName: 'Hopper',
            purpose: 'family',
          },
        });
      const completeAccount = (
        challengeId: string,
        email: string,
        code: string,
      ) =>
        client.POST('/api/v1/account-signups/{challengeId}/completion', {
          params: { path: { challengeId } },
          body: { email, code, accessCode: 'Family-Access-2026!' },
        });
      const createFamily = async (email: string) => {
        const challengeId =
          (await requestAccount(email)).data?.challengeId ?? '';
        const created = await completeAccount(
          challengeId,
          email,
          await codeFor(challengeId),
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };

      const school = await createSite('school@example.test', 'Harbor School');
      const other = await createSite('other@example.test', 'Other School');
      credentials.replace('');

      const family = await createFamily('family@example.test');
      const stranger = await createFamily('stranger@example.test');
      const { organizationId, operationId } = school.site;
      const [program, version, offering, offeringVersion, deploymentId] =
        Array.from({ length: 5 }, () => randomUUID()) as [
          string,
          string,
          string,
          string,
          string,
        ];
      psql(
        database,
        `INSERT INTO programs(id,publisher_id,title,status) VALUES('${program}','${organizationId}','Program','active');
         INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES('${version}','${program}',1,'Fixture','{}','published');
         INSERT INTO offerings(id,program_id,title,status) VALUES('${offering}','${program}','Offering','available');
         INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES('${offeringVersion}','${offering}','${version}',1,'{}','published');
         INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES('${deploymentId}','${operationId}','${offeringVersion}','Grade 4','active');
         SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('fixture_registrar','Registrar'),'write_enrollment');
         INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT gen_random_uuid(),'${school.personId}',becomuna_auth.ensure_role('fixture_registrar','Registrar'),e.id,now()-interval '1 day'
           FROM entity_refs e WHERE e.operation_id='${operationId}' AND e.kind='operation';`,
      );
      const birth = new Date();
      birth.setUTCFullYear(birth.getUTCFullYear() - 9);
      const birthDate = birth.toISOString().slice(0, 10);

      as(family);
      const child = await client.PUT('/api/v1/me/children/{declarationId}', {
        params: { path: { declarationId: randomUUID() } },
        body: {
          givenName: 'Lena',
          familyName: 'Hopper',
          birthDate,
          relationship: 'parent',
        },
      });
      const personId = child.data?.personId ?? '';
      const draft = await client.POST('/api/v1/application-drafts', {
        body: { deploymentId, personId, idempotencyKey: 'lena-application' },
      });
      const applicationId = draft.data?.applicationId ?? '';
      const path = { applicationId };
      // No registration window is open: only someone who applied reads the program.
      const readProgram = () =>
        client.GET('/api/v1/deployments/{deploymentId}', {
          params: { path: { deploymentId } },
        });
      assert.equal((await readProgram()).response.status, 200);

      // Details: saved while a draft, signed once complete, and any change
      // removes the signature.
      const read = () =>
        client.GET('/api/v1/applications/{applicationId}/details', {
          params: { path },
        });
      const answers = {
        yearLevel: 'Grade 4',
        previousSchool: null,
        homeAddress: '1 Harbor Street',
        contactPhone: '555 0100',
        emergencyName: 'Alan Hopper',
        emergencyPhone: '555 0101',
        message: null,
      };
      const save = (
        expectedRevision: number,
        signedName: string | null,
        change: Partial<typeof answers> | { homeAddress: null } = {},
      ) =>
        client.PUT('/api/v1/applications/{applicationId}/details', {
          params: { path },
          body: { expectedRevision, ...answers, ...change, signedName },
        });
      const empty = await read();
      assert.equal(empty.data?.revision, 0);
      assert.equal(empty.data?.editable, true);
      assert.equal(empty.data?.maySign, true);
      assert.equal(
        (await save(0, 'Grace Hopper', { homeAddress: null })).response.status,
        422,
      );
      const signed = await save(0, 'Grace Hopper');
      assert.equal(signed.response.status, 200, JSON.stringify(signed.error));
      assert.ok(signed.data?.signedAt);
      assert.deepEqual((await save(0, 'Grace Hopper')).data, signed.data);
      assert.equal(
        (await save(0, null, { yearLevel: 'Grade 5' })).response.status,
        409,
      );
      assert.equal((await save(1, null)).data?.signedAt, null);
      assert.equal((await read()).data?.signedName, null);

      // Staff fill in answers from a paper form; only the family signs.
      as(school);
      assert.equal((await save(2, 'Rosa Registrar')).response.status, 422);
      assert.equal(
        (await save(2, null, { yearLevel: 'Grade 5' })).data?.revision,
        3,
      );
      for (const outsider of [stranger, other]) {
        as(outsider);
        assert.equal((await read()).response.status, 404);
        assert.equal((await save(3, null)).response.status, 404);
      }
      as(family);
      assert.ok((await save(3, 'Grace Hopper')).data?.signedAt);

      // Documents: listed only once the stored file is verified and clean.
      const list = () =>
        client.GET('/api/v1/applications/{applicationId}/documents', {
          params: { path },
        });
      const reserve = (idempotencyKey: string) =>
        client.POST('/api/v1/applications/{applicationId}/documents/uploads', {
          params: { path },
          body: {
            idempotencyKey,
            kind: 'proof_of_age',
            fileName: 'Birth certificate.pdf',
            contentType: 'application/pdf',
            size: bytes.length,
            sha256,
          },
        });
      const document = (documentId: string) => ({
        params: { path: { applicationId, documentId } },
      });
      const finish = (documentId: string) =>
        client.POST(
          '/api/v1/applications/{applicationId}/documents/{documentId}/finish',
          document(documentId),
        );
      const open = (documentId: string) =>
        client.GET(
          '/api/v1/applications/{applicationId}/documents/{documentId}/file',
          document(documentId),
        );
      const remove = (documentId: string) =>
        client.POST(
          '/api/v1/applications/{applicationId}/documents/{documentId}/removal',
          document(documentId),
        );
      const review = (
        documentId: string,
        state: 'accepted' | 'rejected',
        note: string | null,
      ) =>
        client.PUT(
          '/api/v1/applications/{applicationId}/documents/{documentId}/review',
          { ...document(documentId), body: { state, note } },
        );
      const reserved = await reserve('birth-certificate');
      assert.equal(
        reserved.response.status,
        200,
        JSON.stringify(reserved.error),
      );
      assert.ok(reserved.data?.upload?.url);
      const documentId = reserved.data?.uploadId ?? '';
      assert.equal(
        (await reserve('birth-certificate')).data?.uploadId,
        documentId,
      );
      assert.deepEqual((await list()).data?.items, []);
      assert.equal((await open(documentId)).response.status, 404);
      verdict = 'infected';
      assert.equal((await finish(documentId)).response.status, 422);
      assert.deepEqual((await list()).data?.items, []);
      verdict = 'clean';
      const finished = await finish(documentId);
      assert.equal(
        finished.response.status,
        200,
        JSON.stringify(finished.error),
      );
      assert.equal((await finish(documentId)).response.status, 200);
      assert.equal((await list()).data?.items[0]?.reviewState, 'pending');
      assert.ok((await open(documentId)).data?.url);
      // The family does not review its own document.
      assert.equal(
        (await review(documentId, 'accepted', null)).response.status,
        404,
      );
      assert.throws(() =>
        psql(
          database,
          `UPDATE file_upload_intents SET activated_asset_id=id WHERE id='${documentId}'`,
        ),
      );
      for (const outsider of [stranger, other]) {
        as(outsider);
        assert.equal((await list()).response.status, 404);
        assert.equal((await open(documentId)).response.status, 404);
        assert.equal((await reserve('their-attempt')).response.status, 404);
        assert.equal((await remove(documentId)).response.status, 404);
        assert.equal(
          (await review(documentId, 'accepted', null)).response.status,
          404,
        );
      }
      as(school);
      assert.ok((await open(documentId)).data?.url);
      assert.equal((await finish(documentId)).response.status, 404);
      assert.equal(
        (await review(documentId, 'rejected', null)).response.status,
        422,
      );
      await review(documentId, 'rejected', 'The page is cut off.');
      as(family);
      assert.equal(
        (await list()).data?.items[0]?.reviewNote,
        'The page is cut off.',
      );
      assert.equal((await remove(documentId)).response.status, 200);
      assert.equal((await remove(documentId)).response.status, 200);
      assert.deepEqual((await list()).data?.items, []);
      const second = (await reserve('second-copy')).data?.uploadId ?? '';
      await finish(second);
      as(school);
      assert.equal(
        (await review(second, 'accepted', null)).data?.reviewState,
        'accepted',
      );
      as(family);
      assert.equal((await remove(second)).response.status, 422);

      // Once submitted, the answers are fixed.
      const submitted = await client.POST(
        '/api/v1/applications/{applicationId}/submission',
        { params: { path } },
      );
      assert.equal(submitted.data?.state, 'submitted');
      assert.equal((await read()).data?.editable, false);
      assert.equal((await save(4, null)).response.status, 422);

      // Staff enter an applicant with no account. The same person again is
      // refused, as is anyone without enrollment authority there.
      const enter = (idempotencyKey: string, givenName = 'Ada') =>
        client.POST('/api/v1/operations/{operationId}/applicants', {
          headers: { 'x-becomuna-operation': operationId },
          params: { path: { operationId } },
          body: {
            deploymentId,
            givenName,
            familyName: 'Walk-in',
            birthDate,
            idempotencyKey,
          },
        });
      assert.notEqual((await enter('family-attempt')).response.status, 200);
      as(other);
      assert.notEqual((await enter('other-attempt')).response.status, 200);
      as(school);
      const entered = await enter('ada-walk-in');
      assert.equal(entered.response.status, 200, JSON.stringify(entered.error));
      assert.equal(entered.data?.state, 'draft');
      assert.deepEqual((await enter('ada-walk-in')).data, entered.data);
      assert.equal((await enter('ada-walk-in', 'Eva')).response.status, 409);
      assert.equal((await enter('ada-again')).response.status, 409);

      // Leaving the program ends every place and offers the seat on.
      const [enrollmentId, classId, placeId, windowId, waitlistId] = Array.from(
        { length: 5 },
        () => randomUUID(),
      ) as [string, string, string, string, string];
      psql(
        database,
        `INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES('${enrollmentId}','${personId}','${deploymentId}','active',now()-interval '1 day');
         INSERT INTO classes(id,deployment_id,title,delivery_mode,capacity,state) VALUES('${classId}','${deploymentId}','Mathematics','onsite',1,'active');
         INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES('${placeId}','${classId}','${enrollmentId}','${personId}','active','noncredit',now()-interval '1 day','${deploymentId}','${operationId}');
         INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,capacity,audience,eligibility,state) VALUES('${windowId}','${deploymentId}','${classId}',now()-interval '1 day',1,'open','{}','open');
         INSERT INTO waitlist_entries(id,window_id,person_id,state,queued_at) VALUES('${waitlistId}','${windowId}','${stranger.personId}','waiting',now());`,
      );
      const exit = (
        kind: 'withdrawn' | 'transferred',
        destination: string | null,
        idempotencyKey = 'lena-leaves',
      ) =>
        client.POST('/api/v1/enrollments/{enrollmentId}/exit', {
          params: { path: { enrollmentId } },
          body: {
            kind,
            reason: 'The family is moving.',
            destination,
            idempotencyKey,
          },
        });
      assert.equal((await exit('transferred', null)).response.status, 422);
      for (const outsider of [family, other]) {
        as(outsider);
        assert.equal(
          (await exit('transferred', 'Bay School')).response.status,
          404,
        );
      }
      as(school);
      const left = await exit('transferred', 'Bay School');
      assert.equal(left.response.status, 200, JSON.stringify(left.error));
      assert.equal(left.data?.classesEnded, 1);
      assert.deepEqual(
        (await exit('transferred', 'Bay School')).data,
        left.data,
      );
      const readExit = () =>
        client.GET('/api/v1/enrollments/{enrollmentId}/exit', {
          params: { path: { enrollmentId } },
        });
      assert.equal((await readExit()).data?.reason, 'The family is moving.');
      as(family);
      assert.equal((await readExit()).response.status, 404);
      as(school);
      assert.equal(
        (await exit('withdrawn', null, 'another-exit')).response.status,
        409,
      );
      assert.equal(
        psql(
          database,
          `SELECT e.state||':'||ce.state||':'||w.state||':'||r.state
             FROM enrollments e JOIN class_enrollments ce ON ce.enrollment_id=e.id,
                  waitlist_entries w JOIN seat_reservations r ON r.waitlist_id=w.id
            WHERE e.id='${enrollmentId}'`,
        ),
        'transferred:withdrawn:offered:held',
      );

      for (const table of [
        'application_details',
        'application_documents',
        'enrollment_exits',
      ])
        assert.throws(() =>
          psql(
            runtime,
            `BEGIN; SET LOCAL ROLE becomuna_app; SELECT count(*) FROM ${table}; COMMIT;`,
          ),
        );
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
