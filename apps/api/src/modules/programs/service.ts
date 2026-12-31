import type { Database } from '../../foundation/database.js';
import {
  requireOperationWorkspace,
  withCommandAttributionBoundary,
  withAttributedPrincipal,
  withSessionSql,
} from '../../foundation/context.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  instant,
  pageOf,
  pageInput,
  parseInstant,
} from '../../foundation/http.js';
import type { RegistrationPolicy } from '../../foundation/registration-policy.js';
import * as repository from './repository.js';
import { idFor } from './command-id.js';

function row<T>(result: { rows: T[] }): T {
  return requireVisibleResult(result.rows);
}

function admissionProjection(item: repository.AdmissionApplicationRow) {
  return {
    applicationId: item.application_id,
    deploymentId: item.deployment_id,
    personId: item.person_id,
    state: item.application_state,
    submittedAt: instant(item.submitted_at),
    decision: item.decision,
    decidedAt: instant(item.decided_at),
    offerId: item.offer_id,
    offerState: item.offer_state,
    offerExpiresAt: instant(item.offer_expires_at),
  };
}

/** A text field of a requirement rule, or null when absent or blank. */
function ruleText(rule: Record<string, unknown>, key: string): string | null {
  const value = rule[key];
  return typeof value === 'string' && value.trim() ? value : null;
}

export function createProgramsService(database: Database) {
  return {
    programs(credential: string, query: { limit?: number; cursor?: string }) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.programs(sql, fetchLimit, after);
        const page = pageOf(rows.rows, limit, (item) => item.id);
        return {
          items: page.items.map((item) => ({
            id: item.id,
            title: item.title,
            status: item.status,
            publisherId: item.publisher_id,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    offerings(credential: string, query: { limit?: number; cursor?: string }) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.offerings(sql, fetchLimit, after);
        const page = pageOf(
          rows.rows,
          limit,
          (item) => item.offering_version_id,
        );
        return {
          items: page.items.map((item) => ({
            offeringId: item.offering_id,
            offeringVersionId: item.offering_version_id,
            programId: item.program_id,
            title: item.title,
            status: item.status,
            versionState: item.version_state,
            revision: item.revision,
            creditEligible: item.credit_eligible,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    deployments(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.deployments(sql, fetchLimit, after);
        const page = pageOf(rows.rows, limit, (item) => item.id);
        return {
          items: page.items.map((item) => ({
            id: item.id,
            name: item.name,
            state: item.state,
            operationId: item.operation_id,
            offeringVersionId: item.offering_version_id,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    deployment(credential: string, deploymentId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const detail = (await repository.deployment(sql, deploymentId)).rows[0];
        if (!detail) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const classes = await repository.deploymentClasses(sql, deploymentId);
        const admission = await repository.deploymentAdmission(
          sql,
          deploymentId,
        );
        const dates = await repository.applicationDates(sql, deploymentId);
        const meetings = await repository.deploymentClassMeetings(
          sql,
          deploymentId,
        );
        return {
          id: detail.id,
          name: detail.name,
          state: detail.state,
          operationId: detail.operation_id,
          offeringId: detail.offering_id,
          offeringVersionId: detail.offering_version_id,
          programId: detail.program_id,
          creditEligible: detail.credit_eligible,
          takesApplications:
            admission?.takes_applications ?? detail.credit_eligible,
          applicationsOpen:
            admission?.applications_open ??
            (detail.credit_eligible && detail.state === 'active'),
          applicationDates: dates
            ? {
                opensAt: instant(dates.opens_at),
                closesAt: instant(dates.closes_at),
                timeZone: dates.time_zone,
                revision: dates.revision,
              }
            : null,
          authorizationState: detail.authorization_state,
          startsAt: instant(detail.starts_at),
          endsAt: instant(detail.ends_at),
          timezone: detail.timezone,
          classes: classes.rows.map((item) => ({
            id: item.id,
            title: item.title,
            state: item.state,
            deliveryMode: item.delivery_mode,
            capacity: item.capacity,
            sessionCount: item.session_count,
            meetings: meetings.get(item.id) ?? null,
          })),
        };
      });
    },
    registration(credential: string, classId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const item = (await repository.registration(sql, classId)).rows[0];
        if (!item) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const dates = await repository.registrationDates(sql, classId);
        const meetings = await repository.classMeetings(sql, classId);
        return {
          meetings: meetings ?? null,
          dates: dates
            ? {
                opensAt: instant(dates.opens_at),
                closesAt: instant(dates.closes_at),
                timeZone: dates.time_zone,
              }
            : null,
          classId: item.class_id,
          title: item.title,
          deliveryMode: item.delivery_mode,
          state: item.state,
          capacity: item.capacity,
          occupied: item.occupied,
          held: item.held,
          remaining: item.remaining,
          windowId: item.window_id,
          windowState: item.window_state,
          audience: item.audience,
          creditEligible: item.credit_eligible,
          entitlementRequired: item.entitlement_required,
          sessionCount: item.session_count,
        };
      });
    },
    agePolicy(credential: string, classId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const item = (await repository.classAgePolicy(sql, classId)).rows[0];
        if (!item) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        return {
          classId: item.class_id,
          ageClassification: item.age_classification,
          authorizedPickupRequired: item.authorized_pickup_required,
          canManage: item.can_manage,
        };
      });
    },
    setAgePolicy(
      credential: string,
      classId: string,
      body: {
        ageClassification: 'adult_only' | 'minor_only' | 'all_ages';
        authorizedPickupRequired: boolean;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const saved = row(
            await repository.setClassAgePolicy(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              classId,
              ageClassification: body.ageClassification,
              authorizedPickupRequired: body.authorizedPickupRequired,
              commandId: idFor(
                'class-age-policy',
                body.idempotencyKey,
                classId,
              ),
            }),
          );
          return {
            classId: saved['class_id'],
            ageClassification: saved['age_classification'],
            authorizedPickupRequired: saved['authorized_pickup_required'],
            idempotencyKey: body.idempotencyKey,
          };
        },
      );
    },
    registrationReadback(
      credential: string,
      classId: string,
      personId: string,
    ) {
      return withSessionSql(database, credential, true, async (sql) => {
        const item = requireVisibleResult(
          (await repository.registrationReadback(sql, classId, personId)).rows,
        );
        const admission = await repository.classAdmission(
          sql,
          classId,
          personId,
        );
        return {
          classId: item.class_id,
          personId: item.person_id,
          windowId: item.window_id,
          consentVersion: item.consent_version,
          consentText: item.consent_text,
          consentDigest: item.consent_digest,
          currentConsentId: item.current_consent_id,
          enrollmentPlacements: item.enrollment_placements,
          waitlistEntries: item.waitlist_entries,
          admission: admission
            ? {
                deploymentId: admission.deployment_id,
                takesApplications: admission.takes_applications,
                acceptedOfferId: admission.accepted_offer_id,
              }
            : null,
        };
      });
    },
    curriculum(credential: string, classId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const item = (await repository.curriculum(sql, classId)).rows[0];
        if (!item) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        return {
          classId: item.class_id,
          courseVersionId: item.course_version_id,
          courseTitle: item.course_title,
          language: await repository.classLanguage(sql, classId),
          adoptionId: item.adoption_id,
          classAdoptionId: item.class_adoption_id,
          pinned: item.pinned,
          withdrawn: item.withdrawn,
        };
      });
    },
    placements(credential: string, query: { limit?: number; cursor?: string }) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.placements(sql, fetchLimit, after);
        const page = pageOf(
          rows.rows,
          limit,
          (item) => item.class_enrollment_id,
        );
        return {
          items: page.items.map((item) => ({
            enrollmentId: item.enrollment_id,
            deploymentId: item.deployment_id,
            classEnrollmentId: item.class_enrollment_id,
            classId: item.class_id,
            state: item.state,
            creditMode: item.credit_mode,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    classEnrollmentLifecycle(
      credential: string,
      classEnrollmentId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.classEnrollmentLifecycle(
          sql,
          classEnrollmentId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (item) => item.event_id);
        return {
          items: page.items.map((item) => ({
            eventId: item.event_id,
            revision: item.revision,
            eventKind: item.event_kind,
            state: item.state,
            creditMode: item.credit_mode,
            startsAt: item.starts_at.toISOString(),
            endsAt: item.ends_at?.toISOString() ?? null,
            recordedAt: item.recorded_at.toISOString(),
            actorContextId: item.actor_context_id,
            previousClassEnrollmentId: item.previous_class_enrollment_id,
            consentId: item.consent_id,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    programEnrollmentLifecycle(
      credential: string,
      enrollmentId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.programEnrollmentLifecycle(
          sql,
          enrollmentId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (item) => item.event_id);
        return {
          items: page.items.map((item) => ({
            eventId: item.event_id,
            revision: item.revision,
            eventKind: item.event_kind,
            state: item.state,
            startsAt: item.starts_at.toISOString(),
            endsAt: item.ends_at?.toISOString() ?? null,
            recordedAt: item.recorded_at.toISOString(),
            actorContextId: item.actor_context_id,
            previousEnrollmentId: item.previous_enrollment_id,
            admissionOfferId: item.admission_offer_id,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    listLearningRequirements(
      credential: string,
      offeringVersionId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.learningRequirements(
          sql,
          offeringVersionId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (item) => item.requirement_id);
        return {
          items: page.items.map((item) => ({
            requirementId: item.requirement_id,
            offeringVersionId: item.offering_version_id,
            courseVersionId: item.course_version_id,
            competencyVersionId: item.competency_version_id,
            requiredCourseVersionId: item.required_course_version_id,
            refreshAfterDays: item.refresh_after_days,
            rule: item.rule,
            createdAt: item.created_at.toISOString(),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    defineLearningRequirement(
      credential: string,
      body: {
        operationId: string;
        offeringVersionId: string;
        courseVersionId?: string;
        competencyVersionId?: string;
        requiredCourseVersionId?: string;
        refreshAfterDays?: number;
        rule: Record<string, unknown>;
        arrangement?: {
          sectionId?: string | null;
          position: number;
          after: string[];
        };
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requirementId = idFor(
            'learning-requirement',
            body.idempotencyKey,
            body.offeringVersionId,
          );
          const defined = row(
            await repository.defineLearningRequirement(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
              requirementId,
              offeringVersionId: body.offeringVersionId,
              courseVersionId: body.courseVersionId ?? null,
              competencyVersionId: body.competencyVersionId ?? null,
              requiredCourseVersionId: body.requiredCourseVersionId ?? null,
              refreshAfterDays: body.refreshAfterDays ?? null,
              rule: body.rule,
            }),
          );
          if (body.arrangement)
            await repository.arrangeLearningRequirement(
              sql,
              { sessionId: principal.sessionId, digest: principal.digest },
              body.operationId,
              requirementId,
              body.arrangement,
            );
          return {
            requirementId: defined['requirement_id'],
            offeringVersionId: defined['offering_version_id'],
          };
        },
      );
    },
    listLearnerRequirementAssignments(
      credential: string,
      enrollmentId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.learnerRequirementAssignments(
          sql,
          enrollmentId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (item) => item.assignment_id);
        return {
          items: page.items.map((item) => ({
            assignmentId: item.assignment_id,
            enrollmentId: item.enrollment_id,
            requirementId: item.requirement_id,
            assignedBy: item.assigned_by,
            dueAt: item.due_at?.toISOString() ?? null,
            state: item.state,
            outcomeId: item.outcome_id,
            createdAt: item.created_at.toISOString(),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    assignLearnerRequirement(
      credential: string,
      enrollmentId: string,
      body: { requirementId: string; dueAt?: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const assignmentId = idFor(
            'learner-requirement-assignment',
            body.idempotencyKey,
            enrollmentId,
            body.requirementId,
          );
          const assigned = row(
            await repository.assignLearnerRequirement(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              assignmentId,
              enrollmentId,
              requirementId: body.requirementId,
              dueAt: body.dueAt ?? null,
            }),
          );
          return {
            assignmentId: assigned['assignment_id'],
            enrollmentId: assigned['enrollment_id'],
            requirementId: assigned['requirement_id'],
            state: assigned['state'],
          };
        },
      );
    },
    transitionLearnerRequirementAssignment(
      credential: string,
      assignmentId: string,
      body: { expectedState: string; nextState: string; outcomeId?: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const updated = row(
            await repository.transitionLearnerRequirementAssignment(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              assignmentId,
              expectedState: body.expectedState,
              nextState: body.nextState,
              outcomeId: body.outcomeId ?? null,
            }),
          );
          return {
            assignmentId: updated['assignment_id'],
            state: updated['state'],
          };
        },
      );
    },
    provisionEnrollmentLearningRequirements(
      credential: string,
      enrollmentId: string,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const rows = await repository.provisionEnrollmentLearningRequirements(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              enrollmentId,
            },
          );
          return {
            items: rows.rows.map((item) => ({
              assignmentId: item.assignment_id,
              requirementId: item.requirement_id,
              state: item.state,
            })),
          };
        },
      );
    },
    reconcileLearnerRequirementsForOutcome(
      credential: string,
      outcomeId: string,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const rows = await repository.reconcileLearnerRequirementsForOutcome(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              outcomeId,
            },
          );
          return {
            items: rows.rows.map((item) => ({
              assignmentId: item.assignment_id,
              requirementId: item.requirement_id,
              state: item.state,
            })),
          };
        },
      );
    },
    cancelAdmissionApplicationInformationRequest(
      credential: string,
      requestId: string,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const cancelled = row(
            await repository.cancelAdmissionApplicationInformationRequest(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              requestId,
            }),
          );
          return {
            applicationId: cancelled['application_id'],
            requestId: cancelled['request_id'],
            state: cancelled['application_state'],
          };
        },
      );
    },
    myAdmissionApplications(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.myAdmissionApplications(
          sql,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (item) => item.application_id);
        return {
          items: page.items.map((item) => ({
            ...admissionProjection(item),
            deploymentName: item.deployment_name,
            givenName: item.given_name,
            familyName: item.family_name,
            isSelf: item.is_self,
            openInformationRequests: item.open_information_requests,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    registrarAdmissionApplication(
      credential: string,
      operationId: string,
      applicationId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operationId);
          if (!principal.workspace.capabilities.includes('write_enrollment')) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const item = requireVisibleResult(
            (
              await repository.registrarAdmissionApplication(
                sql,
                operationId,
                applicationId,
              )
            ).rows,
          );
          return {
            ...admissionProjection(item),
            deploymentName: item.deployment_name,
            givenName: item.given_name,
            familyName: item.family_name,
            decisionReason: item.decision_reason,
          };
        },
      );
    },
    resubmitApplication(credential: string, applicationId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const application = requireVisibleResult(
            (await repository.admissionApplicationDetail(sql, applicationId))
              .rows,
          );
          const submitted = row(
            await repository.submitApplication(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              deploymentId: application.deployment_id,
              applicationId,
              personId: application.person_id,
            }),
          );
          return {
            applicationId: submitted['application_id'],
            deploymentId: submitted['deployment_id'],
            personId: submitted['person_id'],
            state: submitted['state'],
          };
        },
      );
    },
    myProgramEnrollments(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.myProgramEnrollments(
          sql,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (item) => item.enrollment_id);
        return {
          items: page.items.map((item) => ({
            enrollmentId: item.enrollment_id,
            personId: item.person_id,
            givenName: item.given_name,
            familyName: item.family_name,
            isSelf: item.is_self,
            deploymentId: item.deployment_id,
            deploymentName: item.deployment_name,
            offeringTitle: item.offering_title,
            offeringVersionId: item.offering_version_id,
            state: item.state,
            startsAt: instant(item.starts_at),
            endsAt: instant(item.ends_at),
            classPlacements: item.class_placements,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    enrollmentRequirements(
      credential: string,
      enrollmentId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.enrollmentRequirements(
          sql,
          enrollmentId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (item) => item.assignment_id);
        return {
          items: page.items.map((item) => ({
            assignmentId: item.assignment_id,
            enrollmentId: item.enrollment_id,
            requirementId: item.requirement_id,
            title: ruleText(item.rule, 'title'),
            description: ruleText(item.rule, 'description'),
            courseVersionId: item.course_version_id,
            competencyVersionId: item.competency_version_id,
            requiredCourseVersionId: item.required_course_version_id,
            refreshAfterDays: item.refresh_after_days,
            dueAt: instant(item.due_at),
            state: item.state,
            outcomeId: item.outcome_id,
            outcomeDecidedAt: instant(item.outcome_decided_at),
            createdAt: instant(item.created_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    enrollmentOutcomeOptions(credential: string, enrollmentId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.enrollmentOutcomeOptions(
          sql,
          enrollmentId,
        );
        return {
          items: rows.rows.map((item) => ({
            outcomeId: item.outcome_id,
            classId: item.class_id,
            classTitle: item.class_title,
            kind: item.kind,
            decidedAt: instant(item.decided_at),
            meetsAssignmentIds: item.meets_assignment_ids,
          })),
          nextCursor: null,
        };
      });
    },
    admissionApplication(credential: string, applicationId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.admissionApplicationDetail(
            sql,
            applicationId,
          );
          return admissionProjection(row(rows));
        },
      );
    },
    admissionApplications(
      credential: string,
      deploymentId: string,
      personId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.admissionApplications(
            sql,
            deploymentId,
            personId,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (item) => item.application_id);
          return {
            items: page.items.map(admissionProjection),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    staffClassEnrollments(
      credential: string,
      organizationId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const { workspace } = principal;
          if (workspace.organizationId !== organizationId) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const rows = await repository.staffClassEnrollments(
            sql,
            organizationId,
            workspace.operationId,
            workspace.siteScoped ? workspace.siteId : null,
            fetchLimit,
            after,
          );
          const page = pageOf(
            rows.rows,
            limit,
            (item) => item.class_enrollment_id,
          );
          return {
            items: page.items.map((item) => ({
              classEnrollmentId: item.class_enrollment_id,
              enrollmentId: item.enrollment_id,
              personId: item.person_id,
              learnerName: item.learner_name,
              classId: item.class_id,
              classTitle: item.class_title,
              deploymentId: item.deployment_id,
              deploymentName: item.deployment_name,
              state: item.state,
              creditMode: item.credit_mode,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    registrarAdmissionQueue(
      credential: string,
      operationId: string,
      query: { deploymentId?: string; limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, operationId);
          if (!principal.workspace.capabilities.includes('write_enrollment')) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const rows = await repository.registrarAdmissionQueue(
            sql,
            operationId,
            query.deploymentId ?? null,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (item) => item.application_id);
          return {
            items: page.items.map((item) => ({
              ...admissionProjection(item),
              deploymentName: item.deployment_name,
              givenName: item.given_name,
              familyName: item.family_name,
              decisionReason: item.decision_reason,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    publishOffering(
      credential: string,
      body: {
        operationId: string;
        programId?: string;
        programTitle: string;
        offeringTitle: string;
        description: string;
        revision: number;
        creditEligible: boolean;
        courseVersionIds?: readonly string[];
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const key = body.idempotencyKey;
          const published = row(
            await repository.publishOffering(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
              programId:
                body.programId ?? idFor('program', key, body.operationId),
              programVersionId: idFor('program-version', key, body.operationId),
              offeringId: idFor('offering', key, body.operationId),
              offeringVersionId: idFor(
                'offering-version',
                key,
                body.operationId,
              ),
              programTitle: body.programTitle,
              offeringTitle: body.offeringTitle,
              description: body.description,
              revision: body.revision,
              creditEligible: body.creditEligible,
              ...(body.courseVersionIds !== undefined
                ? { courseVersionIds: body.courseVersionIds }
                : {}),
            }),
          );
          return {
            programId: published['program_id'],
            programVersionId: published['program_version_id'],
            offeringId: published['offering_id'],
            offeringVersionId: published['offering_version_id'],
            offeringStatus: published['offering_status'],
            versionState: published['version_state'],
            creditEligible: published['credit_eligible'],
            registrationOpen: published['registration_open'],
          };
        },
      );
    },
    deployOffering(
      credential: string,
      body: {
        operationId: string;
        offeringVersionId: string;
        authorizationId?: string;
        name: string;
        startsAt: string;
        endsAt: string;
        siteIds?: string[];
        registrationPolicy?: RegistrationPolicy;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const key = body.idempotencyKey;
          const deployed = row(
            await repository.deployOffering(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
              offeringVersionId: body.offeringVersionId,
              deploymentId: idFor(
                'deployment',
                key,
                body.operationId,
                body.offeringVersionId,
              ),
              authorizationId: body.authorizationId ?? null,
              name: body.name,
              startsAt: parseInstant(body.startsAt, 'startsAt'),
              endsAt: parseInstant(body.endsAt, 'endsAt'),
            }),
          );
          if (body.siteIds)
            await repository.recordDeliverySites(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
              deploymentId: String(deployed['deployment_id']),
              siteIds: body.siteIds,
            });
          if (body.registrationPolicy)
            await repository.chooseRegistrationPolicy(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              deploymentId: String(deployed['deployment_id']),
              policy: body.registrationPolicy,
            });
          return {
            deploymentId: deployed['deployment_id'],
            state: deployed['deployment_state'],
            offeringVersionId: deployed['offering_version_id'],
            authorizationId: deployed['authorization_id'],
            authorizationState: deployed['authorization_state'],
          };
        },
      );
    },
    placeClass(
      credential: string,
      body: {
        deploymentId: string;
        title: string;
        deliveryMode: string;
        capacity?: number | null;
        startsAt?: string | null;
        endsAt?: string | null;
        sessionCount: number;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const key = body.idempotencyKey;
          const sessionIds = Array.from(
            { length: body.sessionCount },
            (_, index) =>
              idFor('class-session', key, body.deploymentId, String(index + 1)),
          );
          const eventIds = Array.from(
            { length: body.sessionCount },
            (_, index) =>
              idFor('class-event', key, body.deploymentId, String(index + 1)),
          );
          const placed = row(
            await repository.placeClass(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              deploymentId: body.deploymentId,
              classId: idFor('class', key, body.deploymentId),
              title: body.title,
              deliveryMode: body.deliveryMode,
              capacity: body.capacity ?? null,
              startsAt: body.startsAt
                ? parseInstant(body.startsAt, 'startsAt')
                : null,
              endsAt: body.endsAt ? parseInstant(body.endsAt, 'endsAt') : null,
              sessionCount: body.sessionCount,
              sessionIds,
              eventIds,
            }),
          );
          return {
            classId: placed['class_id'],
            deploymentId: placed['deployment_id'],
            deliveryMode: placed['delivery_mode'],
            sessionCount: placed['session_count'],
            state: placed['state'],
            capacity: placed['capacity'],
          };
        },
      );
    },
    setRegistration(
      credential: string,
      classId: string,
      body: {
        open: boolean;
        audience: string;
        dates?: { opensAt: string | null; closesAt: string | null };
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const updated = row(
            await repository.setRegistration(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              classId,
              windowId: deterministicId(['registration-window', classId]),
              commandId: idFor(
                'registration-command',
                body.idempotencyKey,
                classId,
              ),
              open: body.open,
              audience: body.audience,
              dates: body.dates,
            }),
          );
          return {
            windowId: updated['window_id'],
            classId: updated['class_id'],
            state: updated['state'],
            audience: updated['audience'],
            offeringStatus: updated['offering_status'],
            idempotencyKey: body.idempotencyKey,
          };
        },
      );
    },
    publishRegistrationConsentPolicy(
      credential: string,
      classId: string,
      body: {
        consentVersion: string;
        consentText: string;
        consentDigest: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const published = row(
            await repository.publishRegistrationConsentPolicy(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              classId,
              windowId: deterministicId(['registration-window', classId]),
              version: body.consentVersion,
              text: body.consentText,
              policyDigest: body.consentDigest,
              commandId: idFor(
                'registration-consent',
                body.idempotencyKey,
                classId,
              ),
            }),
          );
          return {
            windowId: published['window_id'],
            classId: published['class_id'],
            consentVersion: published['consent_version'],
            consentDigest: published['consent_digest'],
            idempotencyKey: body.idempotencyKey,
          };
        },
      );
    },
    acceptEnrollmentConsent(
      credential: string,
      body: {
        personId: string;
        classId: string;
        consentVersion: string;
        consentDigest: string;
        acceptedConsent: boolean;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const accepted = row(
            await repository.acceptEnrollmentConsent(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              personId: body.personId,
              classId: body.classId,
              consentId: idFor(
                'enrollment-consent',
                body.idempotencyKey,
                body.classId,
                body.personId,
              ),
              scopeId: idFor(
                'enrollment-consent-scope',
                body.classId,
                body.consentVersion,
              ),
              version: body.consentVersion,
              policyDigest: body.consentDigest,
              accepted: body.acceptedConsent,
            }),
          );
          return {
            consentId: accepted['consent_id'],
            consentScopeId: accepted['consent_scope_id'],
            subjectId: accepted['subject_id'],
            actorId: accepted['actor_id'],
            policyRevision: accepted['policy_revision'],
            decision: accepted['decision'],
            recordedAt: instant(accepted['recorded_at']),
          };
        },
      );
    },
    revokeEnrollmentConsent(
      credential: string,
      priorConsentId: string,
      body: { idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const revoked = row(
            await repository.revokeEnrollmentConsent(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              priorConsentId,
              consentId: idFor(
                'enrollment-consent-revoke',
                body.idempotencyKey,
                priorConsentId,
              ),
            }),
          );
          return {
            consentId: revoked['consent_id'],
            priorConsentId: revoked['prior_consent_id'],
            subjectId: revoked['subject_id'],
            decision: revoked['decision'],
            isCurrent: revoked['is_current'],
          };
        },
      );
    },
    saveApplicationDraft(
      credential: string,
      body: { deploymentId: string; personId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const saved = row(
            await repository.saveApplicationDraft(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              deploymentId: body.deploymentId,
              applicationId: idFor(
                'application',
                body.idempotencyKey,
                body.deploymentId,
                body.personId,
              ),
              personId: body.personId,
            }),
          );
          return {
            applicationId: saved['application_id'],
            deploymentId: saved['deployment_id'],
            personId: saved['person_id'],
            state: saved['state'],
          };
        },
      );
    },
    submitApplication(
      credential: string,
      body: { deploymentId: string; personId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const submitted = row(
            await repository.submitApplication(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              deploymentId: body.deploymentId,
              applicationId: idFor(
                'application',
                body.idempotencyKey,
                body.deploymentId,
                body.personId,
              ),
              personId: body.personId,
            }),
          );
          return {
            applicationId: submitted['application_id'],
            deploymentId: submitted['deployment_id'],
            personId: submitted['person_id'],
            state: submitted['state'],
          };
        },
      );
    },
    withdrawApplication(credential: string, applicationId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const withdrawn = row(
            await repository.withdrawApplication(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              applicationId,
            }),
          );
          return {
            applicationId: withdrawn['application_id'],
            deploymentId: withdrawn['deployment_id'],
            personId: withdrawn['person_id'],
            state: withdrawn['state'],
          };
        },
      );
    },
    markApplicationUnderReview(credential: string, applicationId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const updated = row(
            await repository.markApplicationUnderReview(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              applicationId,
            }),
          );
          return {
            applicationId: updated['application_id'],
            deploymentId: updated['deployment_id'],
            personId: updated['person_id'],
            state: updated['state'],
          };
        },
      );
    },
    listAdmissionApplicationReviewItems(
      credential: string,
      applicationId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.admissionApplicationReviewItems(
          sql,
          applicationId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (item) => item.item_id);
        return {
          items: page.items.map((item) => ({
            itemId: item.item_id,
            itemKind: item.item_kind,
            audience: item.audience,
            body: item.body,
            state: item.state,
            createdAt: item.created_at.toISOString(),
            createdBy: item.created_by,
            satisfiedAt: item.satisfied_at?.toISOString() ?? null,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    requestAdmissionApplicationInformation(
      credential: string,
      applicationId: string,
      body: { message: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = row(
            await repository.requestAdmissionApplicationInformation(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              applicationId,
              requestId: idFor(
                'admission-information-request',
                body.idempotencyKey,
                applicationId,
              ),
              message: body.message,
            }),
          );
          return {
            applicationId: result['application_id'],
            requestId: result['request_id'],
            state: result['application_state'],
          };
        },
      );
    },
    recordAdmissionApplicationReviewNote(
      credential: string,
      applicationId: string,
      body: { audience: string; body: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = row(
            await repository.recordAdmissionApplicationReviewNote(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              applicationId,
              noteId: idFor(
                'admission-review-note',
                body.idempotencyKey,
                applicationId,
                body.audience,
              ),
              audience: body.audience,
              body: body.body,
            }),
          );
          return {
            applicationId: result['application_id'],
            noteId: result['note_id'],
          };
        },
      );
    },
    listAdmissionOfferConditions(
      credential: string,
      offerId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.admissionOfferConditions(
          sql,
          offerId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (item) => item.condition_id);
        return {
          items: page.items.map((item) => ({
            conditionId: item.condition_id,
            offerId: item.offer_id,
            description: item.description,
            dueAt: item.due_at?.toISOString() ?? null,
            state: item.state,
            createdBy: item.created_by,
            createdAt: item.created_at.toISOString(),
            satisfiedAt: item.satisfied_at?.toISOString() ?? null,
            learningRequirementId: item.learning_requirement_id,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    recordAdmissionOfferCondition(
      credential: string,
      offerId: string,
      body: {
        description: string;
        dueAt?: string;
        learningRequirementId?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const conditionId = idFor(
            'admission-offer-condition',
            body.idempotencyKey,
            offerId,
          );
          const recorded = row(
            await repository.recordAdmissionOfferCondition(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              offerId,
              conditionId,
              description: body.description,
              dueAt: body.dueAt ?? null,
              learningRequirementId: body.learningRequirementId ?? null,
            }),
          );
          return {
            offerId: recorded['offer_id'],
            conditionId: recorded['condition_id'],
            state: recorded['state'],
          };
        },
      );
    },
    transitionAdmissionOfferCondition(
      credential: string,
      conditionId: string,
      body: { expectedState: string; nextState: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const updated = row(
            await repository.transitionAdmissionOfferCondition(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              conditionId,
              expectedState: body.expectedState,
              nextState: body.nextState,
            }),
          );
          return {
            conditionId: updated['condition_id'],
            state: updated['state'],
          };
        },
      );
    },
    extendAdmissionOfferExpiry(
      credential: string,
      offerId: string,
      body: { expiresAt: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const extended = row(
            await repository.extendAdmissionOfferExpiry(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              offerId,
              expiresAt: body.expiresAt,
            }),
          );
          return {
            offerId: extended['offer_id'],
            offerState: extended['offer_state'],
            expiresAt: extended['expires_at'].toISOString(),
          };
        },
      );
    },
    respondAdmissionOffer(
      credential: string,
      offerId: string,
      body: { response: 'accept' | 'decline' },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const responded = row(
            await repository.respondAdmissionOffer(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              offerId,
              response: body.response,
            }),
          );
          return {
            offerId: responded['offer_id'],
            offerState: responded['offer_state'],
            applicationId: responded['application_id'],
          };
        },
      );
    },
    decideApplication(
      credential: string,
      applicationId: string,
      body: { decision: string; reason: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const decided = row(
            await repository.decideApplication(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              applicationId,
              decisionId: idFor(
                'admission-decision',
                body.idempotencyKey,
                applicationId,
              ),
              offerId: idFor(
                'admission-offer',
                body.idempotencyKey,
                applicationId,
              ),
              decision: body.decision,
              reason: body.reason,
            }),
          );
          return {
            applicationId: decided['application_id'],
            decision: decided['decision'],
            offerId: decided['offer_id'],
            offerState: decided['offer_state'],
          };
        },
      );
    },
    enroll(
      credential: string,
      body: {
        personId: string;
        classId: string;
        creditMode: string;
        admissionOfferId?: string | null;
        repeatAuthorizationId?: string | null;
        placementReason?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const enrolled = row(
            await repository.enrollClass(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              personId: body.personId,
              classId: body.classId,
              enrollmentId: idFor(
                'enrollment',
                body.idempotencyKey,
                body.classId,
                body.personId,
              ),
              classEnrollmentId: idFor(
                'class-enrollment',
                body.idempotencyKey,
                body.classId,
                body.personId,
              ),
              creditMode: body.creditMode,
              offerId: body.admissionOfferId ?? null,
              repeatId: body.repeatAuthorizationId ?? null,
              placementReason: body.placementReason ?? null,
            }),
          );
          return {
            enrollmentId: enrolled['enrollment_id'],
            classEnrollmentId: enrolled['class_enrollment_id'],
            classId: enrolled['class_id'],
            personId: enrolled['person_id'],
            state: enrolled['state'],
            creditMode: enrolled['credit_mode'],
            previousId: enrolled['previous_id'],
          };
        },
      );
    },
    holdSeat(
      credential: string,
      body: {
        personId: string;
        classId: string;
        creditMode: string;
        admissionOfferId?: string;
        repeatAuthorizationId?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const held = row(
            await repository.holdSeat(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              personId: body.personId,
              classId: body.classId,
              waitlistId: idFor(
                'waitlist-hold',
                body.idempotencyKey,
                body.classId,
                body.personId,
              ),
              reservationId: idFor(
                'reservation',
                body.idempotencyKey,
                body.classId,
                body.personId,
              ),
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
              creditMode: body.creditMode,
              offerId: body.admissionOfferId ?? null,
              repeatId: body.repeatAuthorizationId ?? null,
            }),
          );
          return {
            reservationId: held['reservation_id'],
            waitlistId: held['waitlist_id'],
            classId: held['class_id'],
            personId: held['person_id'],
            state: held['state'],
          };
        },
      );
    },
    joinWaitlist(
      credential: string,
      body: {
        personId: string;
        classId: string;
        creditMode: string;
        admissionOfferId?: string;
        repeatAuthorizationId?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const joined = row(
            await repository.joinWaitlist(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              personId: body.personId,
              classId: body.classId,
              waitlistId: idFor(
                'waitlist',
                body.idempotencyKey,
                body.classId,
                body.personId,
              ),
              creditMode: body.creditMode,
              offerId: body.admissionOfferId ?? null,
              repeatId: body.repeatAuthorizationId ?? null,
            }),
          );
          return {
            waitlistId: joined['waitlist_id'],
            classId: joined['class_id'],
            personId: joined['person_id'],
            state: joined['state'],
          };
        },
      );
    },
    claimSeat(
      credential: string,
      reservationId: string,
      body: {
        personId: string;
        creditMode: string;
        admissionOfferId?: string;
        repeatAuthorizationId?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const claimed = row(
            await repository.claimSeat(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              reservationId,
              personId: body.personId,
              enrollmentId: idFor(
                'claim-enrollment',
                body.idempotencyKey,
                reservationId,
                body.personId,
              ),
              classEnrollmentId: idFor(
                'claim-class-enrollment',
                body.idempotencyKey,
                reservationId,
                body.personId,
              ),
              creditMode: body.creditMode,
              offerId: body.admissionOfferId ?? null,
              repeatId: body.repeatAuthorizationId ?? null,
            }),
          );
          return {
            classEnrollmentId: claimed['class_enrollment_id'],
            enrollmentId: claimed['enrollment_id'],
            reservationState: claimed['reservation_state'],
            creditMode: claimed['credit_mode'],
          };
        },
      );
    },
    releaseSeat(credential: string, reservationId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const released = row(
            await repository.releaseSeat(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              reservationId,
              promotedId: deterministicId(['promotion', reservationId]),
            }),
          );
          return {
            reservationId: released['reservation_id'],
            state: released['state'],
            promotedReservationId: released['promoted_reservation_id'],
          };
        },
      );
    },
    withdraw(credential: string, classEnrollmentId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const withdrawn = row(
            await repository.withdrawEnrollment(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              classEnrollmentId,
              promotedId: deterministicId([
                'withdraw-promotion',
                classEnrollmentId,
              ]),
            }),
          );
          return {
            classEnrollmentId: withdrawn['class_enrollment_id'],
            state: withdrawn['state'],
            promotedReservationId: withdrawn['promoted_reservation_id'],
          };
        },
      );
    },
    transfer(
      credential: string,
      classEnrollmentId: string,
      body: { targetClassId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const transferred = row(
            await repository.transferClass(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              priorId: classEnrollmentId,
              targetClassId: body.targetClassId,
              nextId: idFor(
                'transfer',
                body.idempotencyKey,
                classEnrollmentId,
                body.targetClassId,
              ),
            }),
          );
          return {
            classEnrollmentId: transferred['id'],
            priorClassEnrollmentId: classEnrollmentId,
            targetClassId: body.targetClassId,
            state: 'active',
          };
        },
      );
    },
    authorizeRepeat(
      credential: string,
      body: { priorClassEnrollmentId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const authorized = row(
            await repository.authorizeRepeat(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              priorId: body.priorClassEnrollmentId,
              authorizationId: idFor(
                'repeat',
                body.idempotencyKey,
                body.priorClassEnrollmentId,
              ),
            }),
          );
          return {
            authorizationId: authorized['authorization_id'],
            personId: authorized['person_id'],
            priorClassEnrollmentId: authorized['prior_enrollment_id'],
            consumedByClassEnrollmentId:
              authorized['consumed_by_enrollment_id'],
          };
        },
      );
    },
    openCohort(
      credential: string,
      body: {
        deploymentId: string;
        code: string;
        title: string;
        capacity?: number | null;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const opened = row(
            await repository.openCohort(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              deploymentId: body.deploymentId,
              cohortId: idFor('cohort', body.idempotencyKey, body.deploymentId),
              code: body.code,
              title: body.title,
              capacity: body.capacity ?? null,
            }),
          );
          return {
            cohortId: opened['cohort_id'],
            deploymentId: opened['deployment_id'],
            state: opened['state'],
          };
        },
      );
    },
    joinCohort(
      credential: string,
      cohortId: string,
      body: { enrollmentId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const joined = row(
            await repository.joinCohort(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              cohortId,
              enrollmentId: body.enrollmentId,
              memberId: idFor(
                'cohort-member',
                body.idempotencyKey,
                cohortId,
                body.enrollmentId,
              ),
            }),
          );
          return {
            memberId: joined['member_id'],
            cohortId: joined['cohort_id'],
            enrollmentId: joined['enrollment_id'],
            classEnrollmentCreated: joined['class_enrollment_created'],
          };
        },
      );
    },
    associateCohortClass(
      credential: string,
      cohortId: string,
      body: { classId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const linked = row(
            await repository.associateCohortClass(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              cohortId,
              classId: body.classId,
              linkId: idFor(
                'cohort-class',
                body.idempotencyKey,
                cohortId,
                body.classId,
              ),
            }),
          );
          return {
            linkId: linked['link_id'],
            cohortId: linked['cohort_id'],
            classId: linked['class_id'],
          };
        },
      );
    },
    registerContentAsset(
      credential: string,
      body: {
        operationId: string;
        storageKey: string;
        mimeType: string;
        digest: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const recorded = row(
            await repository.registerContentAsset(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
              assetId: idFor('asset', body.idempotencyKey, body.operationId),
              storageKey: body.storageKey,
              mimeType: body.mimeType,
              contentDigest: body.digest,
            }),
          );
          return {
            assetId: recorded['asset_id'],
            storageKey: recorded['storage_key'],
            digest: recorded['digest'],
          };
        },
      );
    },
    grantContentRights(
      credential: string,
      body: { operationId: string; assetId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const granted = row(
            await repository.grantContentRights(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
              assetId: body.assetId,
              grantId: idFor(
                'rights',
                body.idempotencyKey,
                body.operationId,
                body.assetId,
              ),
            }),
          );
          return {
            grantId: granted['grant_id'],
            assetId: granted['asset_id'],
            purpose: granted['purpose'],
          };
        },
      );
    },
    authorCurriculum(
      credential: string,
      body: {
        operationId: string;
        title: string;
        code: string;
        revision: number;
        units: Array<{
          title: string;
          lessons: Array<{
            title: string;
            activities: Array<{
              title: string;
              kind: string;
              assetId?: string;
            }>;
          }>;
        }>;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const key = body.idempotencyKey;
          const structure = body.units.map((unit, unitIndex) => ({
            id: idFor('unit', key, String(unitIndex)),
            title: unit.title,
            lessons: unit.lessons.map((lesson, lessonIndex) => ({
              id: idFor('lesson', key, String(unitIndex), String(lessonIndex)),
              title: lesson.title,
              activities: lesson.activities.map((activity, activityIndex) => ({
                id: idFor(
                  'activity',
                  key,
                  String(unitIndex),
                  String(lessonIndex),
                  String(activityIndex),
                ),
                title: activity.title,
                kind: activity.kind,
                assetId: activity.assetId ?? null,
                linkId: activity.assetId
                  ? idFor(
                      'asset-link',
                      key,
                      String(unitIndex),
                      String(lessonIndex),
                      String(activityIndex),
                    )
                  : null,
              })),
            })),
          }));
          const authored = row(
            await repository.authorCurriculum(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
              courseId: idFor('course', key, body.operationId),
              courseVersionId: idFor('course-version', key, body.operationId),
              title: body.title,
              code: body.code,
              revision: body.revision,
              structure,
            }),
          );
          return {
            courseId: idFor('course', key, body.operationId),
            courseVersionId: authored['course_version_id'],
            state: authored['state'],
            unitCount: authored['unit_count'],
          };
        },
      );
    },
    reviewCurriculum(
      credential: string,
      body: {
        operationId: string;
        courseVersionId: string;
        decision: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const reviewed = row(
            await repository.reviewCurriculum(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
              courseVersionId: body.courseVersionId,
              reviewId: idFor(
                'review',
                body.idempotencyKey,
                body.courseVersionId,
              ),
              decision: body.decision,
              claimKey: body.idempotencyKey,
            }),
          );
          return {
            reviewId: reviewed['review_id'],
            courseVersionId: reviewed['course_version_id'],
            decision: reviewed['decision'],
          };
        },
      );
    },
    publishCurriculum(
      credential: string,
      body: {
        operationId: string;
        courseVersionId: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const published = row(
            await repository.publishCurriculum(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              operationId: body.operationId,
              courseVersionId: body.courseVersionId,
              manifestId: idFor(
                'manifest',
                body.idempotencyKey,
                body.courseVersionId,
              ),
            }),
          );
          await repository.publishCurriculumAssessments(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            operationId: body.operationId,
            courseVersionId: body.courseVersionId,
          });
          return {
            courseVersionId: published['course_version_id'],
            state: published['state'],
            manifestId: published['manifest_id'],
            reviewDecision: published['review_decision'],
          };
        },
      );
    },
    adoptCurriculum(
      credential: string,
      classId: string,
      body: { courseVersionId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const adopted = row(
            await repository.adoptCurriculum(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              classId,
              courseVersionId: body.courseVersionId,
              adoptionId: idFor(
                'course-adoption',
                body.idempotencyKey,
                classId,
                body.courseVersionId,
              ),
              classAdoptionId: idFor(
                'class-adoption',
                body.idempotencyKey,
                classId,
                body.courseVersionId,
              ),
            }),
          );
          return {
            adoptionId: adopted['adoption_id'],
            classAdoptionId: adopted['class_adoption_id'],
            courseVersionId: adopted['course_version_id'],
            classId: adopted['class_id'],
          };
        },
      );
    },
    withdrawCurriculum(
      credential: string,
      body: { courseVersionId: string; reason: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const withdrawn = row(
            await repository.withdrawCurriculum(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              courseVersionId: body.courseVersionId,
              withdrawalId: idFor(
                'withdrawal',
                body.idempotencyKey,
                body.courseVersionId,
              ),
              reason: body.reason,
            }),
          );
          return {
            withdrawalId: withdrawn['withdrawal_id'],
            courseVersionId: withdrawn['course_version_id'],
            pinnedAdoptions: withdrawn['pinned_adoptions'],
          };
        },
      );
    },
    publishTrack(
      credential: string,
      classId: string,
      body: {
        title: string;
        learnerChoiceEnabled: boolean;
        switchingEnabled: boolean;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const key = body.idempotencyKey;
          const published = row(
            await repository.publishTrack(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              classId,
              trackId: idFor('track', key, classId),
              trackVersionId: idFor('track-version', key, classId),
              policyId: idFor('track-policy', key, classId),
              trackAdoptionId: idFor('track-adoption', key, classId),
              title: body.title,
              learnerChoiceEnabled: body.learnerChoiceEnabled,
              switchingEnabled: body.switchingEnabled,
            }),
          );
          return {
            trackId: published['track_id'],
            trackVersionId: published['track_version_id'],
            trackAdoptionId: published['track_adoption_id'],
            policyId: published['policy_id'],
            title: published['title'],
            learnerChoiceEnabled: published['learner_choice_enabled'],
          };
        },
      );
    },
    listTracks(credential: string, classId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const result = await repository.listTracks(sql, classId);
        return {
          items: result.rows.map((item) => ({
            trackAdoptionId: item['track_adoption_id'],
            trackVersionId: item['track_version_id'],
            title: item['title'],
            learnerChoiceEnabled: item['learner_choice_enabled'],
            switchingEnabled: item['switching_enabled'],
          })),
          nextCursor: null,
        };
      });
    },
    chooseTrack(
      credential: string,
      classEnrollmentId: string,
      body: { trackAdoptionId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const chosen = row(
            await repository.chooseTrack(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              classEnrollmentId,
              trackAdoptionId: body.trackAdoptionId,
              selectionId: idFor(
                'track-selection',
                body.idempotencyKey,
                classEnrollmentId,
              ),
            }),
          );
          return {
            selectionId: chosen['selection_id'],
            classEnrollmentId: chosen['class_enrollment_id'],
            policyId: chosen['policy_id'],
            learnerChoice: chosen['learner_choice'],
          };
        },
      );
    },
    publishSupplement(
      credential: string,
      body: {
        classId: string;
        courseVersionId: string;
        title: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const published = row(
            await repository.publishSupplement(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              classId: body.classId,
              courseVersionId: body.courseVersionId,
              supplementId: idFor(
                'supplement',
                body.idempotencyKey,
                body.classId,
                body.courseVersionId,
              ),
              revisionId: idFor(
                'supplement-revision',
                body.idempotencyKey,
                body.classId,
                body.courseVersionId,
              ),
              title: body.title,
            }),
          );
          return {
            supplementId: published['supplement_id'],
            revisionId: published['revision_id'],
            state: published['state'],
            courseVersionId: published['course_version_id'],
          };
        },
      );
    },
    startCourseAttempt(
      credential: string,
      classEnrollmentId: string,
      body: { idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const started = row(
            await repository.startCourseAttempt(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              classEnrollmentId,
              attemptId: idFor(
                'course-attempt',
                body.idempotencyKey,
                classEnrollmentId,
              ),
            }),
          );
          return {
            attemptId: started['attempt_id'],
            classEnrollmentId: started['class_enrollment_id'],
            attemptNo: started['attempt_no'],
            state: started['state'],
          };
        },
      );
    },
  };
}
