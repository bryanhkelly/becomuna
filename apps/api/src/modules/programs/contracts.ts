import { uuidSchema } from '../../foundation/http.js';

const string = { type: 'string' } as const;
const integer = { type: 'integer' } as const;
const boolean = { type: 'boolean' } as const;
const nullable = <T extends object>(schema: T) => ({ ...schema, nullable: true });
const record = (properties: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const page = (items: object) => record({items:{type:'array',items},nextCursor:nullable(string)});

export const programResponses = {
  listPrograms: page(record({id:uuidSchema,publisherId:uuidSchema,title:string,status:string})),
  listOfferings: page(record({offeringId:uuidSchema,offeringVersionId:uuidSchema,programId:uuidSchema,title:string,status:string,versionState:string,revision:integer,creditEligible:boolean})),
  listDeployments: page(record({id:uuidSchema,operationId:uuidSchema,offeringVersionId:uuidSchema,name:string,state:string})),
  getDeployment: record({id:uuidSchema,operationId:uuidSchema,offeringId:uuidSchema,offeringVersionId:uuidSchema,programId:uuidSchema,name:string,state:string,authorizationState:nullable(string),startsAt:nullable(string),endsAt:nullable(string),timezone:string,creditEligible:boolean,classes:{type:'array',items:record({id:uuidSchema,title:string,state:string,deliveryMode:string,capacity:nullable(integer),sessionCount:integer})}}),
  getClassRegistration: record({classId:uuidSchema,windowId:nullable(uuidSchema),title:string,deliveryMode:string,state:string,windowState:nullable(string),audience:nullable(string),capacity:nullable(integer),occupied:integer,held:integer,remaining:nullable(integer),sessionCount:integer,creditEligible:boolean,entitlementRequired:boolean}),
  getClassCurriculum: record({classId:uuidSchema,courseVersionId:nullable(uuidSchema),adoptionId:nullable(uuidSchema),classAdoptionId:nullable(uuidSchema),courseTitle:nullable(string),pinned:boolean,withdrawn:boolean}),
  listEnrollmentPlacements: page(record({enrollmentId:uuidSchema,deploymentId:uuidSchema,classEnrollmentId:uuidSchema,classId:uuidSchema,state:string,creditMode:string})),
  publishOffering: record({programId:uuidSchema,programVersionId:uuidSchema,offeringId:uuidSchema,offeringVersionId:uuidSchema,offeringStatus:string,versionState:string,creditEligible:boolean,registrationOpen:boolean}),
  deployOffering: record({deploymentId:uuidSchema,offeringVersionId:uuidSchema,authorizationId:uuidSchema,state:string,authorizationState:string}),
  placeClass: record({classId:uuidSchema,deploymentId:uuidSchema,deliveryMode:string,state:string,sessionCount:integer,capacity:nullable(integer)}),
  setClassRegistration: record({windowId:uuidSchema,classId:uuidSchema,state:string,audience:string,offeringStatus:string,idempotencyKey:string}),
  submitApplication: record({applicationId:uuidSchema,deploymentId:uuidSchema,personId:uuidSchema,state:string}),
  decideApplication: record({applicationId:uuidSchema,offerId:nullable(uuidSchema),decision:string,offerState:nullable(string)}),
  enrollInClass: record({enrollmentId:uuidSchema,classEnrollmentId:uuidSchema,classId:uuidSchema,personId:uuidSchema,previousId:nullable(uuidSchema),state:string,creditMode:string}),
  holdClassSeat: record({reservationId:uuidSchema,waitlistId:uuidSchema,classId:uuidSchema,personId:uuidSchema,state:string}),
  joinClassWaitlist: record({waitlistId:uuidSchema,classId:uuidSchema,personId:uuidSchema,state:string}),
  claimClassSeat: record({classEnrollmentId:uuidSchema,enrollmentId:uuidSchema,reservationState:string,creditMode:string}),
  releaseClassSeat: record({reservationId:uuidSchema,promotedReservationId:nullable(uuidSchema),state:string}),
  withdrawClassEnrollment: record({classEnrollmentId:uuidSchema,promotedReservationId:nullable(uuidSchema),state:string}),
  transferClassEnrollment: record({classEnrollmentId:uuidSchema,priorClassEnrollmentId:uuidSchema,targetClassId:uuidSchema,state:string}),
  authorizeClassRepeat: record({authorizationId:uuidSchema,personId:uuidSchema,priorClassEnrollmentId:uuidSchema,consumedByClassEnrollmentId:nullable(uuidSchema)}),
  openCohort: record({cohortId:uuidSchema,deploymentId:uuidSchema,state:string}),
  joinCohort: record({memberId:uuidSchema,cohortId:uuidSchema,enrollmentId:uuidSchema,classEnrollmentCreated:boolean}),
  associateCohortClass: record({linkId:uuidSchema,cohortId:uuidSchema,classId:uuidSchema}),
  registerContentAsset: record({assetId:uuidSchema,storageKey:string,digest:string}),
  grantContentRights: record({grantId:uuidSchema,assetId:uuidSchema,purpose:string}),
  authorCurriculum: record({courseId:uuidSchema,courseVersionId:uuidSchema,state:string,unitCount:integer}),
  reviewCurriculum: record({reviewId:uuidSchema,courseVersionId:uuidSchema,decision:string}),
  publishCurriculum: record({courseVersionId:uuidSchema,manifestId:nullable(uuidSchema),state:string,reviewDecision:string}),
  adoptCurriculum: record({adoptionId:uuidSchema,classAdoptionId:uuidSchema,courseVersionId:uuidSchema,classId:uuidSchema}),
  withdrawCurriculum: record({withdrawalId:uuidSchema,courseVersionId:uuidSchema,pinnedAdoptions:integer}),
  publishInstructionalTrack: record({trackId:uuidSchema,trackVersionId:uuidSchema,trackAdoptionId:uuidSchema,policyId:uuidSchema,title:string,learnerChoiceEnabled:boolean}),
  listInstructionalTracks: page(record({trackAdoptionId:uuidSchema,trackVersionId:uuidSchema,title:string,learnerChoiceEnabled:boolean,switchingEnabled:boolean})),
  chooseInstructionalTrack: record({selectionId:uuidSchema,classEnrollmentId:uuidSchema,policyId:uuidSchema,learnerChoice:boolean}),
  publishCurriculumSupplement: record({supplementId:uuidSchema,revisionId:uuidSchema,courseVersionId:uuidSchema,state:string}),
  startCourseAttempt: record({attemptId:uuidSchema,classEnrollmentId:uuidSchema,state:string,attemptNo:integer}),
} as const;
