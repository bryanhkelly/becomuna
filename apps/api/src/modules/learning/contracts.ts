import {
  collectionSchemaOf,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';

const text = { type: 'string' } as const;
const integer = { type: 'integer' } as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const nullableInstant = {
  type: 'string',
  format: 'date-time',
  nullable: true,
} as const;
const nullableText = { ...text, nullable: true } as const;

const awardKind = {
  type: 'string',
  enum: ['completion_certificate', 'digital_badge'],
} as const;

export const learningProjections = {
  teacherPeriodCheckpoints: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      title: text,
      periodTitle: text,
      windowStart: nullableInstant,
      windowEnd: nullableInstant,
    }),
  ),
  teacherPeriodPreview: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      learnerName: text,
      policyId: nullableUuid,
      result: { type: 'object', additionalProperties: true, nullable: true },
      blockers: {
        type: 'array',
        items: recordSchemaOf({
          itemId: nullableUuid,
          title: nullableText,
          reason: text,
        }),
      },
      previewToken: text,
      priorOutcomeId: nullableUuid,
      state: {
        type: 'string',
        enum: ['ready', 'blocked', 'finalized', 'correction_ready'],
      },
    }),
  ),
  teacherPeriodFinalization: recordSchemaOf({
    finalized: {
      type: 'array',
      items: recordSchemaOf({
        enrollmentId: uuidSchema,
        outcomeId: uuidSchema,
      }),
    },
  }),
  learnerCredentialGrants: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      learnerId: uuidSchema,
      learnerName: text,
      granteeId: uuidSchema,
      granteeName: text,
      classId: uuidSchema,
      classTitle: text,
      permission: {
        type: 'string',
        enum: ['issue_learning_credential', 'revoke_learning_credential'],
      },
      roleAssignmentId: uuidSchema,
      evidenceVersionId: uuidSchema,
      validFrom: nullableInstant,
      validTo: nullableInstant,
      revokedAt: nullableInstant,
      state: {
        type: 'string',
        enum: ['active', 'pending', 'expired', 'revoked', 'inactive'],
      },
    }),
  ),
  awardVersions: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      definitionId: uuidSchema,
      title: text,
      kind: awardKind,
      revision: integer,
      state: { type: 'string', enum: ['draft', 'published', 'retired'] },
      authorId: uuidSchema,
      approverId: nullableUuid,
    }),
  ),
  deploymentAwardVersions: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      definitionId: uuidSchema,
      title: text,
      kind: awardKind,
      revision: integer,
      state: { type: 'string', enum: ['draft', 'published', 'retired'] },
      authorId: uuidSchema,
      approverId: nullableUuid,
      requiredClassIds: { type: 'array', items: uuidSchema },
      minimumVerifiedMinutes: nullableText,
    }),
  ),
  deploymentAwardClasses: collectionSchemaOf(
    recordSchemaOf({ id: uuidSchema, title: text }),
  ),
  deploymentAwardEligibleEnrollments: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      learnerId: uuidSchema,
      learnerName: text,
    }),
  ),
  awardEligibleOutcomes: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      learnerId: uuidSchema,
      learnerName: text,
      completedAt: nullableInstant,
    }),
  ),
  awardIssuances: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      versionId: uuidSchema,
      learnerId: uuidSchema,
      learnerName: text,
      title: text,
      kind: awardKind,
      issuedAt: nullableInstant,
      revokedAt: nullableInstant,
      supersedesId: nullableUuid,
      replaced: { type: 'boolean' },
    }),
  ),
  sourceBackedCredentials: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      credentialVersionId: uuidSchema,
      personId: uuidSchema,
      issuerId: uuidSchema,
      kind: { ...awardKind, nullable: true },
      title: nullableText,
      classId: nullableUuid,
      issuerName: nullableText,
      classTitle: nullableText,
      recipientName: nullableText,
      deploymentId: nullableUuid,
      source: {
        type: 'string',
        enum: [
          'class_completion',
          'program_completion',
          'verified_activity_time',
        ],
        nullable: true,
      },
      verifiedMinutes: nullableText,
      issuedAt: nullableInstant,
      expiresAt: nullableInstant,
      revokedAt: nullableInstant,
      supersedesId: nullableUuid,
      status: {
        type: 'string',
        enum: ['current', 'expired', 'revoked', 'superseded', 'source_invalid'],
      },
    }),
  ),
  curriculumActivities: collectionSchemaOf(
    recordSchemaOf({
      activityId: uuidSchema,
      lessonId: uuidSchema,
      lessonTitle: text,
      unitId: uuidSchema,
      unitTitle: text,
      title: text,
      kind: text,
      configuration: {},
      lessonPosition: integer,
      activityPosition: integer,
      completedAt: nullableInstant,
      assetIds: { type: 'array', items: uuidSchema },
    }),
  ),
  assessmentItems: collectionSchemaOf(
    recordSchemaOf({
      itemId: uuidSchema,
      position: integer,
      maxPoints: text,
      prompt: {},
      responseRevision: integer,
      response: {},
    }),
  ),
  scoringResponses: collectionSchemaOf(
    recordSchemaOf({
      responseId: uuidSchema,
      attemptId: uuidSchema,
      attemptItemId: uuidSchema,
      responseRevision: integer,
      response: {},
      itemVersionId: uuidSchema,
      itemPosition: integer,
      maxPoints: text,
      prompt: {},
      scoringKey: {},
    }),
  ),
  createClassAssignment: recordSchemaOf({
    assignmentId: uuidSchema,
    revisionId: uuidSchema,
    classId: uuidSchema,
    title: text,
    instructions: text,
    dueAt: nullableInstant,
    state: { type: 'string', enum: ['draft'] },
  }),
  updateDraftAssignment: recordSchemaOf({
    assignmentId: uuidSchema,
    revisionId: uuidSchema,
    revision: integer,
    title: text,
    instructions: text,
    dueAt: nullableInstant,
    state: { type: 'string', enum: ['draft'] },
  }),
  publishClassAssignment: recordSchemaOf({
    assignmentId: uuidSchema,
    revisionId: uuidSchema,
    gradebookItemId: uuidSchema,
    recipientCount: integer,
    state: { type: 'string', enum: ['published'] },
  }),
  savePrivateLessonNote: recordSchemaOf({
    id: uuidSchema,
    lessonId: uuidSchema,
    body: text,
    revision: integer,
  }),
  createAssignmentSubmission: recordSchemaOf({
    submissionId: uuidSchema,
    revisionId: uuidSchema,
    recipientId: uuidSchema,
    assignmentId: uuidSchema,
    state: { type: 'string', enum: ['submitted'] },
  }),
  recordSubmissionGrade: recordSchemaOf({
    revisionId: uuidSchema,
    evaluationId: uuidSchema,
    submissionRevisionId: uuidSchema,
    points: text,
    feedback: text,
    state: { type: 'string', enum: ['finalized'] },
    releasedAt: nullableInstant,
    expectedHead: integer,
  }),
  releaseGradeRevision: recordSchemaOf({
    revisionId: uuidSchema,
    state: { type: 'string', enum: ['released'] },
  }),
  recordLearnerStudyActivity: recordSchemaOf({
    studyId: uuidSchema,
    eventId: uuidSchema,
  }),
  endLearnerStudy: recordSchemaOf({
    studyId: uuidSchema,
    state: { type: 'string', enum: ['ended'] },
  }),
  completeLearnerActivity: recordSchemaOf({
    completionId: uuidSchema,
    studyId: uuidSchema,
    activityId: uuidSchema,
    state: { type: 'string', enum: ['completed'] },
  }),
  authorAssessmentItem: recordSchemaOf({
    itemId: uuidSchema,
    versionId: uuidSchema,
    state: { type: 'string', enum: ['draft'] },
  }),
  publishAssessmentItem: recordSchemaOf({
    versionId: uuidSchema,
    state: { type: 'string', enum: ['published'] },
  }),
  authorAssessmentForm: recordSchemaOf({
    assessmentId: uuidSchema,
    versionId: uuidSchema,
    state: { type: 'string', enum: ['draft'] },
  }),
  publishAssessmentForm: recordSchemaOf({
    versionId: uuidSchema,
    state: { type: 'string', enum: ['published'] },
  }),
  createAssessmentAdministration: recordSchemaOf({
    administrationId: uuidSchema,
    classId: uuidSchema,
    assessmentVersionId: uuidSchema,
    state: { type: 'string', enum: ['draft'] },
  }),
  openAssessmentAdministration: recordSchemaOf({
    administrationId: uuidSchema,
    state: { type: 'string', enum: ['open'] },
  }),
  appointAssessmentScorer: recordSchemaOf({
    scoringAssignmentId: uuidSchema,
    administrationId: uuidSchema,
    scorerId: uuidSchema,
    roleAssignmentId: uuidSchema,
  }),
  grantAssessmentAccess: recordSchemaOf({
    grantId: uuidSchema,
    administrationId: uuidSchema,
    enrollmentId: uuidSchema,
  }),
  scoreAssessmentResponse: recordSchemaOf({
    scoreId: uuidSchema,
    responseId: uuidSchema,
    revision: integer,
    points: text,
  }),
  finalizeAssessmentResult: recordSchemaOf({
    resultId: uuidSchema,
    attemptId: uuidSchema,
    revision: integer,
    points: text,
    maxPoints: text,
    state: { type: 'string', enum: ['finalized'] },
  }),
  reviewAssessmentResult: recordSchemaOf({
    reviewId: uuidSchema,
    resultId: uuidSchema,
    decision: text,
  }),
  adoptAssessmentResultIntoGradebook: recordSchemaOf({
    resultId: uuidSchema,
    reviewId: uuidSchema,
    gradebookItemId: uuidSchema,
    evaluationId: uuidSchema,
    revisionId: uuidSchema,
    revision: integer,
    state: { type: 'string', enum: ['finalized'] },
  }),
  assignments: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      assignmentId: uuidSchema,
      title: text,
      revisionId: uuidSchema,
      instructions: text,
      dueAt: nullableInstant,
    }),
  ),
  progress: recordSchemaOf({
    classEnrollmentId: uuidSchema,
    completedActivityCount: integer,
    activityCount: integer,
    activeStudySeconds: integer,
    verifiedLearningMinutes: text,
  }),
  privateNotes: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      lessonId: uuidSchema,
      body: text,
      revision: integer,
      updatedAt: nullableInstant,
    }),
  ),
  submissions: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      revisionId: uuidSchema,
      recipientId: uuidSchema,
      assignmentId: uuidSchema,
      evaluationId: nullableUuid,
      learnerPersonId: uuidSchema,
      givenName: text,
      familyName: text,
      state: text,
      revision: integer,
      expectedHead: integer,
      points: nullableText,
      feedback: nullableText,
      releasedAt: nullableInstant,
    }),
  ),
  releasedGradebook: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      itemId: uuidSchema,
      title: text,
      maxPoints: nullableText,
      revisionId: uuidSchema,
      points: nullableText,
      feedback: nullableText,
      releasedAt: nullableInstant,
    }),
  ),
} as const;
