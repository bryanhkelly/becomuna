import {
  collectionSchemaOf as page,
  uuidSchema,
  recordSchemaOf as record,
} from '../../foundation/http.js';

const string = { type: 'string' } as const;
const integer = { type: 'integer' } as const;
const boolean = { type: 'boolean' } as const;
const nullable = <T extends object>(schema: T) => ({
  ...schema,
  nullable: true,
});

const admissionFields = {
  applicationId: uuidSchema,
  deploymentId: uuidSchema,
  personId: uuidSchema,
  state: string,
  submittedAt: nullable(string),
  decision: nullable(string),
  decidedAt: nullable(string),
  offerId: nullable(uuidSchema),
  offerState: nullable(string),
  offerExpiresAt: nullable(string),
} as const;

/** When and where a class meets, on the clock of the place. A street address
 * is only there for people who joined the class. */
const classMeetingsFields = {
  timeZone: string,
  startsAt: nullable(string),
  endsAt: nullable(string),
  nextStartsAt: nullable(string),
  sessions: integer,
  times: {
    type: 'array',
    description: 'The weekly times it meets, at most seven.',
    items: record({
      weekday: { type: 'integer', minimum: 1, maximum: 7 },
      startTime: string,
      endTime: string,
      sessions: integer,
    }),
  },
  timesComplete: boolean,
  places: {
    type: 'array',
    items: record({
      name: string,
      town: nullable(string),
      address: nullable(string),
    }),
  },
} as const;
export const classMeetingsSchema = record(classMeetingsFields);

export const programResponses = {
  listPrograms: page(
    record({
      id: uuidSchema,
      publisherId: uuidSchema,
      title: string,
      status: string,
    }),
  ),
  listOfferings: page(
    record({
      offeringId: uuidSchema,
      offeringVersionId: uuidSchema,
      programId: uuidSchema,
      title: string,
      status: string,
      versionState: string,
      revision: integer,
      creditEligible: boolean,
    }),
  ),
  listDeployments: page(
    record({
      id: uuidSchema,
      operationId: uuidSchema,
      offeringVersionId: uuidSchema,
      name: string,
      state: string,
    }),
  ),
  getDeployment: record({
    id: uuidSchema,
    operationId: uuidSchema,
    offeringId: uuidSchema,
    offeringVersionId: uuidSchema,
    programId: uuidSchema,
    name: string,
    state: string,
    authorizationState: nullable(string),
    startsAt: nullable(string),
    endsAt: nullable(string),
    timezone: string,
    creditEligible: boolean,
    /** People apply first: always for credit, otherwise when staff chose it. */
    takesApplications: boolean,
    applicationsOpen: boolean,
    /** Null on a database without the deadlines migration. */
    applicationDates: nullable(
      record({
        opensAt: nullable(string),
        closesAt: nullable(string),
        timeZone: string,
        /** What a change of the dates is checked against; 0 before the first. */
        revision: integer,
      }),
    ),
    classes: {
      type: 'array',
      items: record({
        id: uuidSchema,
        title: string,
        state: string,
        deliveryMode: string,
        capacity: nullable(integer),
        sessionCount: integer,
        /** Null on a database without the first-program migration. */
        meetings: nullable(classMeetingsSchema),
      }),
    },
  }),
  getClassRegistration: record({
    classId: uuidSchema,
    windowId: nullable(uuidSchema),
    title: string,
    deliveryMode: string,
    state: string,
    windowState: nullable(string),
    audience: nullable(string),
    capacity: nullable(integer),
    occupied: integer,
    held: integer,
    remaining: nullable(integer),
    sessionCount: integer,
    creditEligible: boolean,
    entitlementRequired: boolean,
    /** Null on a database without the deadlines migration. */
    dates: nullable(
      record({
        opensAt: nullable(string),
        closesAt: nullable(string),
        timeZone: string,
      }),
    ),
    /** Null on a database without the first-program migration. */
    meetings: nullable(
      record({
        ...classMeetingsFields,
        finishBy: {
          ...nullable(string),
          description:
            'Until when its learners can study, hand in work and take open quizzes: some days after the class ends. Null for a class without an end.',
        },
      }),
    ),
  }),
  getClassRegistrationReadback: record({
    classId: uuidSchema,
    personId: uuidSchema,
    windowId: nullable(uuidSchema),
    consentVersion: nullable(string),
    consentText: nullable(string),
    consentDigest: nullable(string),
    currentConsentId: nullable(uuidSchema),
    enrollmentPlacements: {
      type: 'array',
      items: record({
        classEnrollmentId: uuidSchema,
        enrollmentId: uuidSchema,
        state: string,
        creditMode: string,
        consentId: nullable(uuidSchema),
      }),
    },
    waitlistEntries: {
      type: 'array',
      items: record({
        waitlistId: uuidSchema,
        windowId: uuidSchema,
        state: string,
        queuedAt: string,
        creditMode: nullable(string),
        admissionOfferId: nullable(uuidSchema),
        repeatAuthorizationId: nullable(uuidSchema),
        reservations: {
          type: 'array',
          items: record({
            reservationId: uuidSchema,
            state: string,
            expiresAt: string,
            classEnrollmentId: nullable(uuidSchema),
            unexpiredHold: boolean,
          }),
        },
      }),
    },
    admission: nullable(
      record({
        deploymentId: uuidSchema,
        takesApplications: boolean,
        acceptedOfferId: nullable(uuidSchema),
      }),
    ),
  }),
  getClassCurriculum: record({
    classId: uuidSchema,
    courseVersionId: nullable(uuidSchema),
    adoptionId: nullable(uuidSchema),
    classAdoptionId: nullable(uuidSchema),
    courseTitle: nullable(string),
    language: string,
    pinned: boolean,
    withdrawn: boolean,
  }),
  listEnrollmentPlacements: page(
    record({
      enrollmentId: uuidSchema,
      deploymentId: uuidSchema,
      classEnrollmentId: uuidSchema,
      classId: uuidSchema,
      state: string,
      creditMode: string,
    }),
  ),
  listStaffClassEnrollments: page(
    record({
      classEnrollmentId: uuidSchema,
      enrollmentId: uuidSchema,
      personId: uuidSchema,
      learnerName: string,
      classId: uuidSchema,
      classTitle: string,
      deploymentId: uuidSchema,
      deploymentName: string,
      state: string,
      creditMode: string,
    }),
  ),
  listClassEnrollmentLifecycleEvents: page(
    record({
      eventId: uuidSchema,
      revision: integer,
      eventKind: { type: 'string', enum: ['baseline', 'created', 'changed'] },
      state: {
        type: 'string',
        enum: [
          'pending',
          'active',
          'withdrawn',
          'transferred',
          'completed',
          'cancelled',
        ],
      },
      creditMode: nullable({
        type: 'string',
        enum: ['credit', 'noncredit', 'audit'],
      }),
      startsAt: string,
      endsAt: nullable(string),
      recordedAt: string,
      actorContextId: nullable(uuidSchema),
      previousClassEnrollmentId: nullable(uuidSchema),
      consentId: nullable(uuidSchema),
    }),
  ),
  listProgramEnrollmentLifecycleEvents: page(
    record({
      eventId: uuidSchema,
      revision: integer,
      eventKind: { type: 'string', enum: ['baseline', 'created', 'changed'] },
      state: {
        type: 'string',
        enum: [
          'pending',
          'active',
          'withdrawn',
          'transferred',
          'completed',
          'cancelled',
        ],
      },
      startsAt: string,
      endsAt: nullable(string),
      recordedAt: string,
      actorContextId: nullable(uuidSchema),
      previousEnrollmentId: nullable(uuidSchema),
      admissionOfferId: nullable(uuidSchema),
    }),
  ),
  listLearningRequirements: page(
    record({
      requirementId: uuidSchema,
      offeringVersionId: uuidSchema,
      courseVersionId: nullable(uuidSchema),
      competencyVersionId: nullable(uuidSchema),
      requiredCourseVersionId: nullable(uuidSchema),
      refreshAfterDays: nullable(integer),
      rule: { type: 'object', additionalProperties: true },
      createdAt: string,
    }),
  ),
  defineLearningRequirement: record({
    requirementId: uuidSchema,
    offeringVersionId: uuidSchema,
  }),
  listLearnerRequirementAssignments: page(
    record({
      assignmentId: uuidSchema,
      enrollmentId: uuidSchema,
      requirementId: uuidSchema,
      assignedBy: nullable(uuidSchema),
      dueAt: nullable(string),
      state: {
        type: 'string',
        enum: ['assigned', 'satisfied', 'waived', 'expired', 'cancelled'],
      },
      outcomeId: nullable(uuidSchema),
      createdAt: string,
    }),
  ),
  assignLearnerRequirement: record({
    assignmentId: uuidSchema,
    enrollmentId: uuidSchema,
    requirementId: uuidSchema,
    state: string,
  }),
  transitionLearnerRequirementAssignment: record({
    assignmentId: uuidSchema,
    state: string,
  }),
  provisionEnrollmentLearningRequirements: {
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        items: record({
          assignmentId: uuidSchema,
          requirementId: uuidSchema,
          state: {
            type: 'string',
            enum: ['assigned', 'satisfied', 'waived', 'expired', 'cancelled'],
          },
        }),
      },
    },
  },
  reconcileLearnerRequirementsForOutcome: {
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        items: record({
          assignmentId: uuidSchema,
          requirementId: uuidSchema,
          state: {
            type: 'string',
            enum: ['assigned', 'satisfied', 'waived', 'expired', 'cancelled'],
          },
        }),
      },
    },
  },
  cancelAdmissionApplicationInformationRequest: record({
    applicationId: uuidSchema,
    requestId: uuidSchema,
    state: string,
  }),
  publishOffering: record({
    programId: uuidSchema,
    programVersionId: uuidSchema,
    offeringId: uuidSchema,
    offeringVersionId: uuidSchema,
    offeringStatus: string,
    versionState: string,
    creditEligible: boolean,
    registrationOpen: boolean,
  }),
  deployOffering: record({
    deploymentId: uuidSchema,
    offeringVersionId: uuidSchema,
    authorizationId: uuidSchema,
    state: string,
    authorizationState: string,
  }),
  placeClass: record({
    classId: uuidSchema,
    deploymentId: uuidSchema,
    deliveryMode: string,
    state: string,
    sessionCount: integer,
    capacity: nullable(integer),
  }),
  setClassRegistration: record({
    windowId: uuidSchema,
    classId: uuidSchema,
    state: string,
    audience: string,
    offeringStatus: string,
    idempotencyKey: string,
  }),
  listAdmissionApplications: page(record(admissionFields)),
  getAdmissionApplication: record(admissionFields),
  listMyAdmissionApplications: page(
    record({
      ...admissionFields,
      deploymentName: string,
      givenName: string,
      familyName: string,
      isSelf: boolean,
      openInformationRequests: integer,
    }),
  ),
  getRegistrarAdmissionApplication: record({
    ...admissionFields,
    deploymentName: string,
    givenName: string,
    familyName: string,
    decisionReason: nullable(string),
  }),
  resubmitApplication: record({
    applicationId: uuidSchema,
    deploymentId: uuidSchema,
    personId: uuidSchema,
    state: string,
  }),
  listMyProgramEnrollments: page(
    record({
      enrollmentId: uuidSchema,
      personId: uuidSchema,
      givenName: string,
      familyName: string,
      isSelf: boolean,
      deploymentId: uuidSchema,
      deploymentName: string,
      offeringTitle: string,
      offeringVersionId: uuidSchema,
      state: string,
      startsAt: nullable(string),
      endsAt: nullable(string),
      classPlacements: integer,
    }),
  ),
  listEnrollmentRequirements: page(
    record({
      assignmentId: uuidSchema,
      enrollmentId: uuidSchema,
      requirementId: uuidSchema,
      title: nullable(string),
      description: nullable(string),
      courseVersionId: nullable(uuidSchema),
      competencyVersionId: nullable(uuidSchema),
      requiredCourseVersionId: nullable(uuidSchema),
      refreshAfterDays: nullable(integer),
      dueAt: nullable(string),
      state: string,
      outcomeId: nullable(uuidSchema),
      outcomeDecidedAt: nullable(string),
      createdAt: nullable(string),
    }),
  ),
  listEnrollmentOutcomeOptions: page(
    record({
      outcomeId: uuidSchema,
      classId: uuidSchema,
      classTitle: string,
      kind: string,
      decidedAt: nullable(string),
      meetsAssignmentIds: { type: 'array', items: uuidSchema },
    }),
  ),
  listRegistrarAdmissionQueue: page(
    record({
      ...admissionFields,
      deploymentName: string,
      givenName: string,
      familyName: string,
      decisionReason: nullable(string),
    }),
  ),
  saveApplicationDraft: record({
    applicationId: uuidSchema,
    deploymentId: uuidSchema,
    personId: uuidSchema,
    state: string,
  }),
  submitApplication: record({
    applicationId: uuidSchema,
    deploymentId: uuidSchema,
    personId: uuidSchema,
    state: string,
  }),
  withdrawApplication: record({
    applicationId: uuidSchema,
    deploymentId: uuidSchema,
    personId: uuidSchema,
    state: string,
  }),
  markApplicationUnderReview: record({
    applicationId: uuidSchema,
    deploymentId: uuidSchema,
    personId: uuidSchema,
    state: string,
  }),
  listAdmissionApplicationReviewItems: page(
    record({
      itemId: uuidSchema,
      itemKind: {
        type: 'string',
        enum: ['information_request', 'review_note'],
      },
      audience: { type: 'string', enum: ['applicant', 'registrar_internal'] },
      body: string,
      state: {
        type: 'string',
        enum: ['open', 'satisfied', 'cancelled', 'recorded'],
      },
      createdAt: string,
      createdBy: uuidSchema,
      satisfiedAt: nullable(string),
    }),
  ),
  requestAdmissionApplicationInformation: record({
    applicationId: uuidSchema,
    requestId: uuidSchema,
    state: string,
  }),
  recordAdmissionApplicationReviewNote: record({
    applicationId: uuidSchema,
    noteId: uuidSchema,
  }),
  listAdmissionOfferConditions: page(
    record({
      conditionId: uuidSchema,
      offerId: uuidSchema,
      description: string,
      dueAt: nullable(string),
      state: {
        type: 'string',
        enum: ['open', 'satisfied', 'waived', 'expired', 'cancelled'],
      },
      createdBy: uuidSchema,
      createdAt: string,
      satisfiedAt: nullable(string),
      learningRequirementId: nullable(uuidSchema),
    }),
  ),
  recordAdmissionOfferCondition: record({
    offerId: uuidSchema,
    conditionId: uuidSchema,
    state: string,
  }),
  transitionAdmissionOfferCondition: record({
    conditionId: uuidSchema,
    state: string,
  }),
  extendAdmissionOfferExpiry: record({
    offerId: uuidSchema,
    offerState: string,
    expiresAt: string,
  }),
  respondAdmissionOffer: record({
    offerId: uuidSchema,
    offerState: string,
    applicationId: uuidSchema,
  }),
  decideApplication: record({
    applicationId: uuidSchema,
    offerId: nullable(uuidSchema),
    decision: string,
    offerState: nullable(string),
  }),
  enrollInClass: record({
    enrollmentId: uuidSchema,
    classEnrollmentId: uuidSchema,
    classId: uuidSchema,
    personId: uuidSchema,
    previousId: nullable(uuidSchema),
    state: string,
    creditMode: string,
  }),
  holdClassSeat: record({
    reservationId: uuidSchema,
    waitlistId: uuidSchema,
    classId: uuidSchema,
    personId: uuidSchema,
    state: string,
  }),
  joinClassWaitlist: record({
    waitlistId: uuidSchema,
    classId: uuidSchema,
    personId: uuidSchema,
    state: string,
  }),
  claimClassSeat: record({
    classEnrollmentId: uuidSchema,
    enrollmentId: uuidSchema,
    reservationState: string,
    creditMode: string,
  }),
  releaseClassSeat: record({
    reservationId: uuidSchema,
    promotedReservationId: nullable(uuidSchema),
    state: string,
  }),
  withdrawClassEnrollment: record({
    classEnrollmentId: uuidSchema,
    promotedReservationId: nullable(uuidSchema),
    state: string,
  }),
  transferClassEnrollment: record({
    classEnrollmentId: uuidSchema,
    priorClassEnrollmentId: uuidSchema,
    targetClassId: uuidSchema,
    state: string,
  }),
  authorizeClassRepeat: record({
    authorizationId: uuidSchema,
    personId: uuidSchema,
    priorClassEnrollmentId: uuidSchema,
    consumedByClassEnrollmentId: nullable(uuidSchema),
  }),
  openCohort: record({
    cohortId: uuidSchema,
    deploymentId: uuidSchema,
    state: string,
  }),
  joinCohort: record({
    memberId: uuidSchema,
    cohortId: uuidSchema,
    enrollmentId: uuidSchema,
    classEnrollmentCreated: boolean,
  }),
  associateCohortClass: record({
    linkId: uuidSchema,
    cohortId: uuidSchema,
    classId: uuidSchema,
  }),
  registerContentAsset: record({
    assetId: uuidSchema,
    storageKey: string,
    digest: string,
  }),
  grantContentRights: record({
    grantId: uuidSchema,
    assetId: uuidSchema,
    purpose: string,
  }),
  authorCurriculum: record({
    courseId: uuidSchema,
    courseVersionId: uuidSchema,
    state: string,
    unitCount: integer,
  }),
  reviewCurriculum: record({
    reviewId: uuidSchema,
    courseVersionId: uuidSchema,
    decision: string,
  }),
  publishCurriculum: record({
    courseVersionId: uuidSchema,
    manifestId: nullable(uuidSchema),
    state: string,
    reviewDecision: string,
  }),
  adoptCurriculum: record({
    adoptionId: uuidSchema,
    classAdoptionId: uuidSchema,
    courseVersionId: uuidSchema,
    classId: uuidSchema,
  }),
  withdrawCurriculum: record({
    withdrawalId: uuidSchema,
    courseVersionId: uuidSchema,
    pinnedAdoptions: integer,
  }),
  publishInstructionalTrack: record({
    trackId: uuidSchema,
    trackVersionId: uuidSchema,
    trackAdoptionId: uuidSchema,
    policyId: uuidSchema,
    title: string,
    learnerChoiceEnabled: boolean,
  }),
  listInstructionalTracks: page(
    record({
      trackAdoptionId: uuidSchema,
      trackVersionId: uuidSchema,
      title: string,
      learnerChoiceEnabled: boolean,
      switchingEnabled: boolean,
    }),
  ),
  chooseInstructionalTrack: record({
    selectionId: uuidSchema,
    classEnrollmentId: uuidSchema,
    policyId: uuidSchema,
    learnerChoice: boolean,
  }),
  publishCurriculumSupplement: record({
    supplementId: uuidSchema,
    revisionId: uuidSchema,
    courseVersionId: uuidSchema,
    state: string,
  }),
  startCourseAttempt: record({
    attemptId: uuidSchema,
    classEnrollmentId: uuidSchema,
    state: string,
    attemptNo: integer,
  }),
} as const;
