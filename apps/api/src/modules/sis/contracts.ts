import {
  collectionSchemaOf,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { gradingSettingsView } from '../../foundation/grading-settings.js';

const text = { type: 'string' } as const;
const integer = { type: 'integer' } as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const nullableInstant = {
  type: 'string',
  format: 'date-time',
  nullable: true,
} as const;
const boolean = { type: 'boolean' } as const;

const optionalText = { ...text, nullable: true } as const;
/** A grade point average, and how each final official grade counted in it. */
export const gradeAverageSchema = recordSchemaOf({
  policyId: uuidSchema,
  policyRevision: integer,
  repeats: { type: 'string', enum: ['latest', 'highest', 'all'] },
  cumulative: optionalText,
  credits: text,
  qualityPoints: text,
  complete: {
    ...boolean,
    description:
      'False while a class still needs credits, or its grade needs points.',
  },
  terms: {
    type: 'array',
    items: recordSchemaOf({
      termId: uuidSchema,
      name: text,
      gpa: optionalText,
      credits: text,
    }),
  },
  classes: {
    type: 'array',
    items: recordSchemaOf({
      gradeId: uuidSchema,
      classId: uuidSchema,
      classTitle: text,
      courseCode: optionalText,
      termId: nullableUuid,
      termName: optionalText,
      grade: optionalText,
      credits: optionalText,
      points: optionalText,
      treatment: {
        type: 'string',
        enum: [
          'counted',
          'repeated',
          'not_counted',
          'needs_credits',
          'needs_points',
        ],
      },
    }),
  },
} as const);

export const sisProjections = {
  createAcademicYear: recordSchemaOf({
    academicYearId: uuidSchema,
  }),
  createAcademicTerm: recordSchemaOf({
    academicTermId: uuidSchema,
    academicYearId: uuidSchema,
  }),
  createAcademicStudent: recordSchemaOf({
    studentRecordId: uuidSchema,
    status: { type: 'string', enum: ['active'] },
  }),
  placeAcademicStudent: recordSchemaOf({
    academicPlacementId: uuidSchema,
    studentRecordId: uuidSchema,
  }),
  recordDailyAttendance: recordSchemaOf({
    attendanceId: uuidSchema,
    state: {
      type: 'string',
      enum: ['present', 'absent', 'late', 'excused', 'partial'],
    },
    isCurrent: boolean,
  }),
  adoptOfficialAcademicGrade: recordSchemaOf({
    officialGradeId: uuidSchema,
    isCurrent: boolean,
  }),
  awardAcademicCredit: recordSchemaOf({
    creditAwardId: uuidSchema,
    credits: text,
    officialGradeId: uuidSchema,
  }),
  issueAcademicTranscript: recordSchemaOf({
    issuanceId: uuidSchema,
    studentRecordId: uuidSchema,
    kind: { type: 'string', enum: ['transcript'] },
    supersedesId: nullableUuid,
  }),
  recordGraduationDecision: recordSchemaOf({
    graduationDecisionId: uuidSchema,
    decision: { type: 'string', enum: ['approved', 'denied', 'deferred'] },
    isCurrent: boolean,
  }),
  recordStudentCustodyHold: recordSchemaOf({
    custodyHoldId: uuidSchema,
    state: { type: 'string', enum: ['active'] },
  }),
  recordStudentHealthVisit: recordSchemaOf({
    healthVisitId: uuidSchema,
    state: { type: 'string', enum: ['recorded'] },
  }),
  createStudentSupportPlan: recordSchemaOf({
    supportPlanId: uuidSchema,
    state: { type: 'string', enum: ['active'] },
  }),
  submitStudentSupportReferral: recordSchemaOf({
    referralId: uuidSchema,
    state: { type: 'string', enum: ['open'] },
  }),
  advanceStudentSupportReferral: recordSchemaOf({
    referralId: uuidSchema,
    eventId: uuidSchema,
    state: {
      type: 'string',
      enum: [
        'open',
        'accepted',
        'declined',
        'in_progress',
        'completed',
        'closed',
      ],
    },
  }),
  studentSupportReferrals: collectionSchemaOf(
    recordSchemaOf({
      referralId: uuidSchema,
      personId: uuidSchema,
      state: {
        type: 'string',
        enum: [
          'open',
          'accepted',
          'declined',
          'in_progress',
          'completed',
          'closed',
        ],
      },
      assignedTo: nullableUuid,
      supportPlanId: nullableUuid,
      reason: text,
    }),
  ),
  createStudentSupportAction: recordSchemaOf({
    actionId: uuidSchema,
    state: { type: 'string', enum: ['pending'] },
  }),
  studentSupportActions: collectionSchemaOf(
    recordSchemaOf({
      actionId: uuidSchema,
      description: text,
      dueAt: nullableInstant,
      state: {
        type: 'string',
        enum: ['pending', 'in_progress', 'completed', 'cancelled'],
      },
    }),
  ),
  advanceStudentSupportAction: recordSchemaOf({
    actionId: uuidSchema,
    eventId: uuidSchema,
    state: {
      type: 'string',
      enum: ['pending', 'in_progress', 'completed', 'cancelled'],
    },
  }),
  advanceStudentSupportPlan: recordSchemaOf({
    supportPlanId: uuidSchema,
    eventId: uuidSchema,
    state: { type: 'string', enum: ['active', 'completed', 'closed'] },
  }),
  openStudentSafeguardingCase: recordSchemaOf({
    safeguardingCaseId: uuidSchema,
    state: { type: 'string', enum: ['open'] },
  }),
  recordPickupDecision: recordSchemaOf({
    pickupId: uuidSchema,
    decision: { type: 'string', enum: ['denied', 'released'] },
  }),
  listRestrictedStudentRecords: recordSchemaOf({
    personId: uuidSchema,
    records: {
      type: 'array',
      items: recordSchemaOf({
        recordType: {
          type: 'string',
          enum: [
            'health_visit',
            'support_plan',
            'safeguarding_case',
            'custody_hold',
          ],
        },
        recordId: uuidSchema,
        state: text,
        // The restricted owner query authorizes each record and its payload.
        // Health, support and safeguarding details remain domain-specific JSON.
        details: { type: 'object', additionalProperties: true },
      }),
    },
  }),
  students: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      personId: uuidSchema,
      institutionId: uuidSchema,
      studentNumber: text,
      status: text,
    }),
  ),
  attendance: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      enrollmentId: uuidSchema,
      learnerId: uuidSchema,
      learnerName: text,
      attendanceDate: { type: 'string', format: 'date' },
      state: text,
      excused: { ...boolean, nullable: true },
      code: { ...text, nullable: true },
      codeName: { ...text, nullable: true },
      recordedBy: uuidSchema,
      isCurrent: boolean,
      supersedesId: nullableUuid,
    }),
  ),
  classPeriodPolicies: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      policyVersionId: uuidSchema,
      name: text,
      validFrom: nullableInstant,
      validTo: nullableInstant,
      method: { ...text, nullable: true },
      bands: {
        type: 'array',
        items: recordSchemaOf({ label: text, minPercent: { type: 'number' } }),
      },
      settings: { ...gradingSettingsView, nullable: true },
    }),
  ),
  configureClassPeriodPolicy: recordSchemaOf({ bindingId: uuidSchema }),
  reportCardPeriods: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      termId: uuidSchema,
      termName: text,
      yearName: text,
      code: text,
      title: text,
      startsOn: { type: 'string', format: 'date' },
      endsOn: { type: 'string', format: 'date' },
      postingOpensAt: nullableInstant,
      postingClosesAt: nullableInstant,
    }),
  ),
  reportCardCheckpoints: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      periodId: uuidSchema,
      periodTitle: text,
      title: text,
      kind: { type: 'string', enum: ['interim', 'final'] },
      windowStart: nullableInstant,
      windowEnd: nullableInstant,
      postingOpensAt: nullableInstant,
      postingClosesAt: nullableInstant,
    }),
  ),
  createReportCardPeriod: recordSchemaOf({ periodId: uuidSchema }),
  createReportCardCheckpoint: recordSchemaOf({ checkpointId: uuidSchema }),
  reportCardPeriodPreview: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      learnerId: uuidSchema,
      learnerName: text,
      studentRecordId: nullableUuid,
      outcomeId: nullableUuid,
      priorGradeId: nullableUuid,
      result: { type: 'object', additionalProperties: true, nullable: true },
      state: {
        type: 'string',
        enum: [
          'student_record_missing',
          'grade_not_finalized',
          'published',
          'correction_ready',
          'ready',
        ],
      },
    }),
  ),
  reportCardPeriodPublication: recordSchemaOf({
    published: {
      type: 'array',
      items: recordSchemaOf({ gradeId: uuidSchema, enrollmentId: uuidSchema }),
    },
  }),
  reportCardGrades: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      studentRecordId: uuidSchema,
      learnerId: uuidSchema,
      classId: uuidSchema,
      classTitle: text,
      checkpointId: uuidSchema,
      checkpointTitle: text,
      checkpointKind: { type: 'string', enum: ['interim', 'final'] },
      gradingPeriodId: nullableUuid,
      gradingPeriodTitle: { ...text, nullable: true },
      termId: nullableUuid,
      termName: { ...text, nullable: true },
      yearId: nullableUuid,
      yearName: { ...text, nullable: true },
      issuerId: uuidSchema,
      issuerName: text,
      result: { type: 'object', additionalProperties: true },
      finalizedAt: nullableInstant,
      supersedesId: nullableUuid,
    }),
  ),
  transcripts: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      studentRecordId: uuidSchema,
      learnerId: uuidSchema,
      snapshot: {
        ...recordSchemaOf({
          student_number: text,
          grades: {
            type: 'array',
            items: {
              ...recordSchemaOf({
                grade_id: uuidSchema,
                class_id: uuidSchema,
                result: {},
                credits: { type: 'number' },
                metadata: recordSchemaOf({
                  class_title: text,
                  checkpoint_title: text,
                  checkpoint_kind: text,
                  term_id: nullableUuid,
                  term_name: { ...text, nullable: true },
                  year_name: { ...text, nullable: true },
                  recorded_credit_units: { ...text, nullable: true },
                  credit_awards: {
                    type: 'array',
                    items: recordSchemaOf({
                      award_id: uuidSchema,
                      grade_id: uuidSchema,
                      subject: text,
                      credit_units: text,
                    }),
                  },
                }),
              }),
              required: ['grade_id', 'class_id', 'result', 'credits'],
            },
          },
          metadata: recordSchemaOf({
            version: { type: 'integer', enum: [2] },
            student_name: text,
            issuer_id: uuidSchema,
            issuer_name: text,
            operation_id: uuidSchema,
          }),
          gpa: gradeAverageSchema,
        }),
        required: ['student_number', 'grades'],
      },
      issuedAt: nullableInstant,
      supersedesId: nullableUuid,
    }),
  ),
  eligibility: recordSchemaOf({
    studentRecordId: uuidSchema,
    requirementId: uuidSchema,
    requiredCount: integer,
    fulfilledCount: integer,
    eligible: boolean,
  }),
} as const;
