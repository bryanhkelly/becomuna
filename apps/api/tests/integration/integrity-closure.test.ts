import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { becomunaError } from '../../../../packages/sdk/src/index.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const DATABASE = 'becomuna_test_integrity';

const IDS = {
  harbor: 'f1000000-0000-4000-8000-000000000001',
  harborOperation: 'f1000000-0000-4000-8000-000000000006',
  harborDeployment: 'f1000000-0000-4000-8000-000000000010',
  writing: 'f1000000-0000-4000-8000-000000000030',
  writingEnrollment: 'f1000000-0000-4000-8000-000000000035',
  ada: 'f1000000-0000-4000-8000-000000000020',
  uma: 'f1000000-0000-4000-8000-000000000027',
} as const;

const CONSENT_VERSION = 'integrity-enrollment-v1';
const CONSENT_TEXT =
  'Harbor enrollment consent for integrity verification covering instruction, records, and contact.';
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
  'integrity closure: reserved-seat consent, transfer, completion, funding',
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

    const starts = new Date(Date.now() - 86_400_000).toISOString();
    const ends = new Date(Date.now() + 86_400_000 * 30).toISOString();

    try {
      await signIn('staff-a');
      const seatClass = await client.POST('/api/v1/classes', {
        body: {
          deploymentId: IDS.harborDeployment,
          title: 'Consent claim studio',
          deliveryMode: 'facilitated',
          capacity: 1,
          startsAt: starts,
          endsAt: ends,
          sessionCount: 1,
          idempotencyKey: 'integrity-seat-class',
        },
      });
      assert.equal(seatClass.response.status, 200);
      const classId = value(seatClass.data, 'classId');
      const opened = await client.POST(
        '/api/v1/classes/{classId}/registration',
        {
          params: { path: { classId } },
          body: {
            open: true,
            audience: 'open',
            idempotencyKey: 'integrity-seat-open',
          },
        },
      );
      assert.equal(opened.response.status, 200);
      const policy = await client.POST(
        '/api/v1/classes/{classId}/registration/consent-policy',
        {
          params: { path: { classId } },
          body: {
            consentVersion: CONSENT_VERSION,
            consentText: CONSENT_TEXT,
            consentDigest: CONSENT_DIGEST,
            idempotencyKey: 'integrity-seat-consent-policy',
          },
        },
      );
      assert.equal(policy.response.status, 200);

      await signIn('outsider');
      const hold = await client.POST('/api/v1/seat-reservations', {
        body: {
          personId: IDS.uma,
          classId,
          creditMode: 'noncredit',
          idempotencyKey: 'integrity-uma-hold',
        },
      });
      assert.equal(hold.response.status, 200, JSON.stringify(hold.error));
      const reservationId = value(hold.data, 'reservationId');

      const denied = await client.POST(
        '/api/v1/seat-reservations/{reservationId}/claim',
        {
          params: { path: { reservationId } },
          body: {
            personId: IDS.uma,
            creditMode: 'noncredit',
            idempotencyKey: 'integrity-uma-claim-denied',
          },
        },
      );
      assert.equal(denied.response.status, 422);
      assert.equal(becomunaError(denied.error)?.code, 'invalid_precondition');
      assert.equal(
        psql(
          `SELECT state FROM seat_reservations WHERE id='${reservationId}'`,
        ).trim(),
        'held',
      );
      assert.equal(
        psql(
          `SELECT count(*) FROM class_enrollments WHERE class_id='${classId}'`,
        ).trim(),
        '0',
      );

      const accepted = await client.POST('/api/v1/enrollment-consents', {
        body: {
          personId: IDS.uma,
          classId,
          consentVersion: CONSENT_VERSION,
          consentDigest: CONSENT_DIGEST,
          acceptedConsent: true,
          idempotencyKey: 'integrity-uma-consent',
        },
      });
      assert.equal(
        accepted.response.status,
        200,
        JSON.stringify(accepted.error),
      );
      const consentId = value(accepted.data, 'consentId');

      const claimed = await client.POST(
        '/api/v1/seat-reservations/{reservationId}/claim',
        {
          params: { path: { reservationId } },
          body: {
            personId: IDS.uma,
            creditMode: 'noncredit',
            idempotencyKey: 'integrity-uma-claim',
          },
        },
      );
      assert.equal(claimed.response.status, 200, JSON.stringify(claimed.error));
      const enrollmentId = value(claimed.data, 'classEnrollmentId');
      assert.equal(
        psql(
          `SELECT consent_id::text || '|' || state FROM class_enrollments WHERE id='${enrollmentId}'`,
        ).trim(),
        `${consentId}|active`,
      );

      const replay = await client.POST(
        '/api/v1/seat-reservations/{reservationId}/claim',
        {
          params: { path: { reservationId } },
          body: {
            personId: IDS.uma,
            creditMode: 'noncredit',
            idempotencyKey: 'integrity-uma-claim',
          },
        },
      );
      assert.equal(replay.response.status, 200, JSON.stringify(replay.error));
      assert.equal(value(replay.data, 'classEnrollmentId'), enrollmentId);
      assert.equal(
        psql(
          `SELECT count(*) FROM class_enrollments WHERE class_id='${classId}' AND state='active'`,
        ).trim(),
        '1',
      );

      const revoked = await client.POST(
        '/api/v1/enrollment-consents/{consentId}/revocation',
        {
          params: { path: { consentId } },
          body: { idempotencyKey: 'integrity-uma-revoke' },
        },
      );
      assert.equal(revoked.response.status, 200, JSON.stringify(revoked.error));
      assert.equal(value(revoked.data, 'decision'), 'revoked');
      assert.equal(value(revoked.data, 'priorConsentId'), consentId);
      assert.equal(
        psql(`SELECT decision || '|' || is_current::text FROM consents WHERE id='${consentId}'
           UNION ALL
           SELECT decision || '|' || is_current::text || '|' || supersedes_id::text
           FROM consents WHERE id='${value(revoked.data, 'consentId')}'`).trim(),
        `granted|false\nrevoked|true|${consentId}`,
      );

      await signIn('staff-a');
      const target = await client.POST('/api/v1/classes', {
        body: {
          deploymentId: IDS.harborDeployment,
          title: 'Consent transfer target',
          deliveryMode: 'facilitated',
          capacity: 8,
          startsAt: starts,
          endsAt: ends,
          sessionCount: 1,
          idempotencyKey: 'integrity-transfer-target',
        },
      });
      const targetId = value(target.data, 'classId');
      await client.POST('/api/v1/classes/{classId}/registration', {
        params: { path: { classId: targetId } },
        body: {
          open: true,
          audience: 'open',
          idempotencyKey: 'integrity-transfer-open',
        },
      });
      await client.POST(
        '/api/v1/classes/{classId}/registration/consent-policy',
        {
          params: { path: { classId: targetId } },
          body: {
            consentVersion: CONSENT_VERSION,
            consentText: CONSENT_TEXT,
            consentDigest: CONSENT_DIGEST,
            idempotencyKey: 'integrity-transfer-policy',
          },
        },
      );
      const blocked = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/transfer',
        {
          params: { path: { classEnrollmentId: enrollmentId } },
          body: {
            targetClassId: targetId,
            idempotencyKey: 'integrity-transfer-blocked',
          },
        },
      );
      assert.equal(blocked.response.status, 422);
      assert.equal(
        psql(
          `SELECT state FROM class_enrollments WHERE id='${enrollmentId}'`,
        ).trim(),
        'active',
      );

      await signIn('outsider');
      const renewed = await client.POST('/api/v1/enrollment-consents', {
        body: {
          personId: IDS.uma,
          classId: targetId,
          consentVersion: CONSENT_VERSION,
          consentDigest: CONSENT_DIGEST,
          acceptedConsent: true,
          idempotencyKey: 'integrity-uma-renew',
        },
      });
      assert.equal(renewed.response.status, 200, JSON.stringify(renewed.error));
      const renewedId = value(renewed.data, 'consentId');
      await signIn('staff-a');
      const transferred = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/transfer',
        {
          params: { path: { classEnrollmentId: enrollmentId } },
          body: {
            targetClassId: targetId,
            idempotencyKey: 'integrity-transfer',
          },
        },
      );
      assert.equal(
        transferred.response.status,
        200,
        JSON.stringify(transferred.error),
      );
      const transferredId = value(transferred.data, 'classEnrollmentId');
      assert.equal(
        psql(
          `SELECT consent_id::text FROM class_enrollments WHERE id='${transferredId}'`,
        ).trim(),
        renewedId,
      );

      psql(`UPDATE consents SET is_current=false WHERE id='${renewedId}' AND is_current;
         INSERT INTO consents(id,subject_id,actor_id,purpose,policy_revision,decision,
           recorded_at,is_current,supersedes_id,expires_at,consent_scope_id)
         SELECT gen_random_uuid(),subject_id,actor_id,purpose,policy_revision,decision,
           now(),true,id,now()+interval '100 milliseconds',consent_scope_id
         FROM consents WHERE id='${renewedId}';
         SELECT pg_sleep(0.15)`);
      const repeatClass = await client.POST('/api/v1/classes', {
        body: {
          deploymentId: IDS.harborDeployment,
          title: 'Expired consent repeat',
          deliveryMode: 'facilitated',
          capacity: 8,
          startsAt: starts,
          endsAt: ends,
          sessionCount: 1,
          idempotencyKey: 'integrity-expired-class',
        },
      });
      const expiredClassId = value(repeatClass.data, 'classId');
      await client.POST('/api/v1/classes/{classId}/registration', {
        params: { path: { classId: expiredClassId } },
        body: {
          open: true,
          audience: 'open',
          idempotencyKey: 'integrity-expired-open',
        },
      });
      await client.POST(
        '/api/v1/classes/{classId}/registration/consent-policy',
        {
          params: { path: { classId: expiredClassId } },
          body: {
            consentVersion: CONSENT_VERSION,
            consentText: CONSENT_TEXT,
            consentDigest: CONSENT_DIGEST,
            idempotencyKey: 'integrity-expired-policy',
          },
        },
      );
      const expiredTransfer = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/transfer',
        {
          params: { path: { classEnrollmentId: transferredId } },
          body: {
            targetClassId: expiredClassId,
            idempotencyKey: 'integrity-expired-transfer',
          },
        },
      );
      assert.equal(expiredTransfer.response.status, 422);

      const strict = await client.POST('/api/v1/completion-policies', {
        body: {
          ownerId: IDS.harbor,
          code: 'integrity-time',
          revision: 1,
          requiresCourseCompletion: false,
          requiresVerifiedTime: true,
          minimumVerifiedMinutes: 30,
          rules: { recognition: 'verified-time' },
          idempotencyKey: 'integrity-time-policy',
        },
      });
      assert.equal(strict.response.status, 200, JSON.stringify(strict.error));
      const strictId = value(strict.data, 'policyId');
      assert.deepEqual(
        JSON.parse(
          psql(
            `SELECT rules FROM completion_policy_versions WHERE id='${strictId}'`,
          ),
        ),
        { recognition: 'verified-time' },
      );
      const adoptedStrict = await client.POST(
        '/api/v1/classes/{classId}/completion-policy-adoptions',
        {
          params: { path: { classId: IDS.writing } },
          body: {
            policyId: strictId,
            idempotencyKey: 'integrity-time-adoption',
          },
        },
      );
      assert.equal(adoptedStrict.response.status, 200);
      const adopt = (body: {
        policyId: string;
        validFrom?: string;
        idempotencyKey: string;
      }) =>
        client.POST('/api/v1/classes/{classId}/completion-policy-adoptions', {
          params: { path: { classId: IDS.writing } },
          body,
        });
      const adoptedAgain = await adopt({
        policyId: strictId,
        idempotencyKey: 'integrity-time-adoption',
      });
      assert.equal(
        adoptedAgain.response.status,
        200,
        JSON.stringify(adoptedAgain.error),
      );
      assert.deepEqual(adoptedAgain.data, adoptedStrict.data);
      const adoptedWithDate = await adopt({
        policyId: strictId,
        validFrom: '2026-01-01T00:00:00.000Z',
        idempotencyKey: 'integrity-time-adoption',
      });
      assert.equal(adoptedWithDate.response.status, 409);
      const foreignPolicy = 'f4000000-0000-4000-8000-000000000221';
      psql(`INSERT INTO completion_policy_versions(id, owner_id, code, revision,
           requires_course_completion, requires_verified_time, rules, state)
         SELECT '${foreignPolicy}', id, 'integrity-foreign', 1, false, false, '{}', 'published'
         FROM organizations WHERE id <> '${IDS.harbor}' ORDER BY id LIMIT 1`);
      const adoptedForeign = await adopt({
        policyId: foreignPolicy,
        idempotencyKey: 'integrity-foreign-adoption',
      });
      assert.equal(adoptedForeign.response.status, 422);
      assert.equal(
        psql(
          `SELECT count(*) FROM class_completion_policies WHERE policy_version_id IN ('${foreignPolicy}', '${strictId}')`,
        ).trim(),
        '1',
      );
      const unmet = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/completion',
        {
          params: { path: { classEnrollmentId: IDS.writingEnrollment } },
          body: {
            policyId: strictId,
            result: { status: 'completed' },
            idempotencyKey: 'integrity-unmet-completion',
          },
        },
      );
      assert.equal(unmet.response.status, 422);
      assert.equal(
        psql(
          `SELECT state FROM class_enrollments WHERE id='${IDS.writingEnrollment}'`,
        ).trim(),
        'active',
      );

      const loose = await client.POST('/api/v1/completion-policies', {
        body: {
          ownerId: IDS.harbor,
          code: 'integrity-open',
          revision: 1,
          requiresCourseCompletion: false,
          requiresVerifiedTime: false,
          rules: { recognition: 'noncredit' },
          idempotencyKey: 'integrity-open-policy',
        },
      });
      const looseId = value(loose.data, 'policyId');
      const wrongClass = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/completion',
        {
          params: { path: { classEnrollmentId: IDS.writingEnrollment } },
          body: {
            policyId: looseId,
            result: { status: 'completed' },
            idempotencyKey: 'integrity-unadopted',
          },
        },
      );
      assert.equal(wrongClass.response.status, 422);

      await client.POST(
        '/api/v1/classes/{classId}/completion-policy-adoptions',
        {
          params: { path: { classId: IDS.writing } },
          body: {
            policyId: looseId,
            idempotencyKey: 'integrity-open-adoption',
          },
        },
      );
      const completed = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/completion',
        {
          params: { path: { classEnrollmentId: IDS.writingEnrollment } },
          body: {
            policyId: looseId,
            result: { callerStatus: 'ignored' },
            idempotencyKey: 'integrity-completion',
          },
        },
      );
      assert.equal(
        completed.response.status,
        200,
        JSON.stringify(completed.error),
      );
      const outcomeId = value(completed.data, 'outcomeId');
      const corrected = await client.POST(
        '/api/v1/class-enrollments/{classEnrollmentId}/completion',
        {
          params: { path: { classEnrollmentId: IDS.writingEnrollment } },
          body: {
            policyId: looseId,
            result: { recognition: 'corrected' },
            idempotencyKey: 'integrity-completion-correction',
          },
        },
      );
      assert.equal(corrected.response.status, 200);
      const correctedId = value(corrected.data, 'outcomeId');
      assert.deepEqual(
        JSON.parse(
          psql(`SELECT jsonb_agg(jsonb_build_object('id', id, 'result', result)
               ORDER BY decided_at) FROM class_outcomes
               WHERE class_enrollment_id='${IDS.writingEnrollment}'`),
        ),
        [
          { id: outcomeId, result: { callerStatus: 'ignored' } },
          { id: correctedId, result: { recognition: 'corrected' } },
        ],
      );
      assert.notEqual(correctedId, outcomeId);
      assert.equal(
        psql(`SELECT id::text || '|' || is_current::text FROM class_outcomes
           WHERE class_enrollment_id='${IDS.writingEnrollment}'
           ORDER BY decided_at`).trim(),
        `${outcomeId}|false\n${correctedId}|true`,
      );

      await signIn('finance-a');
      const opportunity = await client.POST('/api/v1/funding-opportunities', {
        body: {
          sponsorId: IDS.harbor,
          reference: 'INTEGRITY-SCHOLARSHIP',
          title: 'Integrity scholarship',
          amount: '250.00',
          currency: 'USD',
          idempotencyKey: 'integrity-funding-opportunity',
        },
      });
      const opportunityId = value(opportunity.data, 'opportunityId');
      await signIn('staff-a');
      const application = await client.POST('/api/v1/funding-applications', {
        body: {
          opportunityId,
          applicantOrganizationId: IDS.harbor,
          amount: '200.00',
          currency: 'USD',
          idempotencyKey: 'integrity-funding-application',
        },
      });
      const applicationId = value(application.data, 'applicationId');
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
            idempotencyKey: 'integrity-funding-award',
          },
        },
      );
      const allocationId = value(award.data, 'allocationId');
      const claim = await client.POST('/api/v1/funding-claims', {
        body: {
          allocationId,
          amount: '150.00',
          idempotencyKey: 'integrity-funding-claim',
        },
      });
      const claimId = value(claim.data, 'claimId');
      const first = await client.POST(
        '/api/v1/funding-claims/{claimId}/disbursements',
        {
          params: { path: { claimId } },
          body: {
            amount: '150.00',
            reference: 'integrity-pay-1',
            idempotencyKey: 'integrity-disbursement-a',
          },
        },
      );
      assert.equal(first.response.status, 200, JSON.stringify(first.error));
      const disbursementId = value(first.data, 'disbursementId');
      const duplicate = await client.POST(
        '/api/v1/funding-claims/{claimId}/disbursements',
        {
          params: { path: { claimId } },
          body: {
            amount: '150.00',
            reference: 'integrity-pay-2',
            idempotencyKey: 'integrity-disbursement-b',
          },
        },
      );
      assert.equal(duplicate.response.status, 409);
      const changed = await client.POST(
        '/api/v1/funding-claims/{claimId}/disbursements',
        {
          params: { path: { claimId } },
          body: {
            amount: '150.00',
            reference: 'integrity-pay-changed',
            idempotencyKey: 'integrity-disbursement-a',
          },
        },
      );
      assert.equal(changed.response.status, 409);
      assert.equal(
        psql(`SELECT count(*) || '|' || reference FROM funding_disbursements
           WHERE claim_id='${claimId}' GROUP BY reference`).trim(),
        `1|integrity-pay-1`,
      );
      assert.equal(disbursementId.length > 0, true);
    } finally {
      await api.close();
    }
  },
);
