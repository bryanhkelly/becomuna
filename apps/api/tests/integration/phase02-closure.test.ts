import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { becomunaError } from '../../../../packages/sdk/src/index.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const DATABASE = 'becomuna_test_phase02';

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

void test(
  'Phase 02 closure: consent, funding, marketplace, subscription, completion',
  disposableRun,
  async () => {
    const api = await startDisposableApi({
      database: DATABASE,
      poolMax: 3,
    });
    const { client } = api;
    const psql = api.database.admin;
    const signIn = async (subject: string) => {
      await api.signIn(subject);
    };
    // Labelled prerequisites with no API operation yet (test-inventory.json).
    psql(`INSERT INTO prices(id, offering_version_id, currency, amount, valid_from)
       VALUES ('${IDS.subscriptionPrice}', '${IDS.fieldsOfferingVersion}', 'USD', 24, now() - interval '1 day');
       INSERT INTO courses(id, publisher_id, title, code)
       VALUES ('${IDS.course}', '${IDS.harbor}', 'Harbor studio course', 'HARBOR-STUDIO');
       INSERT INTO course_versions(id, course_id, revision, title, state, published_at)
       VALUES ('${IDS.courseVersion}', '${IDS.course}', 1, 'Harbor studio course v1', 'published', now());`);

    try {
      await signIn('staff-a');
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
        psql(`SELECT consent_version || '|' || consent_digest
           FROM registration_windows
           WHERE id='${value(consentPolicy.data, 'windowId')}'`).trim(),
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

      await signIn('outsider');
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
        psql(`SELECT decision || '|' || purpose || '|' || is_current::text
           FROM consents WHERE id='${consentId}'`).trim(),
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
        psql(`SELECT consent_id::text || '|' || state
           FROM class_enrollments WHERE id='${umaEnrollment}'`).trim(),
        `${consentId}|active`,
      );

      await signIn('finance-a');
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

      await signIn('staff-a');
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
        psql(`SELECT state || '|' || amount::text
           FROM funding_applications WHERE id='${applicationId}'`).trim(),
        'submitted|200.000000',
      );

      await signIn('finance-a');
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
        psql(`SELECT a.state || '|' || f.amount::text || '|' || b.authorized_quantity::text
           FROM funding_awards a
           JOIN funding_allocations f ON f.award_id=a.id
           JOIN learner_benefits b ON b.id='${benefitId}'
           WHERE f.id='${allocationId}'`).trim(),
        'active|200.000000|200.000000',
      );

      // The learner sees it; nobody else does.
      const funding = async () => {
        const result = await client.GET('/api/v1/me/funding');
        assert.equal(result.response.status, 200);
        return result.data?.items.find((item) => item.id === benefitId);
      };
      assert.equal(await funding(), undefined);
      await signIn('learner-a');
      const mine = await funding();
      assert.deepEqual(
        [mine?.unit, mine?.currency, mine?.quantity, mine?.remaining],
        ['money', 'USD', '200.000000', '200.000000'],
      );
      assert.equal(mine?.forName, null);
      assert.ok(mine?.sponsorName && mine.programName);
      await signIn('finance-a');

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
        psql(`SELECT c.state || '|' || d.state || '|' || d.amount::text
           FROM funding_claims c
           JOIN funding_disbursements d ON d.claim_id=c.id
           WHERE c.id='${claimId}'`).trim(),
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
        psql(`SELECT status FROM content_licenses
           WHERE id='${value(license.data, 'licenseId')}'`).trim(),
        'active',
      );

      await signIn('staff-a');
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
          `SELECT count(*) FROM professional_qualifications WHERE person_id='${IDS.grace}'`,
        ).trim(),
        '0',
      );
      const qualify = (verifiedBy: string, state: string, ends: string) =>
        psql(`DELETE FROM professional_qualifications WHERE person_id='${IDS.grace}';
           INSERT INTO professional_qualifications(id,person_id,organization_id,kind,title,issuer,
             valid_from,valid_to,state,recorded_by,verified_by,verified_at)
           VALUES(gen_random_uuid(),'${IDS.grace}','${IDS.harbor}','certification','Tutor','State board',
             now()-interval '1 year',${ends},'${state}','${verifiedBy}','${verifiedBy}',now());`);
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
        psql(`SELECT e.state || '|' || r.state || '|' || earn.amount::text
           FROM professional_service_engagements e
           JOIN professional_service_requests r ON r.id=e.request_id
           JOIN professional_service_earnings earn ON earn.engagement_id=e.id
           WHERE e.id='${engagementId}'`).trim(),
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
        psql(`SELECT ce.state || '|' || o.kind || '|' || o.is_current::text
           FROM class_enrollments ce
           JOIN class_outcomes o ON o.class_enrollment_id=ce.id AND o.is_current
           WHERE ce.id='${IDS.writingEnrollment}'`).trim(),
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

      await signIn('teacher-a');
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
        psql(`SELECT ce.state || '|' || count(o.*) || '|' || count(*) FILTER (WHERE o.is_current)
           FROM class_enrollments ce
           JOIN class_outcomes o ON o.class_enrollment_id=ce.id AND o.kind='completion'
           WHERE ce.id='${IDS.writingEnrollment}' GROUP BY ce.state`).trim(),
        'completed|2|1',
      );
      for (const token of ['outsider', 'learner-a']) {
        await signIn(token);
        assert.equal((await readCompletion()).response.status, 404);
        assert.equal((await readLearners()).response.status, 404);
        assert.equal(
          (await record({}, `phase02-${token}`)).response.status,
          404,
        );
      }

      await signIn('learner-a');
      // Nobody can start a subscription; one that exists can still be ended.
      assert.equal(
        psql(`SELECT has_function_privilege('becomuna_app',
             'becomuna_auth.issue_subscription(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz)','EXECUTE')`).trim(),
        'f',
      );
      const subscriptionId = 'f8000000-0000-4000-8000-000000000199';
      psql(`INSERT INTO subscriptions(id,payer_person_id,price_id,state,starts_at,ends_at)
         VALUES ('${subscriptionId}','${IDS.ada}','${IDS.subscriptionPrice}','active',now()-interval '1 minute',now()+interval '30 days')`);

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
          `SELECT state FROM subscriptions WHERE id='${subscriptionId}'`,
        ).trim(),
        'cancelled',
      );
    } finally {
      await api.close();
    }
  },
);
