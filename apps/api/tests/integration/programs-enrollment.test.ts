import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import {
  becomunaError,
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createR2Storage } from '../../src/modules/files/storage.js';

const DATABASE = 'becomuna_test_ws02';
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

const HARBOR_ORG = 'f1000000-0000-4000-8000-000000000001';
const FIELDS_ORG = 'f1000000-0000-4000-8000-000000000002';
const HARBOR = 'f1000000-0000-4000-8000-000000000006';
const FIELDS = 'f1000000-0000-4000-8000-000000000007';
const HARBOR_AUTHORIZATION = 'f1000000-0000-4000-8000-0000000000fe';
const FIELDS_AUTHORIZATION = 'f1000000-0000-4000-8000-0000000000ff';
const UNA = 'f1000000-0000-4000-8000-00000000002a';
const MILO_PROFILE = 'f1000000-0000-4000-8000-000000000101';
const ASSET_DIGEST = 'ab'.repeat(32);
const HARBOR_DEPLOYMENT = 'f1000000-0000-4000-8000-000000000010';
const ADA = 'f1000000-0000-4000-8000-000000000020';
const UMA = 'f1000000-0000-4000-8000-000000000027';
const FERN = 'f1000000-0000-4000-8000-000000000025';
const MILO = 'f1000000-0000-4000-8000-000000000023';
const WRITING = 'f1000000-0000-4000-8000-000000000030';
const ADA_WRITING = 'f1000000-0000-4000-8000-000000000035';
const FIELDS_CLASS = 'f1000000-0000-4000-8000-000000000032';

function assertDisposable(name: string): void {
  if (
    name === 'becomuna_v1' ||
    name === 'becomuna_dev' ||
    name === 'becomuna_integration' ||
    !name.startsWith('becomuna_test_')
  ) {
    throw new Error(`Refusing to use database ${name}.`);
  }
  if (process.env['BECOMUNA_DISPOSABLE'] !== '1') {
    throw new Error('BECOMUNA_DISPOSABLE=1 is required.');
  }
}

function psql(database: string, sql: string): string {
  if (database !== 'postgres') {
    assertDisposable(database);
  }
  const prefix = ['-v', 'ON_ERROR_STOP=1', '-X', '-At', '-c', sql];
  if (process.env['BECOMUNA_ADMIN_URL']) {
    const url = new URL(process.env['BECOMUNA_ADMIN_URL']);
    url.pathname = `/${database}`;
    return execFileSync('psql', ['-d', url.toString(), ...prefix], {
      encoding: 'utf8',
    }).replaceAll('\r\n', '\n');
  }
  return execFileSync(
    'sudo',
    ['-u', 'postgres', 'psql', '-d', database, ...prefix],
    { encoding: 'utf8' },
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
  const migrationUrl = process.env['BECOMUNA_ADMIN_URL']
    ? new URL(process.env['BECOMUNA_ADMIN_URL'])
    : new URL(`postgresql:///${DATABASE}`);
  migrationUrl.pathname = `/${DATABASE}`;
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
  const seed = fileURLToPath(
    new URL(
      '../../../../packages/database/schema/fixtures/api_foundation_seed.sql',
      import.meta.url,
    ),
  );
  execFileSync(
    process.env['BECOMUNA_ADMIN_URL'] ? 'psql' : 'sudo',
    process.env['BECOMUNA_ADMIN_URL']
      ? [
          '-v',
          'ON_ERROR_STOP=1',
          '-d',
          (() => {
            const url = new URL(process.env['BECOMUNA_ADMIN_URL'] ?? '');
            url.pathname = `/${DATABASE}`;
            return url.toString();
          })(),
          '-f',
          seed,
        ]
      : [
          '-u',
          'postgres',
          'psql',
          '-v',
          'ON_ERROR_STOP=1',
          '-d',
          DATABASE,
          '-f',
          seed,
        ],
    { encoding: 'utf8' },
  );
}

function read(sql: string): string {
  return psql(DATABASE, sql).trim();
}

function prop(value: unknown, key: string): string | number | boolean | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const item = (value as { [key: string]: unknown })[key];
  if (
    typeof item === 'string' ||
    typeof item === 'number' ||
    typeof item === 'boolean'
  ) {
    return item;
  }
  return null;
}

function text(
  data: { [key: string]: unknown } | undefined,
  key: string,
): string {
  const value = data?.[key];
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }
  throw new Error(`Expected ${key} on ${JSON.stringify(data)}`);
}

if (
  process.env['CI'] === 'true' &&
  process.env['BECOMUNA_DISPOSABLE'] !== '1'
) {
  throw new Error('CI must run the disposable API integration suite.');
}

void test(
  'WS-02 programs, curriculum, deployment, and enrollment journeys',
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
    const jwksPort = await new Promise<number>((resolve) => {
      jwks.listen(0, '127.0.0.1', () => {
        const address = jwks.address();
        if (!address || typeof address === 'string') {
          throw new Error('JWKS did not bind.');
        }
        resolve(address.port);
      });
    });
    const curriculumBytes = Buffer.from('PLAT-03 curriculum workshop guide');
    const curriculumDigest = createHash('sha256')
      .update(curriculumBytes)
      .digest('hex');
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
          new Response(new Uint8Array(curriculumBytes), {
            headers: {
              'Content-Length': String(curriculumBytes.length),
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
        DB_POOL_MAX: '4',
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
              reference: 'fixture-curriculum-receipt',
              sha256: object.sha256,
              verdict: 'clean',
            }),
        },
      },
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
    const bound = app.server.address();
    if (!bound || typeof bound === 'string') {
      throw new Error('API did not bind a TCP port.');
    }
    const credentials = credentialStore();
    const client = createBecomunaClient({
      baseUrl: `http://127.0.0.1:${bound.port}`,
      accessToken: credentials.accessToken,
    });
    const sign = (subject: string) =>
      new SignJWT({ sub: subject })
        .setProtectedHeader({ alg: 'RS256', kid: 'foundation-test' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);
    const signIn = async (subject: string) => {
      const created = await client.POST('/api/v1/auth/sessions', {
        body: { idToken: await sign(subject) },
      });
      assert.equal(created.response.status, 201);
      credentials.replace(created.data?.credential ?? '');
    };
    const starts = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const ends = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    try {
      await signIn('staff-a');
      const hidden = await client.POST('/api/v1/offerings/publications', {
        body: {
          operationId: FIELDS,
          programTitle: 'Hidden cross-tenant program',
          offeringTitle: 'Hidden offering',
          description: 'Must not publish.',
          revision: 1,
          creditEligible: false,
          idempotencyKey: 'ws02-hidden-publish',
        },
      });
      assert.equal(hidden.response.status, 404);
      assert.equal(becomunaError(hidden.error)?.code, 'not_found');
      assert.equal(
        read(
          `SELECT count(*) FROM programs WHERE title = 'Hidden cross-tenant program'`,
        ),
        '0',
      );

      const publishedOffering = await client.POST(
        '/api/v1/offerings/publications',
        {
          body: {
            operationId: HARBOR,
            programTitle: 'AI digital skills',
            offeringTitle: 'Four-session workshop',
            description: 'Noncredit community workshop.',
            revision: 1,
            creditEligible: false,
            idempotencyKey: 'ws02-workshop-publish',
          },
        },
      );
      assert.equal(publishedOffering.response.status, 200);
      assert.equal(prop(publishedOffering.data, 'registrationOpen'), false);
      assert.equal(prop(publishedOffering.data, 'creditEligible'), false);
      assert.equal(prop(publishedOffering.data, 'versionState'), 'published');
      const offeringVersionId = text(
        publishedOffering.data,
        'offeringVersionId',
      );
      // Another offering joins the same program as its next revision.
      const second = {
        operationId: HARBOR,
        programId: text(publishedOffering.data, 'programId'),
        programTitle: 'AI digital skills',
        offeringTitle: 'Evening workshop',
        description: 'Noncredit community workshop, evenings.',
        revision: 2,
        creditEligible: false,
      };
      const added = await client.POST('/api/v1/offerings/publications', {
        body: { ...second, idempotencyKey: 'ws02-workshop-second' },
      });
      assert.equal(added.response.status, 200);
      assert.equal(text(added.data, 'programId'), second.programId);
      assert.notEqual(
        text(added.data, 'offeringVersionId'),
        text(publishedOffering.data, 'offeringVersionId'),
      );
      const replay = await client.POST('/api/v1/offerings/publications', {
        body: {
          operationId: HARBOR,
          programTitle: 'AI digital skills',
          offeringTitle: 'Four-session workshop',
          description: 'Noncredit community workshop.',
          revision: 1,
          creditEligible: false,
          idempotencyKey: 'ws02-workshop-publish',
        },
      });
      assert.equal(text(replay.data, 'offeringVersionId'), offeringVersionId);
      const conflict = await client.POST('/api/v1/offerings/publications', {
        body: {
          operationId: HARBOR,
          programTitle: 'AI digital skills changed',
          offeringTitle: 'Four-session workshop',
          description: 'Noncredit community workshop.',
          revision: 1,
          creditEligible: false,
          idempotencyKey: 'ws02-workshop-publish',
        },
      });
      assert.equal(conflict.response.status, 409);
      assert.equal(
        read(
          `SELECT title FROM programs WHERE title LIKE 'AI digital skills%'`,
        ),
        'AI digital skills',
      );

      const deployed = await client.POST('/api/v1/deployments', {
        body: {
          operationId: HARBOR,
          offeringVersionId,
          authorizationId: HARBOR_AUTHORIZATION,
          name: 'Harbor AI workshop',
          startsAt: starts,
          endsAt: ends,
          idempotencyKey: 'ws02-workshop-deploy',
        },
      });
      assert.equal(deployed.response.status, 200);
      assert.equal(prop(deployed.data, 'authorizationState'), 'approved');
      const deploymentId = text(deployed.data, 'deploymentId');
      const placed = await client.POST('/api/v1/classes', {
        body: {
          deploymentId,
          title: 'AI workshop',
          deliveryMode: 'facilitated',
          capacity: 12,
          startsAt: starts,
          endsAt: ends,
          sessionCount: 4,
          idempotencyKey: 'ws02-workshop-class',
        },
      });
      assert.equal(placed.response.status, 200);
      assert.equal(prop(placed.data, 'sessionCount'), 4);
      const classId = text(placed.data, 'classId');
      const detail = await client.GET('/api/v1/deployments/{deploymentId}', {
        params: { path: { deploymentId } },
      });
      assert.equal(detail.response.status, 200);
      assert.equal(prop(detail.data, 'timezone'), 'America/Los_Angeles');
      assert.equal(prop(detail.data, 'offeringVersionId'), offeringVersionId);
      const registration = await client.POST(
        '/api/v1/classes/{classId}/registration',
        {
          params: { path: { classId } },
          body: {
            open: true,
            audience: 'open',
            idempotencyKey: 'ws02-workshop-open',
          },
        },
      );
      assert.equal(prop(registration.data, 'state'), 'open');
      assert.equal(prop(registration.data, 'offeringStatus'), 'available');

      await signIn('outsider');
      const applicationDraft = await client.POST('/api/v1/application-drafts', {
        body: {
          deploymentId,
          personId: UMA,
          idempotencyKey: 'ws02-uma-application',
        },
      });
      assert.equal(applicationDraft.response.status, 200);
      assert.equal(text(applicationDraft.data, 'state'), 'draft');
      const applicationId = text(applicationDraft.data, 'applicationId');
      const application = await client.POST('/api/v1/applications', {
        body: {
          deploymentId,
          personId: UMA,
          idempotencyKey: 'ws02-uma-application',
        },
      });
      assert.equal(application.response.status, 200);
      assert.equal(text(application.data, 'state'), 'submitted');
      assert.equal(text(application.data, 'applicationId'), applicationId);
      const applicationDetail = await client.GET(
        '/api/v1/applications/{applicationId}',
        { params: { path: { applicationId } } },
      );
      assert.equal(applicationDetail.response.status, 200);
      assert.equal(text(applicationDetail.data, 'state'), 'submitted');
      const submittedHistory = await client.GET(
        '/api/v1/deployments/{deploymentId}/applications/people/{personId}',
        { params: { path: { deploymentId, personId: UMA } } },
      );
      assert.equal(submittedHistory.response.status, 200);
      assert.equal(submittedHistory.data?.items.length, 1);
      assert.equal(
        submittedHistory.data?.items[0]?.applicationId,
        applicationId,
      );
      assert.equal(submittedHistory.data?.items[0]?.state, 'submitted');
      assert.equal(submittedHistory.data?.items[0]?.offerId, null);
      // Applications across opportunities, named for the applicant.
      const myApplications = await client.GET('/api/v1/me/applications');
      assert.equal(myApplications.response.status, 200);
      const mine = myApplications.data?.items.find(
        (item) => item.applicationId === applicationId,
      );
      assert.ok(mine, 'applicant reads the application across opportunities');
      assert.equal(mine.state, 'submitted');
      assert.ok(mine.deploymentName);
      assert.equal(Object.hasOwn(mine, 'decisionReason'), false);
      assert.ok(
        Number(
          read(
            `SELECT count(*) FROM notifications WHERE payload->>'event' = 'admission.application.submitted' AND payload->>'applicationId' = '${applicationId}'`,
          ),
        ) > 0,
        'enrollment staff are told about a submitted application',
      );
      const deniedSingle = await client.GET(
        '/api/v1/operations/{operationId}/applications/{applicationId}',
        { params: { path: { operationId: HARBOR, applicationId } } },
      );
      assert.equal(deniedSingle.response.status, 404);
      const deniedQueue = await client.GET(
        '/api/v1/operations/{operationId}/applications',
        { params: { path: { operationId: HARBOR } } },
      );
      assert.equal(deniedQueue.response.status, 404);
      const enrolledAt = (organizationId: string, cursor?: string) =>
        client.GET('/api/v1/organizations/{organizationId}/class-enrollments', {
          params: {
            path: { organizationId },
            query: { limit: 1, ...(cursor ? { cursor } : {}) },
          },
        });
      const deniedEnrollments = await enrolledAt(HARBOR_ORG);
      assert.equal(deniedEnrollments.response.status, 404);
      await signIn('staff-a');
      // Staff read every class enrollment of their operation by name.
      const listed: string[] = [];
      let after: string | undefined;
      do {
        const enrolled = await enrolledAt(HARBOR_ORG, after);
        assert.equal(enrolled.response.status, 200);
        for (const item of enrolled.data?.items ?? []) {
          assert.ok(item.learnerName && item.classTitle && item.deploymentName);
          listed.push(item.classEnrollmentId);
        }
        after = enrolled.data?.nextCursor ?? undefined;
      } while (after);
      assert.ok(listed.includes(ADA_WRITING));
      assert.equal(
        String(new Set(listed).size),
        read(
          `SELECT count(*) FROM class_enrollments WHERE operation_id = '${HARBOR}'`,
        ),
      );
      const fieldsEnrollments = await enrolledAt(FIELDS_ORG);
      assert.equal(fieldsEnrollments.response.status, 404);
      const submittedQueue = await client.GET(
        '/api/v1/operations/{operationId}/applications',
        {
          params: {
            path: { operationId: HARBOR },
            query: { deploymentId },
          },
        },
      );
      assert.equal(submittedQueue.response.status, 200);
      assert.equal(submittedQueue.data?.items.length, 1);
      assert.equal(submittedQueue.data?.items[0]?.applicationId, applicationId);
      assert.equal(submittedQueue.data?.items[0]?.personId, UMA);
      const singleApplication = await client.GET(
        '/api/v1/operations/{operationId}/applications/{applicationId}',
        { params: { path: { operationId: HARBOR, applicationId } } },
      );
      assert.equal(singleApplication.response.status, 200);
      assert.equal(singleApplication.data?.applicationId, applicationId);
      assert.equal(singleApplication.data?.personId, UMA);
      const applicationReview = await client.POST(
        '/api/v1/applications/{applicationId}/reviews',
        { params: { path: { applicationId } } },
      );
      assert.equal(applicationReview.response.status, 200);
      assert.equal(text(applicationReview.data, 'state'), 'under_review');
      const decision = await client.POST(
        '/api/v1/applications/{applicationId}/decisions',
        {
          params: { path: { applicationId } },
          body: {
            decision: 'admit',
            reason: 'Eligible community learner.',
            idempotencyKey: 'ws02-uma-admit',
          },
        },
      );
      assert.equal(prop(decision.data, 'decision'), 'admit');
      const offerId = text(decision.data, 'offerId');
      assert.equal(
        read(
          `SELECT count(*) FROM notifications WHERE person_id = '${UMA}' AND payload->>'event' = 'admission.decided' AND payload->>'applicationId' = '${applicationId}'`,
        ),
        '1',
        'the applicant is told about the decision',
      );
      const decidedQueue = await client.GET(
        '/api/v1/operations/{operationId}/applications',
        {
          params: {
            path: { operationId: HARBOR },
            query: { deploymentId },
          },
        },
      );
      assert.equal(decidedQueue.response.status, 200);
      assert.equal(decidedQueue.data?.items[0]?.decision, 'admit');
      assert.equal(
        decidedQueue.data?.items[0]?.decisionReason,
        'Eligible community learner.',
      );
      await signIn('outsider');
      const decidedHistory = await client.GET(
        '/api/v1/deployments/{deploymentId}/applications/people/{personId}',
        { params: { path: { deploymentId, personId: UMA } } },
      );
      assert.equal(decidedHistory.response.status, 200);
      const admission = decidedHistory.data?.items[0];
      assert.ok(admission);
      assert.equal(admission.decision, 'admit');
      assert.equal(admission.offerId, offerId);
      assert.equal(Object.hasOwn(admission, 'decisionReason'), false);
      const accepted = await client.POST(
        '/api/v1/admission-offers/{offerId}/responses',
        {
          params: { path: { offerId } },
          body: { response: 'accept' },
        },
      );
      assert.equal(accepted.response.status, 200);
      const acceptedDetail = await client.GET(
        '/api/v1/applications/{applicationId}',
        { params: { path: { applicationId } } },
      );
      assert.equal(acceptedDetail.response.status, 200);
      assert.equal(text(acceptedDetail.data, 'offerId'), offerId);
      assert.equal(text(acceptedDetail.data, 'offerState'), 'accepted');
      // Staff who may represent FERN withdraw an unsubmitted application.
      await signIn('finance-a');
      const withdrawDraft = await client.POST('/api/v1/application-drafts', {
        body: {
          deploymentId,
          personId: FERN,
          idempotencyKey: 'ws02-fern-withdraw-draft',
        },
      });
      assert.equal(withdrawDraft.response.status, 200);
      const withdrawApplicationId = text(withdrawDraft.data, 'applicationId');
      // A draft is submitted by its own id, whatever key created it.
      const resubmitted = await client.POST(
        '/api/v1/applications/{applicationId}/submission',
        { params: { path: { applicationId: withdrawApplicationId } } },
      );
      assert.equal(resubmitted.response.status, 200);
      assert.equal(text(resubmitted.data, 'state'), 'submitted');
      assert.equal(
        text(resubmitted.data, 'applicationId'),
        withdrawApplicationId,
      );
      const applicationWithdrawn = await client.POST(
        '/api/v1/applications/{applicationId}/withdrawal',
        { params: { path: { applicationId: withdrawApplicationId } } },
      );
      assert.equal(applicationWithdrawn.response.status, 200);
      assert.equal(text(applicationWithdrawn.data, 'state'), 'withdrawn');
      await signIn('learner-b');
      const unrelatedHistory = await client.GET(
        '/api/v1/deployments/{deploymentId}/applications/people/{personId}',
        { params: { path: { deploymentId, personId: UMA } } },
      );
      assert.equal(unrelatedHistory.response.status, 200);
      assert.deepEqual(unrelatedHistory.data?.items, []);
      const unrelatedMine = await client.GET('/api/v1/me/applications');
      assert.equal(unrelatedMine.response.status, 200);
      assert.equal(
        unrelatedMine.data?.items.some(
          (item) => item.applicationId === applicationId,
        ),
        false,
        'an unrelated person does not read the application',
      );
      await signIn('staff-a');
      const enrolled = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: UMA,
          classId,
          creditMode: 'noncredit',
          admissionOfferId: offerId,
          idempotencyKey: 'ws02-uma-enroll',
        },
      });
      assert.equal(enrolled.response.status, 200, 'WS02-01 noncredit workshop');
      assert.equal(prop(enrolled.data, 'creditMode'), 'noncredit');
      const umaEnrollment = text(enrolled.data, 'classEnrollmentId');
      assert.equal(
        read(
          `SELECT credit_mode || ':' || state FROM class_enrollments WHERE id = '${umaEnrollment}'`,
        ),
        'noncredit:active',
      );
      assert.equal(
        read(
          `SELECT count(*) FROM class_sessions WHERE class_id = '${classId}'`,
        ),
        '4',
      );
      await signIn('guardian-a');
      const dependentApplication = await client.POST('/api/v1/applications', {
        body: {
          deploymentId,
          personId: UNA,
          idempotencyKey: 'ws02-una-application',
        },
      });
      assert.equal(dependentApplication.response.status, 200);
      const dependentHistory = await client.GET(
        '/api/v1/deployments/{deploymentId}/applications/people/{personId}',
        { params: { path: { deploymentId, personId: UNA } } },
      );
      assert.equal(dependentHistory.response.status, 200);
      assert.equal(
        dependentHistory.data?.items[0]?.applicationId,
        text(dependentApplication.data, 'applicationId'),
      );
      const unrelatedGuardianHistory = await client.GET(
        '/api/v1/deployments/{deploymentId}/applications/people/{personId}',
        { params: { path: { deploymentId, personId: UMA } } },
      );
      assert.equal(unrelatedGuardianHistory.response.status, 200);
      assert.deepEqual(unrelatedGuardianHistory.data?.items, []);
      await signIn('staff-a');
      const dependentDecision = await client.POST(
        '/api/v1/applications/{applicationId}/decisions',
        {
          params: {
            path: {
              applicationId: text(dependentApplication.data, 'applicationId'),
            },
          },
          body: {
            decision: 'admit',
            reason: 'Guardian applicant.',
            idempotencyKey: 'ws02-una-admit',
          },
        },
      );
      await signIn('guardian-a');
      const dependentEnrollment = await client.POST(
        '/api/v1/class-enrollments',
        {
          body: {
            personId: UNA,
            classId,
            creditMode: 'noncredit',
            admissionOfferId: text(dependentDecision.data, 'offerId'),
            idempotencyKey: 'ws02-una-enroll',
          },
        },
      );
      assert.equal(dependentEnrollment.response.status, 200);
      assert.equal(
        read(
          `SELECT person_id || ':' || credit_mode FROM class_enrollments WHERE id = '${text(dependentEnrollment.data, 'classEnrollmentId')}'`,
        ),
        `${UNA}:noncredit`,
      );
      const familyRegistration = await client.GET(
        '/api/v1/classes/{classId}/registration/people/{personId}',
        { params: { path: { classId, personId: UNA } } },
      );
      assert.equal(familyRegistration.response.status, 200);
      assert.ok(
        familyRegistration.data?.enrollmentPlacements.some(
          (item) =>
            item.classEnrollmentId ===
              text(dependentEnrollment.data, 'classEnrollmentId') &&
            item.state === 'active',
        ),
      );
      const unrelatedRegistration = await client.GET(
        '/api/v1/classes/{classId}/registration/people/{personId}',
        { params: { path: { classId, personId: UMA } } },
      );
      assert.equal(unrelatedRegistration.response.status, 404);
      await signIn('staff-a');
      const creditDenied = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: UMA,
          classId,
          creditMode: 'credit',
          idempotencyKey: 'ws02-uma-credit',
        },
      });
      assert.equal(creditDenied.response.status, 422);
      assert.equal(
        becomunaError(creditDenied.error)?.code,
        'invalid_precondition',
      );
      assert.equal(
        read(
          `SELECT count(*) FROM class_enrollments WHERE person_id = '${UMA}' AND class_id = '${classId}' AND credit_mode = 'credit'`,
        ),
        '0',
      );

      await signIn('teacher-b');
      const formal = await client.POST('/api/v1/offerings/publications', {
        body: {
          operationId: FIELDS,
          programTitle: 'Fields composition',
          offeringTitle: 'Formal credit composition',
          description: 'School credit offering.',
          revision: 1,
          creditEligible: true,
          idempotencyKey: 'ws02-formal-publish',
        },
      });
      const formalVersion = text(formal.data, 'offeringVersionId');
      // Another organization's program cannot gain an offering.
      const elsewhere = await client.POST('/api/v1/offerings/publications', {
        body: {
          ...second,
          operationId: FIELDS,
          idempotencyKey: 'ws02-workshop-foreign',
        },
      });
      assert.equal(elsewhere.response.status, 409);
      const formalDeployment = await client.POST('/api/v1/deployments', {
        body: {
          operationId: FIELDS,
          offeringVersionId: formalVersion,
          authorizationId: FIELDS_AUTHORIZATION,
          name: 'Fields credit term',
          startsAt: starts,
          endsAt: ends,
          idempotencyKey: 'ws02-formal-deploy',
        },
      });
      const formalDeploymentId = text(formalDeployment.data, 'deploymentId');
      const formalClass = await client.POST('/api/v1/classes', {
        body: {
          deploymentId: formalDeploymentId,
          title: 'Formal composition',
          deliveryMode: 'online_live',
          capacity: 20,
          startsAt: starts,
          endsAt: ends,
          sessionCount: 1,
          idempotencyKey: 'ws02-formal-class',
        },
      });
      const formalClassId = text(formalClass.data, 'classId');
      await client.POST('/api/v1/classes/{classId}/registration', {
        params: { path: { classId: formalClassId } },
        body: {
          open: true,
          audience: 'open',
          idempotencyKey: 'ws02-formal-open',
        },
      });
      await signIn('learner-b');
      const miloApplication = await client.POST('/api/v1/applications', {
        body: {
          deploymentId: formalDeploymentId,
          personId: MILO,
          idempotencyKey: 'ws02-milo-application',
        },
      });
      await signIn('teacher-b');
      const miloDecision = await client.POST(
        '/api/v1/applications/{applicationId}/decisions',
        {
          params: {
            path: {
              applicationId: text(miloApplication.data, 'applicationId'),
            },
          },
          body: {
            decision: 'admit',
            reason: 'School applicant.',
            idempotencyKey: 'ws02-milo-admit',
          },
        },
      );
      await signIn('outsider');
      const profile = await client.PUT(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId}',
        {
          params: {
            path: {
              organizationId: FIELDS_ORG,
              operationId: FIELDS,
              profileId: MILO_PROFILE,
            },
          },
          body: {
            personId: MILO,
            displayName: 'Milo Learner',
            localIdentifier: 'FIELDS-034',
          },
          headers: {
            'Idempotency-Key': MILO_PROFILE,
            'X-Becomuna-Organization': FIELDS_ORG,
          },
        },
      );
      assert.equal(profile.response.status, 200);
      assert.equal(
        read(
          `SELECT local_identifier FROM person_operation_profiles WHERE id = '${MILO_PROFILE}'`,
        ),
        'FIELDS-034',
      );
      await signIn('teacher-b');
      const credit = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: MILO,
          classId: formalClassId,
          creditMode: 'credit',
          admissionOfferId: text(miloDecision.data, 'offerId'),
          idempotencyKey: 'ws02-milo-enroll',
        },
      });
      assert.equal(credit.response.status, 200);
      assert.equal(prop(credit.data, 'creditMode'), 'credit');
      assert.equal(
        read(
          `SELECT credit_mode FROM class_enrollments WHERE id = '${text(credit.data, 'classEnrollmentId')}'`,
        ),
        'credit',
      );

      await signIn('teacher-a');
      const teacherPublish = await client.POST(
        '/api/v1/offerings/publications',
        {
          body: {
            operationId: HARBOR,
            programTitle: 'Teacher cannot publish',
            offeringTitle: 'Denied offering',
            description: 'No catalog authority.',
            revision: 1,
            creditEligible: false,
            idempotencyKey: 'ws02-teacher-publish',
          },
        },
      );
      assert.equal(teacherPublish.response.status, 404);
      assert.equal(
        read(
          `SELECT count(*) FROM programs WHERE title = 'Teacher cannot publish'`,
        ),
        '0',
      );

      await signIn('staff-a');
      const seatClass = await client.POST('/api/v1/classes', {
        body: {
          deploymentId: HARBOR_DEPLOYMENT,
          title: 'One seat studio',
          deliveryMode: 'facilitated',
          capacity: 1,
          startsAt: starts,
          endsAt: ends,
          sessionCount: 1,
          idempotencyKey: 'ws02-seat-class',
        },
      });
      const seatClassId = text(seatClass.data, 'classId');
      await client.POST('/api/v1/classes/{classId}/registration', {
        params: { path: { classId: seatClassId } },
        body: {
          open: true,
          audience: 'open',
          idempotencyKey: 'ws02-seat-open',
        },
      });
      await signIn('outsider');
      const hold = await client.POST('/api/v1/seat-reservations', {
        body: {
          personId: UMA,
          classId: seatClassId,
          creditMode: 'noncredit',
          idempotencyKey: 'ws02-uma-hold',
        },
      });
      assert.equal(hold.response.status, 200);
      const reservationId = text(hold.data, 'reservationId');
      const recoveredHold = await client.GET(
        '/api/v1/classes/{classId}/registration/people/{personId}',
        { params: { path: { classId: seatClassId, personId: UMA } } },
      );
      assert.equal(recoveredHold.response.status, 200);
      assert.equal(
        recoveredHold.data?.waitlistEntries[0]?.creditMode,
        'noncredit',
      );
      assert.equal(
        recoveredHold.data?.waitlistEntries[0]?.reservations[0]?.reservationId,
        reservationId,
      );
      assert.equal(
        recoveredHold.data?.waitlistEntries[0]?.reservations[0]?.unexpiredHold,
        true,
      );
      await signIn('finance-a');
      const secondHold = await client.POST('/api/v1/seat-reservations', {
        body: {
          personId: FERN,
          classId: seatClassId,
          creditMode: 'noncredit',
          idempotencyKey: 'ws02-fern-hold',
        },
      });
      assert.equal(secondHold.response.status, 409);
      const waiting = await client.POST('/api/v1/waitlist-entries', {
        body: {
          personId: FERN,
          classId: seatClassId,
          creditMode: 'noncredit',
          idempotencyKey: 'ws02-fern-wait',
        },
      });
      assert.equal(prop(waiting.data, 'state'), 'waiting');
      const waitingReadback = await client.GET(
        '/api/v1/classes/{classId}/registration/people/{personId}',
        { params: { path: { classId: seatClassId, personId: FERN } } },
      );
      assert.equal(waitingReadback.response.status, 200);
      assert.equal(waitingReadback.data?.waitlistEntries[0]?.state, 'waiting');
      assert.equal(
        waitingReadback.data?.waitlistEntries[0]?.creditMode,
        'noncredit',
      );
      await signIn('outsider');
      const raced = await Promise.all([
        client.POST('/api/v1/seat-reservations/{reservationId}/claim', {
          params: { path: { reservationId } },
          body: {
            personId: UMA,
            creditMode: 'noncredit',
            idempotencyKey: 'ws02-claim-a',
          },
        }),
        client.POST('/api/v1/seat-reservations/{reservationId}/claim', {
          params: { path: { reservationId } },
          body: {
            personId: UMA,
            creditMode: 'noncredit',
            idempotencyKey: 'ws02-claim-b',
          },
        }),
      ]);
      const statuses = raced.map((item) => item.response.status).sort();
      assert.deepEqual(statuses, [200, 422]);
      assert.equal(
        read(
          `SELECT count(*) FROM class_enrollments WHERE class_id = '${seatClassId}' AND state = 'active'`,
        ),
        '1',
      );
      const winner = raced.find((item) => item.response.status === 200);
      const umaSeat = text(winner?.data, 'classEnrollmentId');
      await signIn('finance-a');
      const stolen = await client.POST(
        '/api/v1/seat-reservations/{reservationId}/claim',
        {
          params: { path: { reservationId } },
          body: {
            personId: FERN,
            creditMode: 'noncredit',
            idempotencyKey: 'ws02-fern-claim',
          },
        },
      );
      assert.equal(stolen.response.status, 404);
      await signIn('outsider');
      const withdrawn = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/withdrawal',
        { params: { path: { classEnrollmentId: umaSeat } } },
      );
      assert.equal(prop(withdrawn.data, 'state'), 'withdrawn');
      const promoted = text(withdrawn.data, 'promotedReservationId');
      await signIn('finance-a');
      const promotedReadback = await client.GET(
        '/api/v1/classes/{classId}/registration/people/{personId}',
        { params: { path: { classId: seatClassId, personId: FERN } } },
      );
      assert.equal(promotedReadback.response.status, 200);
      assert.equal(promotedReadback.data?.waitlistEntries[0]?.state, 'offered');
      assert.equal(
        promotedReadback.data?.waitlistEntries[0]?.reservations[0]
          ?.reservationId,
        promoted,
      );
      assert.equal(
        promotedReadback.data?.waitlistEntries[0]?.creditMode,
        'noncredit',
      );
      const promotedClaim = await client.POST(
        '/api/v1/seat-reservations/{reservationId}/claim',
        {
          params: { path: { reservationId: promoted } },
          body: {
            personId: FERN,
            creditMode: 'noncredit',
            idempotencyKey: 'ws02-fern-promoted',
          },
        },
      );
      assert.equal(promotedClaim.response.status, 200);
      assert.equal(
        read(`SELECT state FROM class_enrollments WHERE id = '${umaSeat}'`),
        'withdrawn',
      );
      assert.equal(
        read(
          `SELECT count(*) FROM class_enrollments WHERE class_id = '${seatClassId}' AND state = 'active'`,
        ),
        '1',
      );

      await signIn('staff-a');
      await client.POST('/api/v1/classes/{classId}/registration', {
        params: { path: { classId: WRITING } },
        body: {
          open: true,
          audience: 'open',
          idempotencyKey: 'ws02-writing-open',
        },
      });
      const duplicate = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: ADA,
          classId: WRITING,
          creditMode: 'noncredit',
          idempotencyKey: 'ws02-ada-duplicate',
        },
      });
      assert.equal(duplicate.response.status, 409);
      assert.equal(
        read(
          `SELECT count(*) FROM class_enrollments WHERE person_id = '${ADA}' AND class_id = '${WRITING}' AND state = 'active'`,
        ),
        '1',
      );
      const cross = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/transfer',
        {
          params: { path: { classEnrollmentId: ADA_WRITING } },
          body: {
            targetClassId: FIELDS_CLASS,
            idempotencyKey: 'ws02-cross-transfer',
          },
        },
      );
      assert.equal(cross.response.status, 404);
      assert.equal(
        read(`SELECT state FROM class_enrollments WHERE id = '${ADA_WRITING}'`),
        'active',
      );
      const target = await client.POST('/api/v1/classes', {
        body: {
          deploymentId: HARBOR_DEPLOYMENT,
          title: 'Transfer target',
          deliveryMode: 'facilitated',
          capacity: 8,
          startsAt: starts,
          endsAt: ends,
          sessionCount: 1,
          idempotencyKey: 'ws02-transfer-target',
        },
      });
      const targetId = text(target.data, 'classId');
      const transferred = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/transfer',
        {
          params: { path: { classEnrollmentId: ADA_WRITING } },
          body: {
            targetClassId: targetId,
            idempotencyKey: 'ws02-ada-transfer',
          },
        },
      );
      assert.equal(transferred.response.status, 200);
      const transferredId = text(transferred.data, 'classEnrollmentId');
      assert.equal(
        read(
          `SELECT state || ':' || coalesce(previous_id::text, '') FROM class_enrollments WHERE id = '${ADA_WRITING}'
           UNION ALL
           SELECT state || ':' || coalesce(previous_id::text, '') FROM class_enrollments WHERE id = '${transferredId}'`,
        ),
        `transferred:\nactive:${ADA_WRITING}`,
      );
      const repeat = await client.POST('/api/v1/class-repeat-authorizations', {
        body: {
          priorClassEnrollmentId: ADA_WRITING,
          idempotencyKey: 'ws02-ada-repeat',
        },
      });
      assert.equal(text(repeat.data, 'personId'), ADA);
      const repeatId = text(repeat.data, 'authorizationId');
      const repeated = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: ADA,
          classId: WRITING,
          creditMode: 'noncredit',
          repeatAuthorizationId: repeatId,
          idempotencyKey: 'ws02-ada-repeat-enroll',
        },
      });
      assert.equal(repeated.response.status, 200);
      assert.equal(text(repeated.data, 'previousId'), ADA_WRITING);
      const reused = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: FERN,
          classId: WRITING,
          creditMode: 'noncredit',
          repeatAuthorizationId: repeatId,
          idempotencyKey: 'ws02-fern-reuse-repeat',
        },
      });
      assert.equal(reused.response.status, 409);
      assert.equal(
        read(
          `SELECT count(*) FROM class_enrollments WHERE person_id = '${FERN}' AND class_id = '${WRITING}'`,
        ),
        '0',
      );

      const asset = await client.POST('/api/v1/curriculum/assets', {
        body: {
          operationId: HARBOR,
          storageKey: 'harbor/curriculum/workshop-guide.pdf',
          mimeType: 'application/pdf',
          digest: ASSET_DIGEST,
          idempotencyKey: 'ws02-asset',
        },
      });
      assert.equal(asset.response.status, 200);
      const legacyAssetId = text(asset.data, 'assetId');
      assert.equal(
        read(`SELECT storage_key FROM assets WHERE id = '${legacyAssetId}'`),
        'harbor/curriculum/workshop-guide.pdf',
      );
      // PLAT-03 curriculum authoring consumes scanner-cleared assets directly.
      const uploadBody = {
        operationId: HARBOR,
        contentType: 'application/pdf',
        size: curriculumBytes.length,
        sha256: curriculumDigest,
        idempotencyKey: 'ws02-curriculum-upload',
      };
      const begun = await client.POST('/api/v1/files/uploads', {
        body: uploadBody,
      });
      assert.equal(begun.response.status, 200, JSON.stringify(begun.error));
      const uploadId = text(begun.data, 'uploadId');
      const uploadParams = { path: { operationId: HARBOR, uploadId } };
      const completed = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
        { params: uploadParams },
      );
      assert.equal(completed.response.status, 200);
      assert.equal(completed.data?.assetId, null);
      const activated = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
        { params: uploadParams },
      );
      assert.equal(activated.response.status, 200);
      const assetId = text(activated.data, 'assetId');
      assert.equal(assetId, uploadId);
      const privateStorageKey = read(
        `SELECT storage_key FROM assets WHERE id='${assetId}'`,
      );
      assert.match(privateStorageKey, /^assets\//);
      const bypass = await client.POST('/api/v1/curriculum/assets', {
        body: {
          operationId: HARBOR,
          storageKey: privateStorageKey,
          mimeType: 'application/pdf',
          digest: curriculumDigest,
          idempotencyKey: 'ws02-private-registration-denied',
        },
      });
      assert.ok([403, 404].includes(bypass.response.status));
      assert.equal(
        read(
          `SELECT count(*) FROM assets WHERE storage_key='${privateStorageKey}'`,
        ),
        '1',
      );
      const rights = await client.POST('/api/v1/curriculum/rights', {
        body: {
          operationId: HARBOR,
          assetId,
          idempotencyKey: 'ws02-rights',
        },
      });
      assert.equal(rights.response.status, 200);
      const draft = await client.POST('/api/v1/curriculum/drafts', {
        body: {
          operationId: HARBOR,
          title: 'Workshop curriculum',
          code: 'AI-WORKSHOP',
          revision: 1,
          units: [
            {
              title: 'Digital practice',
              lessons: [
                {
                  title: 'Use the guide',
                  activities: [
                    {
                      title: 'Read the workshop guide',
                      kind: 'reading',
                      assetId,
                    },
                  ],
                },
              ],
            },
          ],
          idempotencyKey: 'ws02-curriculum',
        },
      });
      assert.equal(prop(draft.data, 'state'), 'draft');
      const courseVersionId = text(draft.data, 'courseVersionId');
      const review = await client.POST('/api/v1/curriculum/reviews', {
        body: {
          operationId: HARBOR,
          courseVersionId,
          decision: 'approved',
          idempotencyKey: 'ws02-curriculum-review',
        },
      });
      assert.equal(prop(review.data, 'decision'), 'approved');
      const curriculum = await client.POST('/api/v1/curriculum/publications', {
        body: {
          operationId: HARBOR,
          courseVersionId,
          idempotencyKey: 'ws02-curriculum-publish',
        },
      });
      assert.equal(prop(curriculum.data, 'reviewDecision'), 'approved');
      assert.equal(
        read(
          `SELECT count(*) FROM assets WHERE storage_key LIKE 'synthetic/%'`,
        ),
        '0',
      );
      const lesson = { title: 'Lesson', activities: [] };
      for (const unit of [
        { title: 'No lessons' },
        { title: 'Lesson is text', lessons: ['Read'] },
        {
          title: 'No kind',
          lessons: [{ ...lesson, activities: [{ title: 'A' }] }],
        },
        { title: 'Unknown', lessons: [lesson], extra: true },
      ]) {
        const malformed = await client.POST('/api/v1/curriculum/drafts', {
          body: {
            operationId: HARBOR,
            title: 'Malformed curriculum',
            code: 'AI-MALFORMED',
            revision: 1,
            units: [unit] as never,
            idempotencyKey: 'ws02-curriculum-malformed',
          },
        });
        assert.equal(malformed.response.status, 400, unit.title);
      }
      const bare = await client.POST('/api/v1/curriculum/drafts', {
        body: {
          operationId: HARBOR,
          title: 'Unapproved curriculum',
          code: 'AI-UNAPPROVED',
          revision: 1,
          units: [
            {
              title: 'Missing rights',
              lessons: [
                {
                  title: 'Blocked lesson',
                  activities: [
                    {
                      title: 'Read without a grant',
                      kind: 'reading',
                      assetId,
                    },
                  ],
                },
              ],
            },
          ],
          idempotencyKey: 'ws02-curriculum-denied',
        },
      });
      const bareVersion = text(bare.data, 'courseVersionId');
      await client.POST('/api/v1/curriculum/rights', {
        body: {
          operationId: HARBOR,
          assetId,
          idempotencyKey: 'ws02-rights-revoke-standin',
        },
      });
      read(
        `UPDATE asset_rights_grants SET revoked_at = now(), revoked_by = '${ADA}' WHERE asset_id = '${assetId}'`,
      );
      const deniedReview = await client.POST('/api/v1/curriculum/reviews', {
        body: {
          operationId: HARBOR,
          courseVersionId: bareVersion,
          decision: 'approved',
          idempotencyKey: 'ws02-denied-review',
        },
      });
      assert.equal(deniedReview.response.status, 200);
      const deniedRights = await client.POST(
        '/api/v1/curriculum/publications',
        {
          body: {
            operationId: HARBOR,
            courseVersionId: bareVersion,
            idempotencyKey: 'ws02-curriculum-denied-publish',
          },
        },
      );
      assert.equal(deniedRights.response.status, 422);
      assert.equal(
        read(`SELECT state FROM course_versions WHERE id = '${bareVersion}'`),
        'draft',
      );
      read(
        `UPDATE asset_rights_grants SET revoked_at = NULL, revoked_by = NULL WHERE asset_id = '${assetId}'`,
      );
      const adopted = await client.POST(
        '/api/v1/classes/{classId}/curriculum-adoptions',
        {
          params: { path: { classId } },
          body: {
            courseVersionId,
            idempotencyKey: 'ws02-adopt',
          },
        },
      );
      assert.equal(adopted.response.status, 200);
      assert.equal(
        read(
          `SELECT
             (SELECT count(*) FROM file_upload_intents
               WHERE id='${uploadId}' AND activated_asset_id='${assetId}'
                 AND sha256='${curriculumDigest}' AND state='verified') || '|' ||
             (SELECT count(*) FROM activity_assets aa
               JOIN activities a ON a.id=aa.activity_id
               WHERE aa.asset_id='${assetId}' AND a.title='Read the workshop guide') || '|' ||
             (SELECT count(*) FROM course_versions
               WHERE id='${courseVersionId}' AND state='published') || '|' ||
             (SELECT count(*) FROM class_curriculum_adoptions ca
               JOIN course_adoptions adoption ON adoption.id=ca.adoption_id
               WHERE ca.class_id='${classId}'
                 AND adoption.course_version_id='${courseVersionId}')`,
        ),
        '1|1|1|1',
      );
      const activityId = read(
        `SELECT a.id FROM activities a
           JOIN activity_assets aa ON aa.activity_id=a.id
           WHERE aa.asset_id='${assetId}' AND a.title='Read the workshop guide'`,
      );
      const curriculumFilePath =
        '/api/v1/classes/{classId}/curriculum/activities/{activityId}/files/{assetId}/download';
      const curriculumFileParams = { path: { classId, activityId, assetId } };
      await signIn('outsider');
      const downloaded = await client.POST(curriculumFilePath, {
        params: curriculumFileParams,
      });
      assert.equal(
        downloaded.response.status,
        200,
        downloaded.response.status === 200
          ? undefined
          : JSON.stringify({
              error: downloaded.error,
              facts: read(
                `SELECT json_build_object(
                  'enrollment', (SELECT json_build_array(state,operation_id,
                    starts_at<=now(),ends_at IS NULL OR ends_at>now())
                    FROM class_enrollments WHERE id='${umaEnrollment}'),
                  'adoption', (SELECT json_build_array(ca.operation_id,
                    ca.course_version_id,ca.valid_from<=now(),
                    cca.valid_from<=now(),ca.license_id)
                    FROM course_adoptions ca JOIN class_curriculum_adoptions cca
                    ON cca.adoption_id=ca.id WHERE cca.class_id='${classId}' LIMIT 1),
                  'version', (SELECT state FROM course_versions
                    WHERE id='${courseVersionId}'),
                  'manifest', (SELECT json_agg(json_build_array(m.id,m.published_at<=now()))
                    FROM content_manifests m WHERE m.course_version_id='${courseVersionId}'),
                  'items', (SELECT json_agg(json_build_array(i.manifest_id,
                    i.rights_grant_id,i.usage_kind,i.digest))
                    FROM content_manifest_items i WHERE i.asset_id='${assetId}'),
                  'grants', (SELECT json_agg(json_build_array(g.id,g.grantee_id,
                    g.purpose,g.revoked_at IS NULL,g.valid_from<=now()))
                    FROM asset_rights_grants g WHERE g.asset_id='${assetId}'),
                  'upload', (SELECT json_build_array(state,organization_id,
                    recipient_id,assignment_revision_id,sha256)
                    FROM file_upload_intents WHERE id='${uploadId}'),
                  'review', (SELECT decision FROM publication_review_decisions
                    WHERE course_version_id='${courseVersionId}'
                    ORDER BY decided_at DESC,id DESC LIMIT 1)
                )`,
              ),
            }),
      );
      assert.equal(downloaded.data?.assetId, assetId);
      assert.equal(downloaded.data?.expiresInSeconds, 60);
      const wrongWorkspace = await client.POST(curriculumFilePath, {
        params: curriculumFileParams,
        headers: { 'X-Becomuna-Organization': FIELDS_ORG },
      });
      assert.equal(wrongWorkspace.response.status, 404);
      const unrelatedAsset = await client.POST(curriculumFilePath, {
        params: { path: { classId, activityId, assetId: legacyAssetId } },
      });
      assert.equal(unrelatedAsset.response.status, 404);
      await signIn('finance-a');
      const nonmember = await client.POST(curriculumFilePath, {
        params: curriculumFileParams,
      });
      assert.equal(nonmember.response.status, 404);
      await signIn('outsider');
      read(
        `UPDATE asset_rights_grants SET revoked_at=now(),revoked_by='${ADA}'
         WHERE asset_id='${assetId}'`,
      );
      const revoked = await client.POST(curriculumFilePath, {
        params: curriculumFileParams,
      });
      assert.equal(revoked.response.status, 404);
      read(
        `UPDATE asset_rights_grants SET revoked_at=NULL,revoked_by=NULL
         WHERE asset_id='${assetId}'`,
      );
      await signIn('staff-a');
      const supplement = await client.POST('/api/v1/curriculum/supplements', {
        body: {
          classId,
          courseVersionId,
          title: 'Local practice',
          idempotencyKey: 'ws02-supplement',
        },
      });
      assert.equal(prop(supplement.data, 'state'), 'published');
      await signIn('outsider');
      const deniedTrack = await client.POST(
        '/api/v1/classes/{classId}/instructional-tracks',
        {
          params: { path: { classId } },
          body: {
            title: 'Guided track',
            learnerChoiceEnabled: true,
            switchingEnabled: false,
            idempotencyKey: 'ws02-denied-track',
          },
        },
      );
      assert.equal(deniedTrack.response.status, 404);
      await signIn('staff-a');
      const approvedTrack = await client.POST(
        '/api/v1/classes/{classId}/instructional-tracks',
        {
          params: { path: { classId } },
          body: {
            title: 'Guided track',
            learnerChoiceEnabled: true,
            switchingEnabled: false,
            idempotencyKey: 'ws02-approved-track',
          },
        },
      );
      assert.equal(approvedTrack.response.status, 200);
      const trackAdoptionId = text(approvedTrack.data, 'trackAdoptionId');
      await signIn('outsider');
      const availableTracks = await client.GET(
        '/api/v1/classes/{classId}/instructional-tracks',
        { params: { path: { classId } } },
      );
      assert.equal(availableTracks.response.status, 200);
      assert.equal(
        availableTracks.data?.items[0]?.trackAdoptionId,
        trackAdoptionId,
      );
      const track = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/track-selections',
        {
          params: { path: { classEnrollmentId: umaEnrollment } },
          body: { trackAdoptionId, idempotencyKey: 'ws02-uma-track' },
        },
      );
      assert.equal(prop(track.data, 'learnerChoice'), true);
      await signIn('finance-a');
      const otherTrack = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/track-selections',
        {
          params: { path: { classEnrollmentId: umaEnrollment } },
          body: { trackAdoptionId, idempotencyKey: 'ws02-fern-track' },
        },
      );
      assert.equal(otherTrack.response.status, 404);
      assert.equal(
        read(
          `SELECT count(*) FROM learner_track_selections s
           JOIN class_enrollments ce ON ce.id = s.class_enrollment_id
           WHERE ce.person_id = '${FERN}'`,
        ),
        '0',
      );
      await signIn('outsider');
      const firstAttempt = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/course-attempts',
        {
          params: { path: { classEnrollmentId: umaEnrollment } },
          body: { idempotencyKey: 'ws02-attempt-1' },
        },
      );
      const secondAttempt = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/course-attempts',
        {
          params: { path: { classEnrollmentId: umaEnrollment } },
          body: { idempotencyKey: 'ws02-attempt-2' },
        },
      );
      assert.equal(prop(firstAttempt.data, 'attemptNo'), 1);
      assert.equal(prop(secondAttempt.data, 'attemptNo'), 2);
      assert.equal(
        read(
          `SELECT string_agg(state, ',' ORDER BY attempt_no) FROM course_attempts WHERE class_enrollment_id = '${umaEnrollment}'`,
        ),
        'abandoned,started',
      );
      await signIn('staff-a');
      const withdrawal = await client.POST('/api/v1/curriculum/withdrawals', {
        body: {
          courseVersionId,
          reason: 'Rights review closed the version.',
          idempotencyKey: 'ws02-withdraw-curriculum',
        },
      });
      assert.equal(Number(prop(withdrawal.data, 'pinnedAdoptions')), 1);
      await signIn('outsider');
      const pinned = await client.GET('/api/v1/classes/{classId}/curriculum', {
        params: { path: { classId } },
      });
      assert.equal(prop(pinned.data, 'courseVersionId'), courseVersionId);
      assert.equal(prop(pinned.data, 'pinned'), true);
      assert.equal(prop(pinned.data, 'withdrawn'), true);
      const withdrawnDownload = await client.POST(curriculumFilePath, {
        params: curriculumFileParams,
      });
      assert.equal(withdrawnDownload.response.status, 404);
      await signIn('staff-a');
      const otherDraft = await client.POST('/api/v1/curriculum/drafts', {
        body: {
          operationId: HARBOR,
          title: 'Replacement curriculum',
          code: 'AI-REPLACEMENT',
          revision: 1,
          units: [
            {
              title: 'Replacement unit',
              lessons: [
                {
                  title: 'Replacement lesson',
                  activities: [
                    { title: 'Replacement reading', kind: 'reading', assetId },
                  ],
                },
              ],
            },
          ],
          idempotencyKey: 'ws02-curriculum-two',
        },
      });
      const otherVersion = text(otherDraft.data, 'courseVersionId');
      await client.POST('/api/v1/curriculum/reviews', {
        body: {
          operationId: HARBOR,
          courseVersionId: otherVersion,
          decision: 'approved',
          idempotencyKey: 'ws02-curriculum-two-review',
        },
      });
      const otherCourse = await client.POST('/api/v1/curriculum/publications', {
        body: {
          operationId: HARBOR,
          courseVersionId: otherVersion,
          idempotencyKey: 'ws02-curriculum-two-publish',
        },
      });
      const mismatched = await client.POST(
        '/api/v1/classes/{classId}/curriculum-adoptions',
        {
          params: { path: { classId } },
          body: {
            courseVersionId: text(otherCourse.data, 'courseVersionId'),
            idempotencyKey: 'ws02-adopt-mismatch',
          },
        },
      );
      assert.equal(mismatched.response.status, 422);
      assert.equal(
        read(
          `SELECT count(*) FROM class_curriculum_adoptions WHERE class_id = '${classId}'`,
        ),
        '1',
      );

      const selfPaced = await client.POST('/api/v1/classes', {
        body: {
          deploymentId,
          title: 'Self-paced studio',
          deliveryMode: 'self_paced',
          capacity: null,
          startsAt: null,
          endsAt: null,
          sessionCount: 0,
          idempotencyKey: 'ws02-self-paced',
        },
      });
      assert.equal(selfPaced.response.status, 200);
      assert.equal(prop(selfPaced.data, 'sessionCount'), 0);
      const selfPacedId = text(selfPaced.data, 'classId');
      const nativeDraft = await client.POST('/api/v1/curriculum/drafts', {
        body: {
          operationId: HARBOR,
          title: 'Native curriculum',
          code: 'AI-NATIVE',
          revision: 1,
          units: [
            {
              title: 'Native unit',
              lessons: [
                {
                  title: 'Native lesson',
                  activities: [{ title: 'Native reading', kind: 'reading' }],
                },
              ],
            },
          ],
          idempotencyKey: 'ws02-native-draft',
        },
      });
      assert.equal(nativeDraft.response.status, 200);
      const nativeVersion = text(nativeDraft.data, 'courseVersionId');
      const nativePublicationBody = {
        operationId: HARBOR,
        courseVersionId: nativeVersion,
        idempotencyKey: 'ws02-native-publish',
      };
      const nativeAdoptionBody = {
        courseVersionId: nativeVersion,
        idempotencyKey: 'ws02-native-adopt',
      };
      const nativeAdoptionParams = { path: { classId: selfPacedId } };
      const draftAdoption = await client.POST(
        '/api/v1/classes/{classId}/curriculum-adoptions',
        { params: nativeAdoptionParams, body: nativeAdoptionBody },
      );
      assert.equal(draftAdoption.response.status, 422);
      const unapprovedNative = await client.POST(
        '/api/v1/curriculum/publications',
        { body: nativePublicationBody },
      );
      assert.equal(unapprovedNative.response.status, 422);
      const nativeReview = await client.POST('/api/v1/curriculum/reviews', {
        body: {
          operationId: HARBOR,
          courseVersionId: nativeVersion,
          decision: 'approved',
          idempotencyKey: 'ws02-native-review',
        },
      });
      assert.equal(nativeReview.response.status, 200);
      const nativePublication = await client.POST(
        '/api/v1/curriculum/publications',
        { body: nativePublicationBody },
      );
      assert.equal(nativePublication.response.status, 200);
      const nativeManifestId = text(nativePublication.data, 'manifestId');
      const nativeReplay = await client.POST(
        '/api/v1/curriculum/publications',
        { body: nativePublicationBody },
      );
      assert.equal(nativeReplay.response.status, 200);
      assert.deepEqual(nativeReplay.data, nativePublication.data);
      const nativeAdoption = await client.POST(
        '/api/v1/classes/{classId}/curriculum-adoptions',
        { params: nativeAdoptionParams, body: nativeAdoptionBody },
      );
      assert.equal(nativeAdoption.response.status, 200);
      const nativeAdoptionReplay = await client.POST(
        '/api/v1/classes/{classId}/curriculum-adoptions',
        { params: nativeAdoptionParams, body: nativeAdoptionBody },
      );
      assert.equal(nativeAdoptionReplay.response.status, 200);
      assert.deepEqual(nativeAdoptionReplay.data, nativeAdoption.data);
      assert.equal(
        read(`SELECT
          (SELECT count(*) FROM content_manifests
            WHERE course_version_id='${nativeVersion}') || '|' ||
          (SELECT count(*) FROM content_manifest_items
            WHERE manifest_id='${nativeManifestId}') || '|' ||
          (SELECT count(*) FROM class_curriculum_adoptions ca
            JOIN course_adoptions adoption ON adoption.id=ca.adoption_id
            WHERE ca.class_id='${selfPacedId}'
              AND adoption.course_version_id='${nativeVersion}')`),
        '1|0|1',
      );
      const nativeWithdrawal = await client.POST(
        '/api/v1/curriculum/withdrawals',
        {
          body: {
            courseVersionId: nativeVersion,
            reason: 'Native curriculum retired.',
            idempotencyKey: 'ws02-native-withdraw',
          },
        },
      );
      assert.equal(nativeWithdrawal.response.status, 200);
      const withdrawnNative = await client.POST(
        '/api/v1/classes/{classId}/curriculum-adoptions',
        {
          params: nativeAdoptionParams,
          body: {
            ...nativeAdoptionBody,
            idempotencyKey: 'ws02-native-retired',
          },
        },
      );
      assert.equal(withdrawnNative.response.status, 422);
      assert.equal(
        read(
          `SELECT count(*) FROM class_sessions WHERE class_id = '${selfPacedId}'`,
        ),
        '0',
      );
      const artificial = await client.POST('/api/v1/classes', {
        body: {
          deploymentId,
          title: 'Self-paced with sessions',
          deliveryMode: 'self_paced',
          capacity: null,
          startsAt: starts,
          endsAt: ends,
          sessionCount: 1,
          idempotencyKey: 'ws02-self-paced-sessions',
        },
      });
      assert.equal(artificial.response.status, 422);

      const cohort = await client.POST('/api/v1/cohorts', {
        body: {
          deploymentId,
          code: 'ai-1',
          title: 'Optional cohort',
          capacity: 10,
          idempotencyKey: 'ws02-cohort',
        },
      });
      const cohortId = text(cohort.data, 'cohortId');
      await client.POST('/api/v1/cohorts/{cohortId}/classes', {
        params: { path: { cohortId } },
        body: { classId: selfPacedId, idempotencyKey: 'ws02-cohort-class' },
      });
      const umaDeploymentEnrollment = read(
        `SELECT enrollment_id FROM class_enrollments WHERE id = '${umaEnrollment}'`,
      );
      await signIn('outsider');
      const member = await client.POST('/api/v1/cohorts/{cohortId}/members', {
        params: { path: { cohortId } },
        body: {
          enrollmentId: umaDeploymentEnrollment,
          idempotencyKey: 'ws02-uma-cohort',
        },
      });
      assert.equal(prop(member.data, 'classEnrollmentCreated'), false);
      const schedule = await client.GET('/api/v1/classes/{classId}/schedule', {
        params: { path: { classId: selfPacedId } },
      });
      assert.equal(schedule.response.status, 404);
      const learning = await client.GET('/api/v1/learning-classes');
      const learningIds = (learning.data?.items ?? []).map((item) =>
        String((item as { id?: string }).id),
      );
      assert.equal(learningIds.includes(selfPacedId), false);
      assert.equal(learningIds.includes(classId), true);

      read(
        `INSERT INTO prices (id, offering_version_id, amount, currency, valid_from)
         VALUES ('f1000000-0000-4000-8000-0000000000f1', '${offeringVersionId}', 25.000000, 'USD', now() - interval '1 hour');
         INSERT INTO entitlements (id, offering_version_id, person_id, valid_from, valid_to, state)
         VALUES ('f1000000-0000-4000-8000-0000000000f2', '${offeringVersionId}', '${FERN}', now() - interval '3 days', now() - interval '1 day', 'expired');`,
      );
      await signIn('staff-a');
      const paidClass = await client.POST('/api/v1/classes', {
        body: {
          deploymentId,
          title: 'Priced section',
          deliveryMode: 'self_paced',
          capacity: 5,
          startsAt: null,
          endsAt: null,
          sessionCount: 0,
          idempotencyKey: 'ws02-priced-class',
        },
      });
      const paidClassId = text(paidClass.data, 'classId');
      await client.POST('/api/v1/classes/{classId}/registration', {
        params: { path: { classId: paidClassId } },
        body: {
          open: true,
          audience: 'open',
          idempotencyKey: 'ws02-priced-open',
        },
      });
      const priced = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: FERN,
          classId: paidClassId,
          creditMode: 'noncredit',
          idempotencyKey: 'ws02-priced-enroll',
        },
      });
      assert.equal(priced.response.status, 422);
      assert.equal(becomunaError(priced.error)?.code, 'invalid_precondition');
      assert.equal(
        read(
          `SELECT count(*) FROM class_enrollments WHERE class_id = '${paidClassId}'`,
        ),
        '0',
      );
      const closed = await client.POST(
        '/api/v1/classes/{classId}/registration',
        {
          params: { path: { classId } },
          body: { open: false, audience: 'open', idempotencyKey: 'ws02-close' },
        },
      );
      assert.equal(prop(closed.data, 'state'), 'closed');
      assert.equal(prop(closed.data, 'offeringStatus'), 'available');
      const oldRegistration = await client.POST(
        '/api/v1/classes/{classId}/registration',
        {
          params: { path: { classId } },
          body: {
            open: true,
            audience: 'open',
            idempotencyKey: 'ws02-workshop-open',
          },
        },
      );
      assert.equal(oldRegistration.response.status, 200);
      assert.equal(
        read(
          `SELECT state FROM registration_windows WHERE class_id='${classId}'`,
        ),
        'closed',
      );
      const conflictingRegistration = await client.POST(
        '/api/v1/classes/{classId}/registration',
        {
          params: { path: { classId } },
          body: { open: true, audience: 'open', idempotencyKey: 'ws02-close' },
        },
      );
      assert.equal(conflictingRegistration.response.status, 409);
      const afterClose = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: FERN,
          classId,
          creditMode: 'noncredit',
          idempotencyKey: 'ws02-after-close',
        },
      });
      assert.equal(afterClose.response.status, 422);
      assert.equal(
        read(
          `SELECT status FROM offerings WHERE title = 'Four-session workshop'`,
        ),
        'available',
      );

      await signIn('staff-a');
      const agedClass = await client.POST('/api/v1/classes', {
        body: {
          deploymentId: HARBOR_DEPLOYMENT,
          title: 'Age designated studio',
          deliveryMode: 'facilitated',
          capacity: 4,
          startsAt: starts,
          endsAt: ends,
          sessionCount: 1,
          idempotencyKey: 'ws02-aged-class',
        },
      });
      const agedClassId = text(agedClass.data, 'classId');
      await client.POST('/api/v1/classes/{classId}/registration', {
        params: { path: { classId: agedClassId } },
        body: {
          open: true,
          audience: 'open',
          idempotencyKey: 'ws02-aged-open',
        },
      });
      const unsetPolicy = await client.GET(
        '/api/v1/classes/{classId}/age-policy',
        {
          params: { path: { classId: agedClassId } },
        },
      );
      assert.equal(unsetPolicy.response.status, 200);
      assert.equal(prop(unsetPolicy.data, 'ageClassification'), null);
      assert.equal(prop(unsetPolicy.data, 'authorizedPickupRequired'), null);
      assert.equal(prop(unsetPolicy.data, 'canManage'), true);
      const adultPickup = await client.PUT(
        '/api/v1/classes/{classId}/age-policy',
        {
          params: { path: { classId: agedClassId } },
          body: {
            ageClassification: 'adult_only',
            authorizedPickupRequired: true,
            idempotencyKey: 'ws02-aged-invalid',
          },
        },
      );
      assert.equal(adultPickup.response.status, 422);
      const minorPolicy = {
        params: { path: { classId: agedClassId } },
        body: {
          ageClassification: 'minor_only' as const,
          authorizedPickupRequired: true,
          idempotencyKey: 'ws02-aged-minor',
        },
      };
      const setMinor = await client.PUT(
        '/api/v1/classes/{classId}/age-policy',
        minorPolicy,
      );
      assert.equal(setMinor.response.status, 200);
      assert.equal(prop(setMinor.data, 'ageClassification'), 'minor_only');
      const replayedMinor = await client.PUT(
        '/api/v1/classes/{classId}/age-policy',
        minorPolicy,
      );
      assert.equal(replayedMinor.response.status, 200);
      assert.deepEqual(replayedMinor.data, setMinor.data);
      const ineligible = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: UMA,
          classId: agedClassId,
          creditMode: 'noncredit',
          idempotencyKey: 'ws02-aged-uma',
        },
      });
      assert.equal(ineligible.response.status, 422, 'age policy refuses');
      const allAges = await client.PUT('/api/v1/classes/{classId}/age-policy', {
        params: { path: { classId: agedClassId } },
        body: {
          ageClassification: 'all_ages',
          authorizedPickupRequired: false,
          idempotencyKey: 'ws02-aged-all',
        },
      });
      assert.equal(allAges.response.status, 200);
      const eligible = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: UMA,
          classId: agedClassId,
          creditMode: 'noncredit',
          idempotencyKey: 'ws02-aged-uma-all',
        },
      });
      assert.equal(eligible.response.status, 200);
      const conflicting = await client.PUT(
        '/api/v1/classes/{classId}/age-policy',
        {
          params: { path: { classId: agedClassId } },
          body: {
            ageClassification: 'minor_only',
            authorizedPickupRequired: true,
            idempotencyKey: 'ws02-aged-conflict',
          },
        },
      );
      assert.equal(conflicting.response.status, 422);
      assert.equal(
        read(
          `SELECT age_classification || ':' || authorized_pickup_required FROM classes WHERE id = '${agedClassId}'`,
        ),
        'all_ages:false',
      );
      await signIn('learner-b');
      const deniedPolicy = await client.PUT(
        '/api/v1/classes/{classId}/age-policy',
        {
          params: { path: { classId: agedClassId } },
          body: {
            ageClassification: 'adult_only',
            authorizedPickupRequired: false,
            idempotencyKey: 'ws02-aged-denied',
          },
        },
      );
      assert.equal(deniedPolicy.response.status, 404);

      // WS-REGISTRATION: a guardian registers a dependent through open
      // registration with required consent, a lost response, a race for the
      // last seat, the waitlist and readback after signing in again.
      const familyConsentText =
        'Harbor family registration consent: instruction, records and emergency contact for the registered child.';
      const familyConsentDigest = createHash('sha256')
        .update(familyConsentText)
        .digest('hex');
      const placeOpenClass = async (
        title: string,
        key: string,
        consent: boolean,
      ) => {
        await signIn('staff-a');
        const placed = await client.POST('/api/v1/classes', {
          body: {
            deploymentId: HARBOR_DEPLOYMENT,
            title,
            deliveryMode: 'facilitated',
            capacity: 1,
            startsAt: starts,
            endsAt: ends,
            sessionCount: 1,
            idempotencyKey: key + '-class',
          },
        });
        assert.equal(placed.response.status, 200);
        const placedId = text(placed.data, 'classId');
        const opened = await client.POST(
          '/api/v1/classes/{classId}/registration',
          {
            params: { path: { classId: placedId } },
            body: {
              open: true,
              audience: 'open',
              idempotencyKey: key + '-open',
            },
          },
        );
        assert.equal(opened.response.status, 200);
        if (consent) {
          const policy = await client.POST(
            '/api/v1/classes/{classId}/registration/consent-policy',
            {
              params: { path: { classId: placedId } },
              body: {
                consentVersion: 'family-2026-12',
                consentText: familyConsentText,
                consentDigest: familyConsentDigest,
                idempotencyKey: key + '-consent-policy',
              },
            },
          );
          assert.equal(policy.response.status, 200);
        }
        return placedId;
      };
      const familyReadback = (forClass: string, personId: string) =>
        client.GET('/api/v1/classes/{classId}/registration/people/{personId}', {
          params: { path: { classId: forClass, personId } },
        });
      const enrollmentCount = (forClass: string, personId: string) =>
        read(
          `SELECT count(*) FROM class_enrollments WHERE class_id = '${forClass}' AND person_id = '${personId}'`,
        );

      const familyClass = await placeOpenClass(
        'Family studio',
        'ws-reg-family',
        true,
      );
      await signIn('guardian-a');
      const policyRead = await familyReadback(familyClass, UNA);
      assert.equal(policyRead.response.status, 200);
      assert.equal(policyRead.data?.consentDigest, familyConsentDigest);
      assert.equal(policyRead.data?.currentConsentId, null);

      // A guardian cannot register someone they do not represent; nothing
      // is held for that person.
      const unrelatedHold = await client.POST('/api/v1/seat-reservations', {
        body: {
          personId: UMA,
          classId: familyClass,
          creditMode: 'noncredit',
          idempotencyKey: 'ws-reg-unrelated-hold',
        },
      });
      assert.notEqual(unrelatedHold.response.status, 200);
      assert.equal(
        read(
          `SELECT count(*) FROM waitlist_entries w JOIN registration_windows r ON r.id = w.window_id WHERE r.class_id = '${familyClass}' AND w.person_id = '${UMA}'`,
        ),
        '0',
      );

      const familyHold = await client.POST('/api/v1/seat-reservations', {
        body: {
          personId: UNA,
          classId: familyClass,
          creditMode: 'noncredit',
          idempotencyKey: 'ws-reg-una-hold',
        },
      });
      assert.equal(
        familyHold.response.status,
        200,
        JSON.stringify(familyHold.error),
      );
      const familyReservation = text(familyHold.data, 'reservationId');
      const claimBody = {
        personId: UNA,
        creditMode: 'noncredit' as const,
        idempotencyKey: 'ws-reg-una-claim',
      };
      // Consent is required before the seat becomes an enrollment.
      const withoutConsent = await client.POST(
        '/api/v1/seat-reservations/{reservationId}/claim',
        {
          params: { path: { reservationId: familyReservation } },
          body: { ...claimBody, idempotencyKey: 'ws-reg-una-no-consent' },
        },
      );
      assert.equal(withoutConsent.response.status, 422);
      assert.equal(
        becomunaError(withoutConsent.error)?.code,
        'invalid_precondition',
      );
      assert.equal(enrollmentCount(familyClass, UNA), '0');

      const familyConsent = await client.POST('/api/v1/enrollment-consents', {
        body: {
          personId: UNA,
          classId: familyClass,
          consentVersion: 'family-2026-12',
          consentDigest: familyConsentDigest,
          acceptedConsent: true,
          idempotencyKey: 'ws-reg-una-consent',
        },
      });
      assert.equal(
        familyConsent.response.status,
        200,
        JSON.stringify(familyConsent.error),
      );
      const consentId = text(familyConsent.data, 'consentId');
      // A lost response is retried with the same key and replays the same
      // consent rather than recording a second one.
      const consentRetry = await client.POST('/api/v1/enrollment-consents', {
        body: {
          personId: UNA,
          classId: familyClass,
          consentVersion: 'family-2026-12',
          consentDigest: familyConsentDigest,
          acceptedConsent: true,
          idempotencyKey: 'ws-reg-una-consent',
        },
      });
      assert.equal(consentRetry.response.status, 200);
      assert.equal(text(consentRetry.data, 'consentId'), consentId);

      const claimed = await client.POST(
        '/api/v1/seat-reservations/{reservationId}/claim',
        {
          params: { path: { reservationId: familyReservation } },
          body: claimBody,
        },
      );
      assert.equal(claimed.response.status, 200, JSON.stringify(claimed.error));
      const familyEnrollment = text(claimed.data, 'classEnrollmentId');
      // The response is lost; the guardian's browser retries the same intent
      // with the same key and gets the same enrollment.
      const claimRetry = await client.POST(
        '/api/v1/seat-reservations/{reservationId}/claim',
        {
          params: { path: { reservationId: familyReservation } },
          body: claimBody,
        },
      );
      assert.equal(claimRetry.response.status, 200);
      assert.equal(
        text(claimRetry.data, 'classEnrollmentId'),
        familyEnrollment,
      );
      // The same key for a different intent is refused.
      const claimReused = await client.POST(
        '/api/v1/seat-reservations/{reservationId}/claim',
        {
          params: { path: { reservationId: familyReservation } },
          body: { ...claimBody, creditMode: 'credit' },
        },
      );
      assert.notEqual(claimReused.response.status, 200);
      assert.equal(enrollmentCount(familyClass, UNA), '1');
      assert.equal(
        read(
          `SELECT person_id || ':' || state FROM class_enrollments WHERE id = '${familyEnrollment}'`,
        ),
        `${UNA}:active`,
      );

      // Readback after signing in again (a page refresh) shows the recorded
      // consent and the active placement.
      await signIn('guardian-a');
      const refreshed = await familyReadback(familyClass, UNA);
      assert.equal(refreshed.response.status, 200);
      assert.equal(refreshed.data?.currentConsentId, consentId);
      assert.ok(
        refreshed.data?.enrollmentPlacements.some(
          (item) =>
            item.classEnrollmentId === familyEnrollment &&
            item.state === 'active',
        ),
      );
      // Another family cannot read this registration.
      await signIn('outsider');
      const foreignRead = await familyReadback(familyClass, UNA);
      assert.notEqual(foreignRead.response.status, 200);

      // Two families race for the last seat of an open class: exactly one
      // enrollment exists afterwards, and the other family can wait.
      const raceClass = await placeOpenClass(
        'Last seat studio',
        'ws-reg-race',
        false,
      );
      const otherCredentials = credentialStore();
      const otherClient = createBecomunaClient({
        baseUrl: `http://127.0.0.1:${bound.port}`,
        accessToken: otherCredentials.accessToken,
      });
      const otherSession = await otherClient.POST('/api/v1/auth/sessions', {
        body: { idToken: await sign('outsider') },
      });
      assert.equal(otherSession.response.status, 201);
      otherCredentials.replace(otherSession.data?.credential ?? '');
      await signIn('guardian-a');
      const race = await Promise.all([
        client.POST('/api/v1/class-enrollments', {
          body: {
            personId: UNA,
            classId: raceClass,
            creditMode: 'noncredit',
            idempotencyKey: 'ws-reg-race-una',
          },
        }),
        otherClient.POST('/api/v1/class-enrollments', {
          body: {
            personId: UMA,
            classId: raceClass,
            creditMode: 'noncredit',
            idempotencyKey: 'ws-reg-race-uma',
          },
        }),
      ]);
      const raceStatuses = race.map((item) => item.response.status);
      assert.equal(
        raceStatuses.filter((status) => status === 200).length,
        1,
        JSON.stringify(raceStatuses),
      );
      assert.ok(
        raceStatuses.every((status) => [200, 409, 422].includes(status)),
        JSON.stringify(raceStatuses),
      );
      assert.equal(
        read(
          `SELECT count(*) FROM class_enrollments WHERE class_id = '${raceClass}' AND state = 'active'`,
        ),
        '1',
      );
      const unaWon = race[0].response.status === 200;
      const loser = unaWon
        ? { person: UMA, api: otherClient }
        : { person: UNA, api: client };
      const winnerEnrollment = text(
        (unaWon ? race[0] : race[1]).data,
        'classEnrollmentId',
      );
      const raceWaiting = await loser.api.POST('/api/v1/waitlist-entries', {
        body: {
          personId: loser.person,
          classId: raceClass,
          creditMode: 'noncredit',
          idempotencyKey: 'ws-reg-race-wait',
        },
      });
      assert.equal(
        raceWaiting.response.status,
        200,
        JSON.stringify(raceWaiting.error),
      );
      assert.equal(prop(raceWaiting.data, 'state'), 'waiting');
      const waitingRead = await loser.api.GET(
        '/api/v1/classes/{classId}/registration/people/{personId}',
        { params: { path: { classId: raceClass, personId: loser.person } } },
      );
      assert.equal(waitingRead.data?.waitlistEntries[0]?.state, 'waiting');

      // The winner withdraws; the waiting family is offered the seat and
      // claims it, so the class still holds exactly one active enrollment.
      const winnerApi = unaWon ? client : otherClient;
      const freed = await winnerApi.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/withdrawal',
        { params: { path: { classEnrollmentId: winnerEnrollment } } },
      );
      assert.equal(prop(freed.data, 'state'), 'withdrawn');
      const offered = text(freed.data, 'promotedReservationId');
      const offeredRead = await loser.api.GET(
        '/api/v1/classes/{classId}/registration/people/{personId}',
        { params: { path: { classId: raceClass, personId: loser.person } } },
      );
      assert.equal(offeredRead.data?.waitlistEntries[0]?.state, 'offered');
      const offeredClaim = await loser.api.POST(
        '/api/v1/seat-reservations/{reservationId}/claim',
        {
          params: { path: { reservationId: offered } },
          body: {
            personId: loser.person,
            creditMode: 'noncredit',
            idempotencyKey: 'ws-reg-race-offered-claim',
          },
        },
      );
      assert.equal(
        offeredClaim.response.status,
        200,
        JSON.stringify(offeredClaim.error),
      );
      assert.equal(
        read(
          `SELECT count(*) FROM class_enrollments WHERE class_id = '${raceClass}' AND state = 'active'`,
        ),
        '1',
      );
      assert.equal(enrollmentCount(raceClass, loser.person), '1');
    } finally {
      await app.close();
      await new Promise<void>((resolve, reject) => {
        jwks.close((error) => (error ? reject(error) : resolve()));
      });
    }
  },
);
