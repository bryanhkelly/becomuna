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

/** What an award says to anyone who checks it, frozen when it is approved. */
/** Read the dates of an award on this clock, the school's own. */
export const awardTimeZone = {
  type: 'string',
  nullable: true,
  description:
    'The time zone the dates of the award are read in: that of the school that gave it. Null while the database does not record it.',
} as const;
const awardStatement = {
  summary: nullableText,
  criteria: nullableText,
  skills: { type: 'array', items: text },
  signatoryName: nullableText,
  signatoryTitle: nullableText,
} as const;
const awardTerms = {
  ...awardStatement,
  validMonths: { ...integer, nullable: true },
  expiresOn: { type: 'string', format: 'date', nullable: true },
} as const;

const statementText = (maxLength: number) =>
  ({ type: 'string', maxLength, nullable: true }) as const;

export const awardTermsInput = {
  summary: {
    ...statementText(600),
    description: 'What the learner did or can do.',
  },
  criteria: { ...statementText(1000), description: 'How it was earned.' },
  skills: {
    type: 'array',
    maxItems: 12,
    items: { type: 'string', minLength: 1, maxLength: 60, pattern: '\\S' },
  },
  validMonths: {
    type: 'integer',
    minimum: 1,
    maximum: 120,
    nullable: true,
    description:
      'Months each award lasts after it is issued. Not with expiresOn.',
  },
  expiresOn: {
    type: 'string',
    format: 'date',
    nullable: true,
    description: 'The last day every award is valid. Not with validMonths.',
  },
  signatoryName: statementText(120),
  signatoryTitle: statementText(120),
} as const;

export const credentialNameChoiceSchema = recordSchemaOf({
  issuanceId: uuidSchema,
  showsName: { type: 'boolean' },
});

export const publicCredentialSchema = recordSchemaOf({
  title: text,
  kind: awardKind,
  source: {
    type: 'string',
    enum: ['class_completion', 'program_completion', 'verified_activity_time'],
  },
  issuerName: text,
  deliveredBy: {
    ...nullableText,
    description: 'Who ran the program, when another organization issues.',
  },
  recipientName: {
    ...nullableText,
    description: 'Null unless the learner or their guardian shows it.',
  },
  issuedAt: { type: 'string', format: 'date-time' },
  expiresAt: nullableInstant,
  timeZone: awardTimeZone,
  status: {
    type: 'string',
    enum: ['current', 'expired', 'revoked', 'superseded', 'source_invalid'],
  },
  ...awardStatement,
});

/** What the newest result of a scored attempt needs next. */
export const assessmentResultStep = {
  type: 'string',
  enum: ['review', 'returned', 'rejected', 'add', 'release', 'done'],
  description:
    'review: waits for a decision. returned: its scorer corrects it. add: accepted, not yet in the gradebook. release: in the gradebook, not shown to the learner.',
} as const;

export type AssessmentResultStep =
  (typeof assessmentResultStep)['enum'][number];

export const learningProjections = {
  classRoleCandidates: collectionSchemaOf(
    recordSchemaOf({
      assignmentId: uuidSchema,
      personId: uuidSchema,
      givenName: text,
      familyName: text,
      roleCode: text,
      scopeKind: text,
      scopeId: uuidSchema,
      state: text,
      validFrom: nullableInstant,
      validTo: nullableInstant,
      revokedAt: nullableInstant,
      classStaffRole: text,
    }),
  ),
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
      issuesAutomatically: {
        type: 'boolean',
        description: 'Issued to each learner as soon as they earn it.',
      },
      ...awardTerms,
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
      issuesAutomatically: {
        type: 'boolean',
        description: 'Issued to each learner as soon as they earn it.',
      },
      ...awardTerms,
      followsPathway: {
        type: 'boolean',
        description:
          'Earned by finishing the program pathway. The classes are those that taught it when this was drafted.',
      },
      requiredClassIds: { type: 'array', items: uuidSchema },
      minimumVerifiedMinutes: nullableText,
      namedIssuer: {
        ...nullableText,
        description: 'The related organization the program names as issuer.',
      },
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
      timeZone: awardTimeZone,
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
      timeZone: awardTimeZone,
      revokedAt: nullableInstant,
      supersedesId: nullableUuid,
      status: {
        type: 'string',
        enum: ['current', 'expired', 'revoked', 'superseded', 'source_invalid'],
      },
      deliveredBy: nullableText,
      verificationCode: nullableText,
      showsName: { type: 'boolean' },
      mayChooseName: { type: 'boolean' },
      ...awardStatement,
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
      scoreRevision: {
        type: 'integer',
        description: 'The current score revision; 0 when not scored.',
      },
      points: nullableText,
      attemptResult: {
        ...recordSchemaOf({
          revision: {
            type: 'integer',
            minimum: 1,
            description: 'What finalizing the attempt again expects.',
          },
          points: text,
          maxPoints: text,
          step: assessmentResultStep,
          returnReason: nullableText,
          scoresChanged: {
            type: 'boolean',
            description: 'A score was given after this result was made final.',
          },
        }),
        nullable: true,
        description:
          'The newest final result of the whole attempt. Null before the first.',
      },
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
  recordMissingWork: recordSchemaOf({
    revisionId: uuidSchema,
    evaluationId: uuidSchema,
    disposition: { type: 'string', enum: ['missing'] },
    state: { type: 'string', enum: ['released'] },
    expectedHead: integer,
  }),
  scoreKeyedResponses: recordSchemaOf({
    scored: integer,
    remaining: {
      type: 'integer',
      description:
        'Answers without a clear key or value; a person scores them.',
    },
  }),
  reopenAssignedWork: recordSchemaOf({
    reopeningId: uuidSchema,
    evaluationId: uuidSchema,
    submissionId: nullableUuid,
    submitBy: { type: 'string', format: 'date-time' },
  }),
  myAssignmentWork: recordSchemaOf({
    operationId: {
      ...uuidSchema,
      nullable: true,
      description:
        'Where a file for this assignment is kept. Null when the caller is no longer in the class.',
    },
    items: {
      type: 'array',
      items: recordSchemaOf({
        submissionId: uuidSchema,
        attempt: integer,
        state: text,
        submittedAt: nullableInstant,
        text: nullableText,
        returnNote: nullableText,
        returnedAt: nullableInstant,
        files: {
          type: 'array',
          items: recordSchemaOf({
            operationId: uuidSchema,
            assetId: uuidSchema,
            contentType: text,
            size: integer,
            fileName: nullableText,
          }),
        },
      }),
    },
    reopening: {
      ...recordSchemaOf({
        note: text,
        submitBy: { type: 'string', format: 'date-time' },
        open: { type: 'boolean' },
      }),
      nullable: true,
    },
  }),
  missingWorkRule: recordSchemaOf({
    active: { type: 'boolean' },
    afterHours: integer,
    since: nullableInstant,
    setByName: nullableText,
  }),
  learnerClassAssignments: collectionSchemaOf(
    recordSchemaOf({
      assignmentId: uuidSchema,
      title: text,
      instructions: text,
      dueAt: nullableInstant,
      status: {
        type: 'string',
        enum: ['not_submitted', 'past_due', 'submitted', 'returned'],
      },
      submittedAt: nullableInstant,
      submitBy: nullableInstant,
    }),
  ),
  staffOutstandingWork: collectionSchemaOf(
    recordSchemaOf({
      evaluationId: uuidSchema,
      title: text,
      learnerPersonId: uuidSchema,
      givenName: text,
      familyName: text,
      dueAt: nullableInstant,
      expectedHead: integer,
      recordedMissing: { type: 'boolean' },
      releasedAt: nullableInstant,
    }),
  ),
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
  ownSubmissions: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      revisionId: uuidSchema,
      assignmentId: uuidSchema,
      state: text,
      revision: integer,
      submittedAt: nullableInstant,
    }),
  ),
  staffAssignments: collectionSchemaOf(
    recordSchemaOf({
      assignmentId: uuidSchema,
      title: text,
      state: text,
      revisionId: uuidSchema,
      revision: integer,
      instructions: text,
      dueAt: nullableInstant,
      itemId: { ...uuidSchema, nullable: true },
      maxPoints: nullableText,
      forEveryone: {
        type: 'boolean',
        description: 'Learners who join later receive it while it is open.',
      },
      operationId: {
        ...uuidSchema,
        description: 'Where a file for this assignment is kept.',
      },
      files: {
        type: 'array',
        items: recordSchemaOf({
          assetId: uuidSchema,
          contentType: text,
          size: integer,
          fileName: nullableText,
          own: {
            type: 'boolean',
            description: 'The caller uploaded it.',
          },
        }),
      },
    }),
  ),
  staffGradebook: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      itemId: uuidSchema,
      title: text,
      maxPoints: nullableText,
      learnerPersonId: uuidSchema,
      givenName: text,
      familyName: text,
      revisionId: uuidSchema,
      revision: integer,
      points: nullableText,
      feedback: nullableText,
      disposition: text,
      state: text,
      releasedAt: nullableInstant,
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
      assignmentTitle: text,
      responseText: nullableText,
      submittedAt: nullableInstant,
      releasableGradeRevisionId: nullableUuid,
      attachments: {
        type: 'array',
        items: recordSchemaOf({
          assetId: uuidSchema,
          contentType: text,
          fileName: nullableText,
        }),
      },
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
      disposition: {
        type: 'string',
        enum: ['scored', 'missing', 'excused', 'ungraded', 'feedback_only'],
      },
      feedback: nullableText,
      releasedAt: nullableInstant,
      extraCredit: { type: 'boolean' },
    }),
  ),
} as const;
