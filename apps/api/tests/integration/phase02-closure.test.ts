import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  becomunaError,
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createDatabase } from '../../src/foundation/database.js';
import type { IdentityVerifier } from '../../src/foundation/identity.js';

const DATABASE = 'becomuna_test_phase02';
const ISSUER = 'https://identity.test.becomuna.local';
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
  harborOperation: 'f1000000-0000-4000-8000-000000000006',
  harborDeployment: 'f1000000-0000-4000-8000-000000000010',
  offeringVersion: 'f1000000-0000-4000-8000-00000000000e',
  fieldsOfferingVersion: 'f1000000-0000-4000-8000-00000000000f',
  reading: 'f1000000-0000-4000-8000-000000000031',
  writingEnrollment: 'f1000000-0000-4000-8000-000000000035',
  ada: 'f1000000-0000-4000-8000-000000000020',
  grace: 'f1000000-0000-4000-8000-000000000021',
  fern: 'f1000000-0000-4000-8000-000000000025',
  uma: 'f1000000-0000-4000-8000-000000000027',
  subscriptionPrice: 'f8000000-0000-4000-8000-000000000101',
  course: 'f8000000-0000-4000-8000-000000000102',
  courseVersion: 'f8000000-0000-4000-8000-000000000103',
} as const;

const CONSENT_VERSION = 'phase02-enrollment-v1';
const CONSENT_TEXT =
  'Harbor Learning Center enrollment consent for Phase 02 verification covering instruction, records, and contact.';
const CONSENT_DIGEST = createHash('sha256')
  .update(`${CONSENT_VERSION}\n${CONSENT_TEXT}`)
  .digest('hex');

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

function psql(database: string, sql: string, file?: string): string {
  if (database !== 'postgres') {
    assertDisposable(database);
  }
  const command = file ? ['-f', file] : ['-At', '-c', sql];
  const prefix = ['-v', 'ON_ERROR_STOP=1', '-X'];
  if (adminUrl) {
    const url = new URL(adminUrl);
    url.pathname = `/${database}`;
    return execFileSync('psql', [...prefix, '-d', url.toString(), ...command], {
      encoding: 'utf8',
    });
  }
  return execFileSync(
    'sudo',
    ['-u', 'postgres', 'psql', ...prefix, '-d', database, ...command],
    { encoding: 'utf8' },
  );
}

function resetDatabase(): void {
  assertDisposable(DATABASE);
  if (suppliedRuntimeUrl && !adminUrl) {
    throw new Error('An explicit admin URL is required with a runtime URL.');
  }
  psql('postgres', `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  psql('postgres', `CREATE DATABASE ${DATABASE}`);
  const migrationUrl = adminUrl
    ? new URL(adminUrl)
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
  psql(DATABASE, '', seed);
  psql(
    DATABASE,
    `INSERT INTO prices(id, offering_version_id, currency, amount, valid_from)
     VALUES ('${IDS.subscriptionPrice}', '${IDS.fieldsOfferingVersion}', 'USD', 24, now() - interval '1 day');
     INSERT INTO courses(id, publisher_id, title, code)
     VALUES ('${IDS.course}', '${IDS.harbor}', 'Harbor studio course', 'HARBOR-STUDIO');
     INSERT INTO course_versions(id, course_id, revision, title, state, published_at)
     VALUES ('${IDS.courseVersion}', '${IDS.course}', 1, 'Harbor studio course v1', 'published', now());`,
  );
}

function value(data: unknown, key: string): string {
  if (!data || typeof data !== 'object') {
    throw new Error(`Expected response data for ${key}.`);
  }
  const result = (data as Record<string, unknown>)[key];
  if (typeof result === 'string' || typeof result === 'number') {
    return String(result);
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
  'Phase 02 closure: consent, funding, marketplace, subscription, completion',
  {
    skip:
      process.env['BECOMUNA_DISPOSABLE'] === '1'
        ? false
        : 'disposable database not requested',
  },
  async () => {
    resetDatabase();
    const subjects = new Map([
      ['identity-token-learner-a', 'learner-a'],
      ['identity-token-finance-a', 'finance-a'],
      ['identity-token-staff-a', 'staff-a'],
      ['identity-token-outsider', 'outsider'],
      ['identity-token-teacher-a', 'teacher-a'],
    ]);
    const verifier: IdentityVerifier = {
      verify(token) {
        const subject = subjects.get(token);
        if (!subject) {
          throw new Error(`Unexpected identity token ${token}`);
        }
        return Promise.resolve({
          issuer: ISSUER,
          subject,
          expiresAt: new Date(Date.now() + 60_000),
          emailVerified: false,
        });
      },
    };
    const database = createDatabase({
      connectionString: runtimeUrl,
      runtimeRole: 'becomuna_api_runtime',
      appRole: 'becomuna_app',
      databaseName: DATABASE,
      poolMax: 3,
    });
    const app = await createApp(
      loadConfig({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: '3000',
        LOG_LEVEL: 'fatal',
        DATABASE_URL: runtimeUrl,
        DATABASE_NAME: DATABASE,
        DB_POOL_MAX: '3',
      }),
      { database, verifier },
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    if (!address || typeof address === 'string') {
      throw new Error('API did not bind to a TCP port.');
    }
    const credentials = credentialStore();
    const client = createBecomunaClient({
      baseUrl: `http://127.0.0.1:${address.port}`,
      accessToken: credentials.accessToken,
    });
    const signIn = async (token: string) => {
      const opened = await client.POST('/api/v1/auth/sessions', {
        body: { idToken: token },
      });
      assert.equal(opened.response.status, 201);
      credentials.replace(opened.data?.credential ?? '');
    };

    try {
      await signIn('identity-token-staff-a');
      const registration = await client.POST(
        '/api/v1/classes/{classId}/registration',
        {
          params: { path: { classId: IDS.reading } },
          body: {
            open: true,
            audience: 'open',
            idempotencyKey: 'phase02-reading-registration',
          },
        },
      );
      assert.equal(registration.response.status, 200);
      assert.equal(value(registration.data, 'state'), 'open');

      const consentPolicy = await client.POST(
        '/api/v1/classes/{classId}/registration/consent-policy',
        {
          params: { path: { classId: IDS.reading } },
          body: {
            consentVersion: CONSENT_VERSION,
            consentText: CONSENT_TEXT,
            consentDigest: CONSENT_DIGEST,
            idempotencyKey: 'phase02-reading-consent-policy',
          },
        },
      );
      assert.equal(consentPolicy.response.status, 200);
      assert.equal(value(consentPolicy.data, 'consentDigest'), CONSENT_DIGEST);
      assert.equal(
        psql(
          DATABASE,
          `SELECT consent_version || '|' || consent_digest
           FROM registration_windows
           WHERE id='${value(consentPolicy.data, 'windowId')}'`,
        ).trim(),
        `${CONSENT_VERSION}|${CONSENT_DIGEST}`,
      );

      const deniedWithoutConsent = await client.POST(
        '/api/v1/class-enrollments',
        {
          body: {
            classId: IDS.reading,
            personId: IDS.uma,
            creditMode: 'noncredit',
            idempotencyKey: 'phase02-uma-enroll-denied',
          },
        },
      );
      assert.equal(deniedWithoutConsent.response.status, 422);
      assert.equal(
        becomunaError(deniedWithoutConsent.error)?.code,
        'invalid_precondition',
      );

      await signIn('identity-token-outsider');
      const consentBefore = await client.GET(
        '/api/v1/classes/{classId}/registration/people/{personId}',
        { params: { path: { classId: IDS.reading, personId: IDS.uma } } },
      );
      assert.equal(consentBefore.response.status, 200);
      assert.equal(consentBefore.data?.consentVersion, CONSENT_VERSION);
      assert.equal(consentBefore.data?.consentText, CONSENT_TEXT);
      assert.equal(consentBefore.data?.consentDigest, CONSENT_DIGEST);
      assert.equal(consentBefore.data?.currentConsentId, null);
      const accepted = await client.POST('/api/v1/enrollment-consents', {
        body: {
          personId: IDS.uma,
          classId: IDS.reading,
          consentVersion: CONSENT_VERSION,
          consentDigest: CONSENT_DIGEST,
          acceptedConsent: true,
          idempotencyKey: 'phase02-uma-consent',
        },
      });
      assert.equal(accepted.response.status, 200);
      const consentId = value(accepted.data, 'consentId');
      assert.equal(
        psql(
          DATABASE,
          `SELECT decision || '|' || purpose || '|' || is_current::text
           FROM consents WHERE id='${consentId}'`,
        ).trim(),
        'granted|class_enrollment|true',
      );

      const consentAfter = await client.GET(
        '/api/v1/classes/{classId}/registration/people/{personId}',
        { params: { path: { classId: IDS.reading, personId: IDS.uma } } },
      );
      assert.equal(consentAfter.response.status, 200);
      assert.equal(consentAfter.data?.currentConsentId, consentId);
      const enrolled = await client.POST('/api/v1/class-enrollments', {
        body: {
          classId: IDS.reading,
          personId: IDS.uma,
          creditMode: 'noncredit',
          idempotencyKey: 'phase02-uma-enroll',
        },
      });
      assert.equal(enrolled.response.status, 200);
      const umaEnrollment = value(enrolled.data, 'classEnrollmentId');
      assert.equal(
        psql(
          DATABASE,
          `SELECT consent_id::text || '|' || state
           FROM class_enrollments WHERE id='${umaEnrollment}'`,
        ).trim(),
        `${consentId}|active`,
      );

      await signIn('identity-token-finance-a');
      const opportunity = await client.POST('/api/v1/funding-opportunities', {
        body: {
          sponsorId: IDS.harbor,
          reference: 'PHASE02-SCHOLARSHIP',
          title: 'Harbor Phase 02 scholarship',
          amount: '250.00',
          currency: 'USD',
          idempotencyKey: 'phase02-funding-opportunity',
        },
      });
      assert.equal(opportunity.response.status, 200);
      const opportunityId = value(opportunity.data, 'opportunityId');
      assert.equal(value(opportunity.data, 'state'), 'open');

      await signIn('identity-token-staff-a');
      const application = await client.POST('/api/v1/funding-applications', {
        body: {
          opportunityId,
          applicantOrganizationId: IDS.harbor,
          amount: '200.00',
          currency: 'USD',
          idempotencyKey: 'phase02-funding-application',
        },
      });
      assert.equal(application.response.status, 200);
      const applicationId = value(application.data, 'applicationId');
      assert.equal(
        psql(
          DATABASE,
          `SELECT state || '|' || amount::text
           FROM funding_applications WHERE id='${applicationId}'`,
        ).trim(),
        'submitted|200.000000',
      );

      await signIn('identity-token-finance-a');
      const award = await client.POST(
        '/api/v1/funding-applications/{applicationId}/award',
        {
          params: { path: { applicationId } },
          body: {
            deploymentId: IDS.harborDeployment,
            amount: '200.00',
            learnerId: IDS.ada,
            quantity: '200.00',
            unit: 'money',
            idempotencyKey: 'phase02-funding-award',
          },
        },
      );
      assert.equal(award.response.status, 200);
      const allocationId = value(award.data, 'allocationId');
      const benefitId = value(award.data, 'benefitId');
      assert.equal(
        psql(
          DATABASE,
          `SELECT a.state || '|' || f.amount::text || '|' || b.authorized_quantity::text
           FROM funding_awards a
           JOIN funding_allocations f ON f.award_id=a.id
           JOIN learner_benefits b ON b.id='${benefitId}'
           WHERE f.id='${allocationId}'`,
        ).trim(),
        'active|200.000000|200.000000',
      );

      // The learner sees it; nobody else does.
      const funding = async () => {
        const result = await client.GET('/api/v1/me/funding');
        assert.equal(result.response.status, 200);
        return result.data?.items.find((item) => item.id === benefitId);
      };
      assert.equal(await funding(), undefined);
      await signIn('identity-token-learner-a');
      const mine = await funding();
      assert.deepEqual(
        [mine?.unit, mine?.currency, mine?.quantity, mine?.remaining],
        ['money', 'USD', '200.000000', '200.000000'],
      );
      assert.equal(mine?.forName, null);
      assert.ok(mine?.sponsorName && mine.programName);
      await signIn('identity-token-finance-a');

      const claim = await client.POST('/api/v1/funding-claims', {
        body: {
          allocationId,
          amount: '150.00',
          idempotencyKey: 'phase02-funding-claim',
        },
      });
      assert.equal(claim.response.status, 200);
      const claimId = value(claim.data, 'claimId');
      assert.equal(value(claim.data, 'state'), 'submitted');

      const disbursement = await client.POST(
        '/api/v1/funding-claims/{claimId}/disbursements',
        {
          params: { path: { claimId } },
          body: {
            amount: '150.00',
            reference: 'phase02-disbursement-1',
            idempotencyKey: 'phase02-funding-disbursement',
          },
        },
      );
      assert.equal(disbursement.response.status, 200);
      assert.equal(value(disbursement.data, 'state'), 'received');
      assert.equal(
        psql(
          DATABASE,
          `SELECT c.state || '|' || d.state || '|' || d.amount::text
           FROM funding_claims c
           JOIN funding_disbursements d ON d.claim_id=c.id
           WHERE c.id='${claimId}'`,
        ).trim(),
        'approved|received|150.000000',
      );

      const license = await client.POST('/api/v1/content-licenses', {
        body: {
          courseVersionId: IDS.courseVersion,
          licenseeId: IDS.harbor,
          validFrom: new Date(Date.now() - 60_000).toISOString(),
          validTo: new Date(
            Date.now() + 90 * 24 * 60 * 60 * 1000,
          ).toISOString(),
          idempotencyKey: 'phase02-content-license',
        },
      });
      assert.equal(license.response.status, 200);
      assert.equal(value(license.data, 'status'), 'active');
      assert.equal(
        psql(
          DATABASE,
          `SELECT status FROM content_licenses
           WHERE id='${value(license.data, 'licenseId')}'`,
        ).trim(),
        'active',
      );

      await signIn('identity-token-staff-a');
      const serviceRequest = await client.POST(
        '/api/v1/professional-service-requests',
        {
          body: {
            operationId: IDS.harborOperation,
            deploymentId: IDS.harborDeployment,
            learnerId: IDS.ada,
            summary: 'Phase 02 tutoring engagement',
            idempotencyKey: 'phase02-pro-request',
          },
        },
      );
      assert.equal(serviceRequest.response.status, 200);
      const requestId = value(serviceRequest.data, 'requestId');

      const match = () =>
        client.POST(
          '/api/v1/professional-service-requests/{requestId}/engagements',
          {
            params: { path: { requestId } },
            body: {
              providerId: IDS.grace,
              ownerId: IDS.harbor,
              rate: '75.00',
              currency: 'USD',
              idempotencyKey: 'phase02-pro-match',
            },
          },
        );
      // Naming someone does not make them a verified provider.
      const unverified = await match();
      assert.equal(unverified.response.status, 422);
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM professional_qualifications WHERE person_id='${IDS.grace}'`,
        ).trim(),
        '0',
      );
      const qualify = (verifiedBy: string, state: string, ends: string) =>
        psql(
          DATABASE,
          `DELETE FROM professional_qualifications WHERE person_id='${IDS.grace}';
           INSERT INTO professional_qualifications(id,person_id,organization_id,kind,title,issuer,
             valid_from,valid_to,state,recorded_by,verified_by,verified_at)
           VALUES(gen_random_uuid(),'${IDS.grace}','${IDS.harbor}','certification','Tutor','State board',
             now()-interval '1 year',${ends},'${state}','${verifiedBy}','${verifiedBy}',now());`,
        );
      for (const [by, state, ends] of [
        [IDS.fern, 'pending', 'NULL'],
        [IDS.fern, 'verified', "now()-interval '1 day'"],
        [IDS.grace, 'verified', 'NULL'],
      ] as const) {
        qualify(by, state, ends);
        assert.equal((await match()).response.status, 422);
      }
      qualify(IDS.fern, 'verified', 'NULL');
      const engagement = await match();
      assert.equal(engagement.response.status, 200);
      const engagementId = value(engagement.data, 'engagementId');
      assert.equal(value(engagement.data, 'state'), 'accepted');
      assert.equal(value((await match()).data, 'engagementId'), engagementId);

      const complete = (amount: string, idempotencyKey: string) =>
        client.POST(
          '/api/v1/professional-engagements/{engagementId}/completion',
          {
            params: { path: { engagementId } },
            body: { quantity: '1.00', amount, idempotencyKey },
          },
        );
      const overpaid = await complete('750.00', 'phase02-pro-overpaid');
      assert.equal(overpaid.response.status, 422);

      const completedEngagement = await complete(
        '75.00',
        'phase02-pro-complete',
      );
      assert.equal(completedEngagement.response.status, 200);
      assert.equal(value(completedEngagement.data, 'state'), 'delivered');
      const repeated = await complete('75.00', 'phase02-pro-complete');
      assert.equal(
        value(repeated.data, 'earningId'),
        value(completedEngagement.data, 'earningId'),
      );
      const paidTwice = await complete('75.00', 'phase02-pro-second');
      assert.equal(paidTwice.response.status, 422);
      assert.equal(
        psql(
          DATABASE,
          `SELECT e.state || '|' || r.state || '|' || earn.amount::text
           FROM professional_service_engagements e
           JOIN professional_service_requests r ON r.id=e.request_id
           JOIN professional_service_earnings earn ON earn.engagement_id=e.id
           WHERE e.id='${engagementId}'`,
        ).trim(),
        'delivered|fulfilled|75.000000',
      );

      const policy = await client.POST('/api/v1/completion-policies', {
        body: {
          ownerId: IDS.harbor,
          code: 'phase02-noncredit',
          revision: 1,
          requiresCourseCompletion: false,
          requiresVerifiedTime: false,
          rules: { recognition: 'noncredit' },
          idempotencyKey: 'phase02-completion-policy',
        },
      });
      assert.equal(policy.response.status, 200);
      const policyId = value(policy.data, 'policyId');
      assert.equal(value(policy.data, 'state'), 'published');

      const adopted = await client.POST(
        '/api/v1/classes/{classId}/completion-policy-adoptions',
        {
          params: { path: { classId: 'f1000000-0000-4000-8000-000000000030' } },
          body: {
            policyId,
            idempotencyKey: 'phase02-completion-adoption',
          },
        },
      );
      assert.equal(adopted.response.status, 200);
      assert.equal(value(adopted.data, 'policyId'), policyId);

      const completion = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/completion',
        {
          params: { path: { classEnrollmentId: IDS.writingEnrollment } },
          body: {
            policyId,
            result: { status: 'completed', credit: false },
            idempotencyKey: 'phase02-class-completion',
          },
        },
      );
      assert.equal(completion.response.status, 200);
      assert.equal(value(completion.data, 'kind'), 'completion');
      assert.equal(
        psql(
          DATABASE,
          `SELECT ce.state || '|' || o.kind || '|' || o.is_current::text
           FROM class_enrollments ce
           JOIN class_outcomes o ON o.class_enrollment_id=ce.id AND o.is_current
           WHERE ce.id='${IDS.writingEnrollment}'`,
        ).trim(),
        'completed|completion|true',
      );

      // Undoing keeps the record and reopens the enrollment; the teacher of
      // the class then sees who is ready and records it again.
      const classPath = {
        path: { classId: 'f1000000-0000-4000-8000-000000000030' },
      };
      const enrollmentPath = {
        path: { classEnrollmentId: IDS.writingEnrollment },
      };
      const readCompletion = () =>
        client.GET('/api/v1/classes/{classId}/completion', {
          params: classPath,
        });
      const readLearners = () =>
        client.GET('/api/v1/classes/{classId}/completion-learners', {
          params: classPath,
        });
      const undo = (reason: string, key: string) =>
        client.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/completion-reversal',
          {
            params: enrollmentPath,
            body: {
              outcomeId: value(completion.data, 'outcomeId'),
              reason,
              idempotencyKey: key,
            },
          },
        );
      const record = (result: Record<string, unknown>, key: string) =>
        client.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/completion',
          {
            params: enrollmentPath,
            body: { policyId, result, idempotencyKey: key },
          },
        );
      const managed = await readCompletion();
      assert.equal(managed.response.status, 200);
      assert.equal(managed.data?.canManage, true);
      assert.equal(managed.data?.policy?.policyId, policyId);
      assert.ok(
        managed.data?.policyOptions.some((item) => item.policyId === policyId),
      );
      const blank = await undo('   ', 'phase02-undo-blank');
      assert.equal(blank.response.status, 422);
      assert.equal(
        becomunaError(blank.error)?.message,
        'Enter why you are undoing this.',
      );
      const undone = await undo('Wrong learner', 'phase02-undo');
      assert.equal(undone.response.status, 200);
      assert.equal(undone.data?.state, 'active');
      const replayed = await undo('Wrong learner', 'phase02-undo');
      assert.equal(replayed.data?.reversalId, undone.data?.reversalId);
      const stale = await undo('Again', 'phase02-undo-again');
      assert.equal(stale.response.status, 409);

      await signIn('identity-token-teacher-a');
      const taught = await readCompletion();
      assert.equal(taught.data?.canManage, false);
      assert.equal(taught.data?.policy?.policyId, policyId);
      assert.deepEqual(taught.data?.policyOptions, []);
      const ready = await readLearners();
      const learner = ready.data?.items.find(
        (item) => item.classEnrollmentId === IDS.writingEnrollment,
      );
      assert.deepEqual(learner?.evidence?.missing, []);
      assert.equal(learner?.completion, null);
      assert.ok(learner?.reversedAt);
      assert.equal(learner?.reversalReason, null);
      const detailed = await record({ credit: true }, 'phase02-teacher-detail');
      assert.equal(detailed.response.status, 404);
      const taughtRecord = await record({}, 'phase02-teacher-record');
      assert.equal(taughtRecord.response.status, 200);
      const taughtUndo = await undo('Mine', 'phase02-teacher-undo');
      assert.equal(taughtUndo.response.status, 404);
      assert.equal(
        psql(
          DATABASE,
          `SELECT ce.state || '|' || count(o.*) || '|' || count(*) FILTER (WHERE o.is_current)
           FROM class_enrollments ce
           JOIN class_outcomes o ON o.class_enrollment_id=ce.id AND o.kind='completion'
           WHERE ce.id='${IDS.writingEnrollment}' GROUP BY ce.state`,
        ).trim(),
        'completed|2|1',
      );
      for (const token of [
        'identity-token-outsider',
        'identity-token-learner-a',
      ]) {
        await signIn(token);
        assert.equal((await readCompletion()).response.status, 404);
        assert.equal((await readLearners()).response.status, 404);
        assert.equal(
          (await record({}, `phase02-${token}`)).response.status,
          404,
        );
      }

      await signIn('identity-token-learner-a');
      // Nobody can start a subscription; one that exists can still be ended.
      assert.equal(
        psql(
          DATABASE,
          `SELECT has_function_privilege('becomuna_app',
             'becomuna_auth.issue_subscription(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz)','EXECUTE')`,
        ).trim(),
        'f',
      );
      const subscriptionId = 'f8000000-0000-4000-8000-000000000199';
      psql(
        DATABASE,
        `INSERT INTO subscriptions(id,payer_person_id,price_id,state,starts_at,ends_at)
         VALUES ('${subscriptionId}','${IDS.ada}','${IDS.subscriptionPrice}','active',now()-interval '1 minute',now()+interval '30 days')`,
      );

      const cancelled = await client.POST(
        '/api/v1/subscriptions/{subscriptionId}/cancellation',
        {
          params: { path: { subscriptionId } },
        },
      );
      assert.equal(cancelled.response.status, 200);
      assert.equal(value(cancelled.data, 'state'), 'cancelled');
      assert.equal(
        psql(
          DATABASE,
          `SELECT state FROM subscriptions WHERE id='${subscriptionId}'`,
        ).trim(),
        'cancelled',
      );
    } finally {
      await app.close();
    }
  },
);
