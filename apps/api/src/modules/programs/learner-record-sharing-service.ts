import type { Database } from '../../foundation/database.js';
import {
  requireTeacherWorkspace,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import { requireVisibleResult } from '../../foundation/errors.js';
import { instant } from '../../foundation/http.js';
import * as repository from './repository.js';
import { idFor } from './command-id.js';

/**
 * Learner-record sharing: the learner, or a guardian whose authority covers
 * instruction, lets one of the class's teachers read the learner record for a
 * bounded time, and can end it. Enrollment alone never grants that access.
 */
export function createLearnerRecordSharingService(database: Database) {
  return {
    share(
      credential: string,
      classEnrollmentId: string,
      body: { granteeId: string; validTo: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const shared = requireVisibleResult(
            (
              await repository.shareLearnerRecord(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                grantId: idFor(
                  'learner-record-share',
                  body.idempotencyKey,
                  classEnrollmentId,
                  body.granteeId,
                ),
                classEnrollmentId,
                granteeId: body.granteeId,
                validTo: body.validTo,
              })
            ).rows,
          );
          return {
            grantId: shared.grant_id,
            consentId: shared.consent_id,
            learnerId: shared.subject_id,
            granteeId: shared.grantee_id,
            classId: shared.class_id,
            validFrom: instant(shared.valid_from),
            validTo: instant(shared.valid_to),
          };
        },
      );
    },
    revoke(credential: string, grantId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const revoked = requireVisibleResult(
            (
              await repository.revokeLearnerRecordShare(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                grantId,
              })
            ).rows,
          );
          return {
            grantId: revoked.grant_id,
            revokedAt: instant(revoked.revoked_at),
          };
        },
      );
    },
    list(credential: string, learnerId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const rows = (
            await repository.listLearnerRecordShares(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              learnerId,
            })
          ).rows;
          return {
            items: rows.map((row) => ({
              grantId: row.grant_id,
              classId: row.class_id,
              classTitle: row.class_title,
              granteeId: row.grantee_id,
              granteeName: `${row.grantee_given_name} ${row.grantee_family_name}`,
              validFrom: instant(row.valid_from),
              validTo: instant(row.valid_to),
              revokedAt: row.revoked_at ? instant(row.revoked_at) : null,
              state: row.state,
            })),
          };
        },
      );
    },
    /** Only what `share` would accept now, so a form offers nothing else. */
    options(credential: string, learnerId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const rows = (
            await repository.listLearnerRecordShareOptions(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              learnerId,
            })
          ).rows;
          return {
            items: rows.map((row) => ({
              classEnrollmentId: row.class_enrollment_id,
              classId: row.class_id,
              classTitle: row.class_title,
              granteeId: row.grantee_id,
              granteeName: `${row.grantee_given_name} ${row.grantee_family_name}`,
              latestValidTo: instant(row.latest_valid_to),
            })),
          };
        },
      );
    },
    /** A teacher's own shares in one class, never another teacher's. */
    mine(credential: string, classId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          await requireTeacherWorkspace(sql, principal, classId);
          const rows = (
            await repository.listMyClassRecordShares(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              classId,
            })
          ).rows;
          return {
            items: rows.map((row) => ({
              grantId: row.grant_id,
              learnerId: row.learner_id,
              validFrom: instant(row.valid_from),
              validTo: instant(row.valid_to),
            })),
          };
        },
      );
    },
  };
}
