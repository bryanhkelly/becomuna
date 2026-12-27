import type { FastifyInstance, FastifyRequest } from 'fastify';
import { readRequestSelection } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  bearerCredential,
  type IdentityVerifier,
} from '../../foundation/identity.js';
import {
  assertGuardianAuthorityScope,
  assertIdempotencyKey,
  collectionSchemaOf,
  errorSchema,
  guardianAuthorityScopeSchema,
  pageQuerySchema,
  recordSchemaOf,
  selectedOrganization,
  uuidSchema,
} from '../../foundation/http.js';
import {
  createOrganizationEventService,
  createOrganizationService,
  type OrganizationEventCommand,
  type OrganizationEventReschedule,
  type OrganizationEventRevision,
  type ComplianceDocumentChange,
  type ProfileChange,
  type SetupDetailsChange,
} from './service.js';

const text = { type: 'string' } as const;
const nullableText = { ...text, nullable: true } as const;
const organizationFields = {
  id: uuidSchema,
  name: text,
  status: text,
  entityRefId: uuidSchema,
} as const;
const organizationSummary = recordSchemaOf(organizationFields);
const organizationDetail = recordSchemaOf({
  id: uuidSchema,
  name: text,
  legalName: nullableText,
  status: text,
  entityRefId: uuidSchema,
});
const organizationTimezones = [
  'America/Los_Angeles',
  'America/Chicago',
  'America/New_York',
] as const;
const organizationSettings = recordSchemaOf({
  email: text,
  timezone: {
    type: 'string',
    enum: [...organizationTimezones],
    nullable: true,
  },
});
const organizationSettingsCommand = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'email', 'timezone'],
  properties: {
    id: uuidSchema,
    email: text,
    timezone: { type: 'string', enum: [...organizationTimezones] },
  },
} as const;
const operationRecord = recordSchemaOf({
  id: uuidSchema,
  organizationId: uuidSchema,
  name: text,
  kind: text,
  status: text,
  entityRefId: uuidSchema,
});
const siteFields = {
  id: uuidSchema,
  organizationId: uuidSchema,
  name: text,
  kind: text,
  timezone: text,
  status: text,
  entityRefId: uuidSchema,
} as const;
const siteSummary = recordSchemaOf(siteFields);
const siteDetail = recordSchemaOf({
  id: uuidSchema,
  organizationId: uuidSchema,
  operationId: uuidSchema,
  name: text,
  kind: text,
  timezone: text,
  status: text,
  entityRefId: uuidSchema,
});
const siteOperationalDetail = recordSchemaOf({
  id: uuidSchema,
  organizationId: uuidSchema,
  operationId: uuidSchema,
  name: text,
  kind: text,
  timezone: text,
  status: text,
  entityRefId: uuidSchema,
  revision: { type: 'integer', minimum: 1 },
});
const spaceRecord = recordSchemaOf({
  id: uuidSchema,
  siteId: uuidSchema,
  name: text,
  kind: text,
  status: text,
  capacity: { type: 'integer', nullable: true },
});
const invitationRecord = recordSchemaOf({
  invitationId: uuidSchema,
  assignmentId: uuidSchema,
  personId: uuidSchema,
  accountId: uuidSchema,
  organizationId: uuidSchema,
  roleCode: text,
  scopeKind: text,
  scopeId: uuidSchema,
  email: text,
  state: text,
  invitationCode: { type: 'string', minLength: 24, maxLength: 128 },
  invitationExpiresAt: { type: 'string', format: 'date-time' },
});
const invitationWithdrawalRecord = recordSchemaOf({
  invitationId: uuidSchema,
  assignmentId: uuidSchema,
  state: { type: 'string', enum: ['withdrawn'] },
  withdrawnAt: { type: 'string', format: 'date-time' },
});
const identityBindingRecord = recordSchemaOf({
  id: uuidSchema,
  personId: uuidSchema,
  issuer: text,
  accountStatus: text,
});

const nullableUuid = { ...uuidSchema, nullable: true } as const;
const nullableInstant = {
  type: 'string',
  format: 'date-time',
  nullable: true,
} as const;
const staffInvitationRecord = recordSchemaOf({
  invitationId: uuidSchema,
  assignmentId: uuidSchema,
  personId: uuidSchema,
  givenName: text,
  familyName: text,
  email: text,
  roleCode: text,
  scopeKind: text,
  scopeId: uuidSchema,
  state: {
    type: 'string',
    enum: ['invited', 'accepted', 'withdrawn', 'superseded', 'expired'],
  },
  createdAt: { type: 'string', format: 'date-time' },
  expiresAt: { type: 'string', format: 'date-time' },
  acceptedAt: nullableInstant,
  withdrawnAt: nullableInstant,
});
const roleAcceptance = recordSchemaOf({
  assignmentId: uuidSchema,
  state: text,
  validFrom: nullableInstant,
});
const roleRevocation = recordSchemaOf({
  assignmentId: uuidSchema,
  state: text,
  revokedAt: nullableInstant,
});
const roleAssignment = recordSchemaOf({
  assignmentId: uuidSchema,
  personId: uuidSchema,
  roleCode: text,
  scopeKind: text,
  scopeId: uuidSchema,
  state: text,
  validFrom: nullableInstant,
});
const personFields = {
  assignmentId: uuidSchema,
  personId: uuidSchema,
  givenName: text,
  familyName: text,
  roleCode: text,
  scopeKind: text,
  scopeId: uuidSchema,
} as const;
const directoryPerson = recordSchemaOf({
  ...personFields,
  validFrom: nullableInstant,
  validTo: nullableInstant,
});
const roleReview = recordSchemaOf({
  ...personFields,
  state: text,
  validFrom: nullableInstant,
  validTo: nullableInstant,
  revokedAt: nullableInstant,
});
const networkRecord = recordSchemaOf({
  id: uuidSchema,
  organizationId: uuidSchema,
  name: text,
  status: text,
  entityRefId: uuidSchema,
});
const affiliationRecord = recordSchemaOf({
  id: uuidSchema,
  typeCode: text,
  state: text,
  sourceKind: text,
  sourceId: nullableUuid,
  targetKind: text,
  targetId: nullableUuid,
  validFrom: nullableInstant,
  validTo: nullableInstant,
  acceptedBy: nullableUuid,
});
const affiliationAcceptance = recordSchemaOf({
  id: uuidSchema,
  state: text,
  acceptedBy: nullableUuid,
  validFrom: nullableInstant,
});
const affiliationRevocation = recordSchemaOf({
  id: uuidSchema,
  state: text,
  validTo: nullableInstant,
});
const tagRecord = recordSchemaOf({
  id: uuidSchema,
  organizationId: uuidSchema,
  label: text,
});
const tagAssignment = recordSchemaOf({
  id: uuidSchema,
  tagId: uuidSchema,
  entityRefId: uuidSchema,
  entityKind: text,
  entityId: uuidSchema,
});
const removedTag = recordSchemaOf({ id: uuidSchema });
const organizationRecord = recordSchemaOf({
  entityRefId: uuidSchema,
  kind: text,
  entityId: uuidSchema,
  name: text,
});
const channelChoice = recordSchemaOf({
  id: uuidSchema,
  channel: text,
  purpose: text,
  state: text,
});
const accountRecord = recordSchemaOf({
  personId: uuidSchema,
  accountId: uuidSchema,
  status: text,
});
const accessFields = {
  personId: uuidSchema,
  organizationId: uuidSchema,
  access: text,
} as const;
const suspendedAccount = recordSchemaOf({
  ...accessFields,
  accountStatus: text,
});
const restoredAccount = recordSchemaOf(accessFields);
const guardianAuthority = recordSchemaOf({
  authorityId: uuidSchema,
  guardianId: uuidSchema,
  dependentId: uuidSchema,
  scope: guardianAuthorityScopeSchema,
});
const profileFields = {
  id: uuidSchema,
  personId: uuidSchema,
  operationId: uuidSchema,
  displayName: text,
} as const;
const savedProfile = recordSchemaOf({
  ...profileFields,
  localIdentifier: nullableText,
});
const listedProfile = recordSchemaOf({
  ...profileFields,
  birthDate: { type: 'string', format: 'date', nullable: true },
  localIdentifier: nullableText,
});

/** Organization idle limit for sessions on unmanaged devices; null when the
 * organization sets none. */
const sessionPolicySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'idleTimeoutMinutes', 'updatedAt'],
  properties: {
    organizationId: uuidSchema,
    idleTimeoutMinutes: {
      type: ['integer', 'null'],
      minimum: 5,
      maximum: 1440,
    },
    updatedAt: { type: ['string', 'null'] },
  },
} as const;

const securityEventPerson = {
  type: ['object', 'null'],
  additionalProperties: false,
  required: ['personId', 'name'],
  properties: { personId: uuidSchema, name: { type: 'string' } },
} as const;

/** One organization security event. Names, times and counts only. */
const securityEventRecord = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'action',
    'occurredAt',
    'actor',
    'subject',
    'revokedCount',
    'idleTimeoutMinutes',
  ],
  properties: {
    id: uuidSchema,
    action: {
      type: 'string',
      enum: [
        'organization.session_policy.changed',
        'organization.person.signed_out',
        'account.sign_in.new_device',
        'account.sign_in.reported_unrecognized',
        'account.sign_in_device.forgotten',
      ],
    },
    occurredAt: { type: 'string' },
    actor: securityEventPerson,
    subject: securityEventPerson,
    revokedCount: { type: ['integer', 'null'], minimum: 0 },
    idleTimeoutMinutes: { type: ['integer', 'null'] },
  },
} as const;

const personRecordInstant = { type: 'string', format: 'date-time' } as const;
const nullableRecordInstant = {
  ...personRecordInstant,
  nullable: true,
} as const;
const personRecordRole = recordSchemaOf({
  assignmentId: uuidSchema,
  roleCode: text,
  scopeKind: text,
  scopeId: uuidSchema,
  state: { type: 'string', enum: ['pending', 'active', 'inactive', 'revoked'] },
  createdAt: personRecordInstant,
  validFrom: nullableRecordInstant,
  validTo: nullableRecordInstant,
  revokedAt: nullableRecordInstant,
});
const personRecordAuthority = recordSchemaOf({
  authorityId: uuidSchema,
  personId: uuidSchema,
  givenName: text,
  familyName: text,
  scope: guardianAuthorityScopeSchema,
  state: { type: 'string', enum: ['active', 'inactive', 'revoked'] },
  validFrom: personRecordInstant,
  validTo: nullableRecordInstant,
  revokedAt: nullableRecordInstant,
  revocable: { type: 'boolean' },
});
const personRecordOperationStaff = recordSchemaOf({
  assignmentId: uuidSchema,
  operationId: uuidSchema,
  operationName: text,
  role: text,
  createdAt: personRecordInstant,
  validFrom: personRecordInstant,
  validTo: nullableRecordInstant,
});
const personRecordClass = {
  classId: uuidSchema,
  classTitle: text,
  classState: text,
  deliveryMode: text,
  classStartsAt: nullableRecordInstant,
  classEndsAt: nullableRecordInstant,
  deploymentId: uuidSchema,
} as const;
const personRecordClassStaff = recordSchemaOf({
  assignmentId: uuidSchema,
  ...personRecordClass,
  deploymentName: text,
  role: text,
  createdAt: personRecordInstant,
  validFrom: personRecordInstant,
  validTo: nullableRecordInstant,
});
const personRecordProgramEnrollment = recordSchemaOf({
  enrollmentId: uuidSchema,
  deploymentId: uuidSchema,
  deploymentName: text,
  operationId: uuidSchema,
  admissionOfferId: nullableUuid,
  state: text,
  createdAt: personRecordInstant,
  startsAt: personRecordInstant,
  endsAt: nullableRecordInstant,
});
const personRecordClassEnrollment = recordSchemaOf({
  classEnrollmentId: uuidSchema,
  enrollmentId: uuidSchema,
  ...personRecordClass,
  operationId: uuidSchema,
  state: text,
  creditMode: text,
  createdAt: personRecordInstant,
  startsAt: personRecordInstant,
  endsAt: nullableRecordInstant,
});
const personRecordAcademic = recordSchemaOf({
  academicStudentId: uuidSchema,
  studentNumber: text,
  status: text,
  createdAt: personRecordInstant,
});
const personRecordProfile = recordSchemaOf({
  profileId: uuidSchema,
  operationId: uuidSchema,
  operationName: text,
  displayName: text,
  localIdentifier: nullableText,
  birthDate: { type: 'string', format: 'date', nullable: true },
  createdAt: personRecordInstant,
});
const personRecordActivity = recordSchemaOf({
  occurredAt: personRecordInstant,
  kind: text,
  recordId: uuidSchema,
  summary: text,
});
const organizationPersonRecord = recordSchemaOf({
  personId: uuidSchema,
  organizationId: uuidSchema,
  givenName: text,
  familyName: text,
  preferredName: nullableText,
  status: text,
  createdAt: personRecordInstant,
  canManage: { type: 'boolean' },
  email: nullableText,
  account: {
    ...recordSchemaOf({
      accountId: uuidSchema,
      status: text,
      disabledAt: nullableRecordInstant,
    }),
    nullable: true,
  },
  roles: { type: 'array', items: personRecordRole },
  guardians: { type: 'array', items: personRecordAuthority },
  dependents: { type: 'array', items: personRecordAuthority },
  operationStaff: { type: 'array', items: personRecordOperationStaff },
  classStaff: { type: 'array', items: personRecordClassStaff },
  programEnrollments: { type: 'array', items: personRecordProgramEnrollment },
  classEnrollments: { type: 'array', items: personRecordClassEnrollment },
  academicRecords: { type: 'array', items: personRecordAcademic },
  operationProfiles: { type: 'array', items: personRecordProfile },
  activity: { type: 'array', items: personRecordActivity },
});
const personDirectoryEntry = recordSchemaOf({
  personId: uuidSchema,
  givenName: text,
  familyName: text,
  preferredName: nullableText,
  roles: {
    type: 'array',
    items: recordSchemaOf({
      assignmentId: uuidSchema,
      roleCode: text,
      scopeKind: text,
      scopeId: uuidSchema,
      state: { type: 'string', enum: ['pending', 'active', 'scheduled'] },
    }),
  },
  /** Enrollment affiliates a learner, with or without a role. */
  enrollmentState: {
    type: ['string', 'null'],
    enum: ['enrolled', 'former', null],
  },
});
const tagAudience = { type: 'string', enum: ['staff', 'admin'] } as const;
const peopleViewEntry = recordSchemaOf({
  ...personDirectoryEntry.properties,
  tags: {
    type: 'array',
    items: recordSchemaOf({
      id: uuidSchema,
      label: text,
      audience: tagAudience,
    }),
  },
  favorite: { type: 'boolean' },
});
const itemsOf = <T extends object>(item: T) =>
  ({
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: { items: { type: 'array', items: item } },
  }) as const;
const peopleFacet = recordSchemaOf({
  facet: { type: 'string', enum: ['all', 'state', 'role', 'favorites'] },
  key: text,
  count: { type: 'integer', minimum: 0 },
});
const tagCatalogEntry = recordSchemaOf({
  id: uuidSchema,
  label: text,
  audience: tagAudience,
  archivedAt: nullableInstant,
  personCount: { type: 'integer', minimum: 0 },
});
const tagState = recordSchemaOf({
  id: uuidSchema,
  label: text,
  audience: tagAudience,
  archivedAt: nullableInstant,
});
const personTagState = recordSchemaOf({
  personId: uuidSchema,
  tagId: uuidSchema,
  tagged: { type: 'boolean' },
});
const personFavoriteState = recordSchemaOf({
  personId: uuidSchema,
  favorite: { type: 'boolean' },
});
const personListEntry = recordSchemaOf({
  id: uuidSchema,
  name: text,
  createdAt: personRecordInstant,
  memberCount: { type: 'integer', minimum: 0 },
});
const personListState = recordSchemaOf({ id: uuidSchema, name: text });
const archivedPersonList = recordSchemaOf({ id: uuidSchema });
const personListMemberState = recordSchemaOf({
  listId: uuidSchema,
  personId: uuidSchema,
  member: { type: 'boolean' },
});
const personMatches = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: recordSchemaOf({
        personId: uuidSchema,
        givenName: text,
        familyName: text,
        established: { type: 'boolean' },
      }),
    },
  },
} as const;
const decimalAmount = {
  type: 'string',
  pattern: '^-?[0-9]+(\\.[0-9]+)?$',
} as const;
const nullableBoolean = { type: 'boolean', nullable: true } as const;
const personParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'personId'],
  properties: { organizationId: uuidSchema, personId: uuidSchema },
} as const;
const personScheduleEntry = recordSchemaOf({
  eventId: uuidSchema,
  sourceKind: {
    type: 'string',
    enum: ['teaching', 'learning', 'supervision', 'conference'],
  },
  sourceId: uuidSchema,
  classId: nullableUuid,
  title: text,
  state: text,
  operationId: uuidSchema,
  startsAt: personRecordInstant,
  endsAt: personRecordInstant,
  timezone: text,
});
const nullableArrayOf = (items: object) =>
  ({ type: 'array', items, nullable: true }) as const;
const personDetails = recordSchemaOf({
  adult: nullableBoolean,
  teachingLoad: {
    type: 'array',
    items: recordSchemaOf({
      classId: uuidSchema,
      title: text,
      role: text,
      activeLearners: { type: 'integer', minimum: 0 },
      sessionsNextWeek: { type: 'integer', minimum: 0 },
    }),
  },
  classAge: {
    type: 'array',
    items: recordSchemaOf({
      classId: uuidSchema,
      title: text,
      ageClassification: nullableText,
      authorizedPickupRequired: nullableBoolean,
    }),
  },
  collectors: nullableArrayOf(
    recordSchemaOf({
      authorizationId: uuidSchema,
      personId: uuidSchema,
      givenName: text,
      familyName: text,
      validFrom: personRecordInstant,
      validTo: nullableRecordInstant,
    }),
  ),
  custodyHold: nullableBoolean,
  communication: {
    ...recordSchemaOf({
      quietHours: {
        ...recordSchemaOf({ startsAt: text, endsAt: text, timeZone: text }),
        nullable: true,
      },
      preferences: {
        type: 'array',
        items: recordSchemaOf({ channel: text, purpose: text, state: text }),
      },
    }),
    nullable: true,
  },
  audit: nullableArrayOf(
    recordSchemaOf({
      auditId: uuidSchema,
      occurredAt: personRecordInstant,
      action: text,
      objectType: text,
      objectId: uuidSchema,
      actorId: nullableUuid,
      actorName: nullableText,
    }),
  ),
  admissions: nullableArrayOf(
    recordSchemaOf({
      applicationId: uuidSchema,
      deploymentId: uuidSchema,
      deploymentName: text,
      state: text,
      submittedAt: nullableRecordInstant,
      decision: nullableText,
      offerState: nullableText,
    }),
  ),
  purchases: nullableArrayOf(
    recordSchemaOf({
      purchaseOrderId: uuidSchema,
      state: text,
      currency: text,
      total: decimalAmount,
      buyer: { type: 'boolean' },
      createdAt: personRecordInstant,
    }),
  ),
  invoices: nullableArrayOf(
    recordSchemaOf({
      invoiceId: uuidSchema,
      state: text,
      currency: text,
      total: decimalAmount,
      paid: decimalAmount,
      issuedAt: nullableRecordInstant,
    }),
  ),
  credentials: nullableArrayOf(
    recordSchemaOf({
      issuanceId: uuidSchema,
      title: text,
      issuedAt: personRecordInstant,
      expiresAt: nullableRecordInstant,
      revokedAt: nullableRecordInstant,
      verificationCode: text,
    }),
  ),
  qualifications: nullableArrayOf(
    recordSchemaOf({
      qualificationId: uuidSchema,
      kind: text,
      title: nullableText,
      issuer: text,
      identifier: nullableText,
      validFrom: personRecordInstant,
      validTo: nullableRecordInstant,
      state: {
        type: 'string',
        enum: ['pending', 'verified', 'rejected', 'expired', 'revoked'],
      },
      expiringSoon: { type: 'boolean' },
      verifiedAt: nullableRecordInstant,
      verifiedByName: nullableText,
      revokedAt: nullableRecordInstant,
      revocationReason: nullableText,
    }),
  ),
  canOffboard: { type: 'boolean' },
  canRecordQualifications: { type: 'boolean' },
  canAddGuardian: { type: 'boolean' },
});
const roleEnd = recordSchemaOf({
  assignmentId: uuidSchema,
  validTo: nullableRecordInstant,
});
const offboarding = recordSchemaOf({
  personId: uuidSchema,
  organizationId: uuidSchema,
  endedClassStaffing: { type: 'integer', minimum: 0 },
  endedPlacements: { type: 'integer', minimum: 0 },
  revokedRoles: { type: 'integer', minimum: 0 },
});
const qualificationState = recordSchemaOf({
  qualificationId: uuidSchema,
  state: {
    type: 'string',
    enum: ['pending', 'verified', 'rejected', 'expired', 'revoked'],
  },
});
const expiringQualification = recordSchemaOf({
  qualificationId: uuidSchema,
  personId: uuidSchema,
  givenName: text,
  familyName: text,
  kind: text,
  title: nullableText,
  validTo: personRecordInstant,
  expired: { type: 'boolean' },
});
const qualificationKinds = [
  'license',
  'certification',
  'degree',
  'clearance',
  'training',
  'other',
] as const;
/** What forms may offer by name; becomuna_auth.list_record_choices decides who. */
const recordChoiceKinds = [
  'admission_offer',
  'assessment_administration',
  'assessment_result',
  'assessment_version',
  'brand_version',
  'class_calendar',
  'class_grade',
  'class_placement',
  'class_room',
  'class_session',
  'cohort',
  'competency_version',
  'course_version',
  'coverage_attestation',
  'coverage_proposal',
  'curriculum_file',
  'direct_license',
  'distribution_grant',
  'document_version',
  'funding_allocation',
  'funding_application',
  'funding_claim',
  'funding_opportunity',
  'graduation_decision',
  'graduation_requirement',
  'item_bank',
  'item_version',
  'metric_observation',
  'network',
  'official_grade',
  'participation_policy',
  'prior_class_enrollment',
  'program_enrollment',
  'recruitment_list',
  'registered_file',
  'repeat_authorization',
  'seat_hold',
  'sender',
  'survey_campaign',
  'survey_question',
  'survey_version',
  'tag_assignment',
];

const readErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;

const writeErrors = {
  ...readErrors,
  409: errorSchema,
  422: errorSchema,
} as const;

const personaRoles = [
  'teacher',
  'registrar',
  'room_facilitator',
  'site_leader',
  'learner',
  'guardian',
  'partner_administrator',
] as const;

const assignmentRoles = [
  ...personaRoles,
  'organization_administrator',
  'credential_author',
  'credential_approver',
  'credential_issuer',
  'credential_revoker',
] as const;

const scopeKinds = [
  'organization',
  'operation',
  'site',
  'network',
  'class',
] as const;

const organizationParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId'],
  properties: { organizationId: uuidSchema },
} as const;

const siteParams = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'siteId'],
  properties: { organizationId: uuidSchema, siteId: uuidSchema },
} as const;

function credential(request: FastifyRequest): string {
  return bearerCredential(request.headers.authorization);
}

function organizationId(request: FastifyRequest): string {
  return (request.params as { organizationId: string }).organizationId;
}

export function registerOrganizationRoutes(
  app: FastifyInstance,
  database: Database,
  verifier: IdentityVerifier | undefined,
): void {
  const service = createOrganizationService(database, verifier);

  app.get(
    '/api/v1/organizations',
    {
      schema: {
        operationId: 'listOrganizations',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(organizationSummary),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.listOrganizations(
        credential(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations',
    {
      schema: {
        operationId: 'createOrganization',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'name'],
          properties: {
            id: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            legalName: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          201: organizationDetail,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        name: string;
        legalName?: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createOrganization(
            credential(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId',
    {
      schema: {
        operationId: 'getOrganization',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        response: {
          200: organizationDetail,
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.getOrganization(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/settings',
    {
      schema: {
        operationId: 'getOrganizationSettings',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        response: {
          200: organizationSettings,
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.getOrganizationSettings(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
      ),
  );

  app.put(
    '/api/v1/organizations/:organizationId/settings',
    {
      schema: {
        operationId: 'updateOrganizationSettings',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: organizationSettingsCommand,
        response: {
          200: organizationSettings,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        email: string;
        timezone: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply.send(
        await service.updateOrganizationSettings(
          credential(request),
          organizationId(request),
          selectedOrganization(request),
          body,
        ),
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/operations',
    {
      schema: {
        operationId: 'createOperation',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'name', 'kind'],
          properties: {
            id: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            kind: { type: 'string', minLength: 1, maxLength: 40 },
          },
        },
        response: {
          201: operationRecord,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as { id: string; name: string; kind: string };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createOperation(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/operations',
    {
      schema: {
        operationId: 'listOperations',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(operationRecord), ...readErrors },
      },
    },
    async (request) =>
      service.listOperations(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/me/sites',
    {
      schema: {
        operationId: 'createOwnSite',
        tags: ['Organization'],
        description:
          'Creates a site in a new organization the signed-in person administers, with one operation. It needs no existing authority and grants none over other organizations. Retrying with the same identifiers returns the same site.',
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'organizationId',
            'operationId',
            'siteId',
            'siteName',
            'timezone',
            'siteKind',
          ],
          properties: {
            organizationId: uuidSchema,
            operationId: uuidSchema,
            siteId: uuidSchema,
            siteName: {
              type: 'string',
              minLength: 2,
              maxLength: 160,
              pattern: '^\\S(.*\\S)?$',
            },
            organizationName: {
              type: 'string',
              minLength: 2,
              maxLength: 160,
              pattern: '^\\S(.*\\S)?$',
            },
            timezone: { type: 'string', minLength: 1, maxLength: 80 },
            siteKind: {
              type: 'string',
              enum: ['physical', 'virtual'],
              description:
                'Whether learning happens in person (physical) or online (virtual).',
            },
          },
        },
        response: {
          201: {
            type: 'object',
            additionalProperties: false,
            required: [
              'organizationId',
              'operationId',
              'siteId',
              'siteName',
              'organizationName',
            ],
            properties: {
              organizationId: uuidSchema,
              operationId: uuidSchema,
              siteId: uuidSchema,
              siteName: { type: 'string' },
              organizationName: { type: 'string' },
            },
          },
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        organizationId: string;
        operationId: string;
        siteId: string;
        siteName: string;
        organizationName?: string;
        timezone: string;
        siteKind: 'physical' | 'virtual';
      };
      assertIdempotencyKey(request, body.siteId);
      return reply
        .status(201)
        .send(await service.createOwnSite(credential(request), body));
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/sites',
    {
      schema: {
        operationId: 'createSite',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'operationId', 'name', 'kind', 'timezone'],
          properties: {
            id: uuidSchema,
            operationId: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            kind: { type: 'string', minLength: 1, maxLength: 40 },
            timezone: { type: 'string', minLength: 1, maxLength: 80 },
          },
        },
        response: {
          201: siteDetail,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        operationId: string;
        name: string;
        kind: string;
        timezone: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createSite(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/sites',
    {
      schema: {
        operationId: 'listSites',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(siteSummary), ...readErrors },
      },
    },
    async (request) =>
      service.listSites(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/sites/:siteId',
    {
      schema: {
        operationId: 'getSite',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: siteParams,
        response: { 200: siteOperationalDetail, ...readErrors },
      },
    },
    async (request) =>
      service.getSite(
        credential(request),
        organizationId(request),
        (request.params as { siteId: string }).siteId,
        selectedOrganization(request),
      ),
  );

  const expectedProfile = {
    siteId: uuidSchema,
    organizationId: uuidSchema,
    profileRevision: nullableUuid,
    name: text,
    timezone: text,
    status: text,
  };
  const profile = recordSchemaOf({
    ...expectedProfile,
    organizationName: text,
    kind: text,
    delivery: { type: 'string', enum: ['in_person', 'hybrid', 'online'] },
    organizationSlug: nullableText,
    siteSlug: nullableText,
    address: { type: 'object', additionalProperties: true, nullable: true },
    mailingAddress: {
      type: 'object',
      additionalProperties: true,
      nullable: true,
    },
    inPersonSpaces: { type: 'integer', minimum: 0 },
    details: recordSchemaOf({
      description: nullableText,
      communityServed: nullableText,
      contactEmail: nullableText,
      contactPhone: nullableText,
      websiteUrl: nullableText,
    }),
  });
  app.get(
    '/api/v1/organizations/:organizationId/sites/:siteId/profile',
    {
      schema: {
        operationId: 'getSiteProfile',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: siteParams,
        response: { 200: profile, ...readErrors },
      },
    },
    async (request) =>
      service.getSiteProfile(
        credential(request),
        organizationId(request),
        (request.params as { siteId: string }).siteId,
        selectedOrganization(request),
      ),
  );
  app.post(
    '/api/v1/organizations/:organizationId/sites/:siteId/profile',
    {
      schema: {
        operationId: 'updateSiteProfile',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: siteParams,
        body: recordSchemaOf({
          id: uuidSchema,
          expected: recordSchemaOf(expectedProfile),
          name: { type: 'string', minLength: 1, maxLength: 200 },
          timezone: { type: 'string', minLength: 1, maxLength: 128 },
        }),
        response: { 200: profile, ...writeErrors },
      },
    },
    async (request) => {
      const body = request.body as ProfileChange;
      assertIdempotencyKey(request, body.id);
      return service.updateSiteProfile(
        credential(request),
        organizationId(request),
        (request.params as { siteId: string }).siteId,
        selectedOrganization(request),
        body,
      );
    },
  );

  // Launch Studio's form sections and site settings save the same site
  // facts through this one command.
  const addressPart = (maxLength: number) => ({
    type: 'string',
    minLength: 1,
    maxLength,
  });
  const postalAddress = {
    type: 'object',
    nullable: true,
    additionalProperties: false,
    required: ['line1', 'city', 'country'],
    properties: {
      line1: addressPart(200),
      line2: addressPart(200),
      city: addressPart(200),
      region: addressPart(200),
      postalCode: addressPart(20),
      country: { type: 'string', pattern: '^[A-Z]{2}$' },
    },
  };
  const optionalText = (maxLength: number) => ({
    type: 'string',
    maxLength,
    nullable: true,
  });
  app.post(
    '/api/v1/organizations/:organizationId/sites/:siteId/setup-details',
    {
      schema: {
        operationId: 'updateSiteSetupDetails',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: siteParams,
        body: recordSchemaOf({
          id: uuidSchema,
          expected: recordSchemaOf({
            siteId: uuidSchema,
            organizationId: uuidSchema,
            profileRevision: nullableUuid,
            status: text,
          }),
          delivery: { type: 'string', enum: ['in_person', 'hybrid', 'online'] },
          address: postalAddress,
          mailingAddress: postalAddress,
          description: optionalText(2000),
          communityServed: optionalText(500),
          contactEmail: optionalText(254),
          contactPhone: optionalText(40),
          websiteUrl: optionalText(500),
        }),
        response: { 200: profile, ...writeErrors },
      },
    },
    async (request) => {
      const body = request.body as SetupDetailsChange;
      assertIdempotencyKey(request, body.id);
      return service.updateSiteSetupDetails(
        credential(request),
        organizationId(request),
        (request.params as { siteId: string }).siteId,
        selectedOrganization(request),
        body,
      );
    },
  );

  // Compliance documents: permits, inspections, insurance and policies.
  const dateText = {
    type: 'string',
    format: 'date',
    nullable: true,
  };
  // As the files module's site document upload returns it.
  const complianceDocumentFile = recordSchemaOf({
    uploadId: uuidSchema,
    name: { type: 'string', minLength: 1, maxLength: 255 },
    contentType: {
      type: 'string',
      enum: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'],
    },
    size: { type: 'integer', minimum: 1, maximum: 26_214_400 },
  });
  const complianceDocument = recordSchemaOf({
    id: uuidSchema,
    documentType: text,
    title: text,
    issuer: nullableText,
    referenceNumber: nullableText,
    issuedOn: { type: 'string', format: 'date', nullable: true },
    expiresOn: { type: 'string', format: 'date', nullable: true },
    remindDays: { type: 'integer', minimum: 0, maximum: 365 },
    notes: nullableText,
    revision: { type: 'integer', minimum: 1 },
    status: { type: 'string', enum: ['valid', 'expiring', 'expired'] },
    daysUntilExpiry: { type: 'integer', nullable: true },
    updatedAt: { type: 'string', format: 'date-time' },
    file: { ...complianceDocumentFile, nullable: true },
  });
  const complianceParams = recordSchemaOf({
    organizationId: uuidSchema,
    siteId: uuidSchema,
    documentId: uuidSchema,
  });
  app.get(
    '/api/v1/organizations/:organizationId/sites/:siteId/compliance-documents',
    {
      schema: {
        operationId: 'listSiteComplianceDocuments',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: siteParams,
        response: {
          200: recordSchemaOf({
            siteId: uuidSchema,
            organizationId: uuidSchema,
            delivery: {
              type: 'string',
              enum: ['in_person', 'hybrid', 'online'],
            },
            today: { type: 'string', format: 'date' },
            types: {
              type: 'array',
              items: recordSchemaOf({
                key: text,
                label: text,
                group: text,
                physicalOnly: { type: 'boolean' },
                recommended: { type: 'boolean' },
                expires: { type: 'boolean' },
              }),
            },
            documents: { type: 'array', items: complianceDocument },
            missing: { type: 'array', items: text },
            summary: recordSchemaOf({
              valid: { type: 'integer', minimum: 0 },
              expiring: { type: 'integer', minimum: 0 },
              expired: { type: 'integer', minimum: 0 },
              missing: { type: 'integer', minimum: 0 },
            }),
          }),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.listSiteComplianceDocuments(
        credential(request),
        organizationId(request),
        (request.params as { siteId: string }).siteId,
        selectedOrganization(request),
      ),
  );
  app.put(
    '/api/v1/organizations/:organizationId/sites/:siteId/compliance-documents/:documentId',
    {
      schema: {
        operationId: 'recordSiteComplianceDocument',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: complianceParams,
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 0 },
          documentType: { type: 'string', minLength: 1, maxLength: 64 },
          title: { type: 'string', minLength: 1, maxLength: 120 },
          issuer: optionalText(200),
          referenceNumber: optionalText(120),
          issuedOn: dateText,
          expiresOn: dateText,
          remindDays: { type: 'integer', minimum: 0, maximum: 365 },
          notes: optionalText(2000),
          fileUploadId: { ...uuidSchema, nullable: true },
        }),
        response: { 200: complianceDocument, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as { siteId: string; documentId: string };
      return service.recordSiteComplianceDocument(
        credential(request),
        organizationId(request),
        params.siteId,
        params.documentId,
        selectedOrganization(request),
        request.body as ComplianceDocumentChange,
      );
    },
  );
  app.post(
    '/api/v1/organizations/:organizationId/sites/:siteId/compliance-documents/:documentId/archive',
    {
      schema: {
        operationId: 'archiveSiteComplianceDocument',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: complianceParams,
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
        }),
        response: {
          200: recordSchemaOf({ archived: { type: 'boolean', enum: [true] } }),
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as { siteId: string; documentId: string };
      return service.archiveSiteComplianceDocument(
        credential(request),
        organizationId(request),
        params.siteId,
        params.documentId,
        selectedOrganization(request),
        (request.body as { expectedRevision: number }).expectedRevision,
      );
    },
  );

  app.get(
    '/api/v1/me/role-invitations',
    {
      schema: {
        operationId: 'listMyPendingRoleInvitations',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              assignmentId: uuidSchema,
              roleCode: text,
              roleName: text,
              organizationId: uuidSchema,
              organizationName: text,
              scopeKind: text,
              scopeId: uuidSchema,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.listPendingRoles(
        credential(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/sites/:siteId/transitions',
    {
      schema: {
        operationId: 'transitionSite',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: siteParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'expectedRevision', 'action'],
          properties: {
            id: uuidSchema,
            expectedRevision: { type: 'integer', minimum: 1 },
            action: { type: 'string', enum: ['close', 'reopen'] },
          },
        },
        response: { 200: siteOperationalDetail, ...writeErrors },
      },
    },
    async (request) => {
      const body = request.body as {
        id: string;
        expectedRevision: number;
        action: 'close' | 'reopen';
      };
      assertIdempotencyKey(request, body.id);
      return service.transitionSite(
        credential(request),
        organizationId(request),
        (request.params as { siteId: string }).siteId,
        selectedOrganization(request),
        body,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/spaces',
    {
      schema: {
        operationId: 'listSpaces',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(spaceRecord), ...readErrors },
      },
    },
    async (request) =>
      service.listSpaces(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/spaces',
    {
      schema: {
        operationId: 'createSpace',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'siteId', 'name', 'kind'],
          properties: {
            id: uuidSchema,
            siteId: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            kind: { type: 'string', minLength: 1, maxLength: 40 },
            capacity: { type: 'integer', minimum: 0, maximum: 100000 },
          },
        },
        response: {
          201: spaceRecord,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        siteId: string;
        name: string;
        kind: string;
        capacity?: number;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createSpace(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/invitations',
    {
      schema: {
        operationId: 'listStaffInvitations',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(staffInvitationRecord),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.listInvitations(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/invitations',
    {
      schema: {
        operationId: 'createStaffInvitation',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'assignmentId',
            'personId',
            'accountId',
            'grantId',
            'contactId',
            'givenName',
            'familyName',
            'email',
            'roleCode',
            'scopeKind',
            'scopeId',
          ],
          properties: {
            assignmentId: uuidSchema,
            personId: uuidSchema,
            accountId: uuidSchema,
            grantId: uuidSchema,
            contactId: uuidSchema,
            givenName: { type: 'string', minLength: 1, maxLength: 80 },
            familyName: { type: 'string', minLength: 1, maxLength: 80 },
            email: { type: 'string', minLength: 3, maxLength: 200 },
            roleCode: { type: 'string', enum: [...personaRoles] },
            scopeKind: {
              type: 'string',
              enum: [...scopeKinds],
            },
            scopeId: uuidSchema,
          },
        },
        response: {
          201: invitationRecord,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        assignmentId: string;
        personId: string;
        accountId: string;
        grantId: string;
        contactId: string;
        givenName: string;
        familyName: string;
        email: string;
        roleCode: string;
        scopeKind: string;
        scopeId: string;
      };
      assertIdempotencyKey(request, body.assignmentId);
      return reply
        .status(201)
        .send(
          await service.invite(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/invitations/:invitationId/withdrawal',
    {
      schema: {
        operationId: 'withdrawStaffInvitation',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'invitationId'],
          properties: {
            organizationId: uuidSchema,
            invitationId: uuidSchema,
          },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId'],
          properties: { assignmentId: uuidSchema },
        },
        response: {
          200: invitationWithdrawalRecord,
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        invitationId: string;
      };
      return service.withdrawInvitation(
        credential(request),
        params.organizationId,
        selectedOrganization(request),
        params.invitationId,
        request.body as { assignmentId: string },
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/identity-bindings',
    {
      schema: {
        operationId: 'bindStaffIdentity',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'personId', 'idToken'],
          properties: {
            id: uuidSchema,
            personId: uuidSchema,
            idToken: { type: 'string', minLength: 20, maxLength: 8192 },
          },
        },
        response: {
          201: identityBindingRecord,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        personId: string;
        idToken: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.bindIdentity(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    '/api/v1/role-assignments/:assignmentId/acceptance',
    {
      schema: {
        operationId: 'acceptRoleAssignment',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId'],
          properties: { assignmentId: uuidSchema },
        },
        response: {
          200: roleAcceptance,
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as { assignmentId: string };
      return service.acceptRole(credential(request), params.assignmentId);
    },
  );

  app.post(
    '/api/v1/role-assignments/:assignmentId/revocation',
    {
      schema: {
        operationId: 'revokeRoleAssignment',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId'],
          properties: { assignmentId: uuidSchema },
        },
        response: {
          200: roleRevocation,
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as { assignmentId: string };
      return service.revokeRole(
        credential(request),
        params.assignmentId,
        selectedOrganization(request),
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/role-assignments',
    {
      schema: {
        operationId: 'assignRole',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'assignmentId',
            'personId',
            'roleCode',
            'scopeKind',
            'scopeId',
          ],
          properties: {
            assignmentId: uuidSchema,
            personId: uuidSchema,
            roleCode: { type: 'string', enum: [...assignmentRoles] },
            scopeKind: {
              type: 'string',
              enum: [...scopeKinds],
            },
            scopeId: uuidSchema,
          },
        },
        response: {
          201: roleAssignment,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        assignmentId: string;
        personId: string;
        roleCode: string;
        scopeKind: string;
        scopeId: string;
      };
      assertIdempotencyKey(request, body.assignmentId);
      return reply
        .status(201)
        .send(
          await service.assignRole(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/people',
    {
      schema: {
        operationId: 'listOrganizationPeople',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
            roleCode: { type: 'string', maxLength: 80 },
            name: { type: 'string', maxLength: 80 },
          },
        },
        response: { 200: collectionSchemaOf(directoryPerson), ...readErrors },
      },
    },
    async (request) =>
      service.listPeople(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as {
          limit?: number;
          cursor?: string;
          roleCode?: string;
          name?: string;
        },
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/person-directory',
    {
      schema: {
        operationId: 'listOrganizationPersonDirectory',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
            roleCode: { type: 'string', maxLength: 80 },
            name: { type: 'string', maxLength: 80 },
            siteId: uuidSchema,
            state: { type: 'string', enum: ['active', 'pending', 'former'] },
          },
        },
        response: {
          200: collectionSchemaOf(personDirectoryEntry),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.personDirectory(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as {
          limit?: number;
          cursor?: string;
          roleCode?: string;
          name?: string;
          siteId?: string;
          state?: 'active' | 'pending' | 'former';
        },
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/guardian-choices',
    {
      schema: {
        operationId: 'listGuardianChoices',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              personId: uuidSchema,
              givenName: text,
              familyName: text,
            }),
          ),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.guardianChoices(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/people-view',
    {
      schema: {
        operationId: 'listOrganizationPeopleView',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
            roleCode: { type: 'string', maxLength: 80 },
            name: { type: 'string', maxLength: 80 },
            siteId: uuidSchema,
            state: { type: 'string', enum: ['active', 'pending', 'former'] },
            tagId: uuidSchema,
            listId: uuidSchema,
            favorites: { type: 'boolean' },
          },
        },
        response: { 200: collectionSchemaOf(peopleViewEntry), ...readErrors },
      },
    },
    async (request) =>
      service.peopleView(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as {
          limit?: number;
          cursor?: string;
          roleCode?: string;
          name?: string;
          siteId?: string;
          state?: 'active' | 'pending' | 'former';
          tagId?: string;
          listId?: string;
          favorites?: boolean;
        },
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/people-facets',
    {
      schema: {
        operationId: 'listOrganizationPeopleFacets',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        response: { 200: itemsOf(peopleFacet), ...readErrors },
      },
    },
    async (request) =>
      service.peopleFacets(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/tag-catalog',
    {
      schema: {
        operationId: 'listTagCatalog',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { includeArchived: { type: 'boolean' } },
        },
        response: { 200: itemsOf(tagCatalogEntry), ...readErrors },
      },
    },
    async (request) =>
      service.tagCatalog(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { includeArchived?: boolean },
      ),
  );

  app.put(
    '/api/v1/organizations/:organizationId/tags/:tagId',
    {
      schema: {
        operationId: 'updateTag',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'tagId'],
          properties: { organizationId: uuidSchema, tagId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'audience', 'archived'],
          properties: {
            label: { type: 'string', minLength: 1, maxLength: 80 },
            audience: tagAudience,
            archived: { type: 'boolean' },
          },
        },
        response: { 200: tagState, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        tagId: string;
      };
      return service.updateTag(
        credential(request),
        params.organizationId,
        params.tagId,
        selectedOrganization(request),
        request.body as {
          label: string;
          audience: 'staff' | 'admin';
          archived: boolean;
        },
      );
    },
  );

  app.put(
    '/api/v1/organizations/:organizationId/people/:personId/tags/:tagId',
    {
      schema: {
        operationId: 'tagOrganizationPerson',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId', 'tagId'],
          properties: {
            organizationId: uuidSchema,
            personId: uuidSchema,
            tagId: uuidSchema,
          },
        },
        response: { 200: personTagState, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
        tagId: string;
      };
      return service.setPersonTag(
        credential(request),
        params.organizationId,
        params.personId,
        params.tagId,
        selectedOrganization(request),
        true,
      );
    },
  );

  app.delete(
    '/api/v1/organizations/:organizationId/people/:personId/tags/:tagId',
    {
      schema: {
        operationId: 'untagOrganizationPerson',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId', 'tagId'],
          properties: {
            organizationId: uuidSchema,
            personId: uuidSchema,
            tagId: uuidSchema,
          },
        },
        response: { 200: personTagState, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
        tagId: string;
      };
      return service.setPersonTag(
        credential(request),
        params.organizationId,
        params.personId,
        params.tagId,
        selectedOrganization(request),
        false,
      );
    },
  );

  app.put(
    '/api/v1/organizations/:organizationId/people/:personId/favorite',
    {
      schema: {
        operationId: 'favoriteOrganizationPerson',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId'],
          properties: { organizationId: uuidSchema, personId: uuidSchema },
        },
        response: { 200: personFavoriteState, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.setPersonFavorite(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
        true,
      );
    },
  );

  app.delete(
    '/api/v1/organizations/:organizationId/people/:personId/favorite',
    {
      schema: {
        operationId: 'unfavoriteOrganizationPerson',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId'],
          properties: { organizationId: uuidSchema, personId: uuidSchema },
        },
        response: { 200: personFavoriteState, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.setPersonFavorite(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
        false,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/person-lists',
    {
      schema: {
        operationId: 'listPersonLists',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        response: { 200: itemsOf(personListEntry), ...readErrors },
      },
    },
    async (request) =>
      service.personLists(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
      ),
  );

  app.put(
    '/api/v1/organizations/:organizationId/person-lists/:listId',
    {
      schema: {
        operationId: 'savePersonList',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'listId'],
          properties: { organizationId: uuidSchema, listId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['name'],
          properties: { name: { type: 'string', minLength: 1, maxLength: 80 } },
        },
        response: { 200: personListState, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        listId: string;
      };
      assertIdempotencyKey(request, params.listId);
      return service.savePersonList(
        credential(request),
        params.organizationId,
        params.listId,
        selectedOrganization(request),
        request.body as { name: string },
      );
    },
  );

  app.delete(
    '/api/v1/organizations/:organizationId/person-lists/:listId',
    {
      schema: {
        operationId: 'archivePersonList',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'listId'],
          properties: { organizationId: uuidSchema, listId: uuidSchema },
        },
        response: { 200: archivedPersonList, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        listId: string;
      };
      return service.archivePersonList(
        credential(request),
        params.organizationId,
        params.listId,
        selectedOrganization(request),
      );
    },
  );

  app.put(
    '/api/v1/organizations/:organizationId/person-lists/:listId/members/:personId',
    {
      schema: {
        operationId: 'addPersonListMember',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'listId', 'personId'],
          properties: {
            organizationId: uuidSchema,
            listId: uuidSchema,
            personId: uuidSchema,
          },
        },
        response: { 200: personListMemberState, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        listId: string;
        personId: string;
      };
      return service.setPersonListMember(
        credential(request),
        params.organizationId,
        params.listId,
        params.personId,
        selectedOrganization(request),
        true,
      );
    },
  );

  app.delete(
    '/api/v1/organizations/:organizationId/person-lists/:listId/members/:personId',
    {
      schema: {
        operationId: 'removePersonListMember',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'listId', 'personId'],
          properties: {
            organizationId: uuidSchema,
            listId: uuidSchema,
            personId: uuidSchema,
          },
        },
        response: { 200: personListMemberState, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        listId: string;
        personId: string;
      };
      return service.setPersonListMember(
        credential(request),
        params.organizationId,
        params.listId,
        params.personId,
        selectedOrganization(request),
        false,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/people/:personId',
    {
      schema: {
        operationId: 'getOrganizationPerson',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId'],
          properties: { organizationId: uuidSchema, personId: uuidSchema },
        },
        response: { 200: organizationPersonRecord, ...readErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.person(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/people/:personId/notification-deliveries',
    {
      schema: {
        operationId: 'listOrganizationPersonNotificationDeliveries',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId'],
          properties: { organizationId: uuidSchema, personId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['emailStatus', 'items'],
            properties: {
              emailStatus: {
                type: 'string',
                enum: ['usable', 'none', 'blocked'],
              },
              items: {
                type: 'array',
                maxItems: 50,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'deliveryId',
                    'createdAt',
                    'title',
                    'messageClass',
                    'state',
                    'attempts',
                    'lastReason',
                  ],
                  properties: {
                    deliveryId: uuidSchema,
                    createdAt: { type: 'string', format: 'date-time' },
                    title: { type: ['string', 'null'] },
                    messageClass: { type: ['string', 'null'] },
                    state: { type: 'string' },
                    attempts: { type: 'integer', minimum: 0 },
                    lastReason: { type: ['string', 'null'] },
                  },
                },
              },
            },
          },
          ...readErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.personNotificationDeliveries(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/people/:personId/schedule',
    {
      schema: {
        operationId: 'getOrganizationPersonSchedule',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: personParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end'],
          properties: {
            start: { type: 'string', format: 'date-time' },
            end: { type: 'string', format: 'date-time' },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: { type: 'array', items: personScheduleEntry },
            },
          },
          ...readErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.personSchedule(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
        request.query as { start: string; end: string },
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/people/:personId/details',
    {
      schema: {
        operationId: 'getOrganizationPersonDetails',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: personParams,
        response: { 200: personDetails, ...readErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.personDetails(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
      );
    },
  );

  app.put(
    '/api/v1/organizations/:organizationId/role-assignments/:assignmentId/end',
    {
      schema: {
        operationId: 'setRoleAssignmentEnd',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'assignmentId'],
          properties: { organizationId: uuidSchema, assignmentId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['validTo'],
          properties: {
            validTo: { type: 'string', format: 'date-time', nullable: true },
          },
        },
        response: { 200: roleEnd, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        assignmentId: string;
      };
      return service.setRoleEnd(
        credential(request),
        params.organizationId,
        params.assignmentId,
        selectedOrganization(request),
        (request.body as { validTo: string | null }).validTo,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/people/:personId/offboarding',
    {
      schema: {
        operationId: 'offboardOrganizationPerson',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: personParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['reason'],
          properties: {
            reason: { type: 'string', minLength: 1, maxLength: 500 },
          },
        },
        response: { 200: offboarding, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.offboardPerson(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
        (request.body as { reason: string }).reason,
      );
    },
  );

  app.put(
    '/api/v1/organizations/:organizationId/people/:personId/qualifications/:qualificationId',
    {
      schema: {
        operationId: 'recordProfessionalQualification',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId', 'qualificationId'],
          properties: {
            organizationId: uuidSchema,
            personId: uuidSchema,
            qualificationId: uuidSchema,
          },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'title', 'issuer', 'validFrom', 'verified'],
          properties: {
            kind: { type: 'string', enum: [...qualificationKinds] },
            title: { type: 'string', minLength: 1, maxLength: 200 },
            issuer: { type: 'string', minLength: 1, maxLength: 200 },
            identifier: { type: 'string', maxLength: 120, nullable: true },
            validFrom: { type: 'string', format: 'date-time' },
            validTo: { type: 'string', format: 'date-time', nullable: true },
            verified: { type: 'boolean' },
          },
        },
        response: { 200: qualificationState, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
        qualificationId: string;
      };
      assertIdempotencyKey(request, params.qualificationId);
      return service.recordQualification(
        credential(request),
        params.organizationId,
        params.personId,
        params.qualificationId,
        selectedOrganization(request),
        request.body as {
          kind: string;
          title: string;
          issuer: string;
          identifier?: string | null;
          validFrom: string;
          validTo?: string | null;
          verified: boolean;
        },
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/qualifications/:qualificationId/decision',
    {
      schema: {
        operationId: 'decideProfessionalQualification',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'qualificationId'],
          properties: {
            organizationId: uuidSchema,
            qualificationId: uuidSchema,
          },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['decision'],
          properties: {
            decision: { type: 'string', enum: ['verify', 'revoke'] },
            reason: { type: 'string', maxLength: 500, nullable: true },
          },
        },
        response: { 200: qualificationState, ...writeErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        qualificationId: string;
      };
      return service.decideQualification(
        credential(request),
        params.organizationId,
        params.qualificationId,
        selectedOrganization(request),
        request.body as {
          decision: 'verify' | 'revoke';
          reason?: string | null;
        },
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/expiring-qualifications',
    {
      schema: {
        operationId: 'listExpiringQualifications',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            withinDays: { type: 'integer', minimum: 1, maximum: 365 },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: { type: 'array', items: expiringQualification },
            },
          },
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.expiringQualifications(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        (request.query as { withinDays?: number }).withinDays ?? 60,
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/person-matches',
    {
      schema: {
        operationId: 'findOrganizationPersonMatches',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['email'],
          properties: {
            email: { type: 'string', minLength: 3, maxLength: 320 },
          },
        },
        response: { 200: personMatches, ...readErrors },
      },
    },
    async (request) =>
      service.personMatches(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        (request.query as { email: string }).email,
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/role-assignments',
    {
      schema: {
        operationId: 'listRoleAssignments',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(roleReview), ...readErrors },
      },
    },
    async (request) =>
      service.listRoleAssignments(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/networks',
    {
      schema: {
        operationId: 'createNetwork',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'name'],
          properties: {
            id: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          201: networkRecord,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as { id: string; name: string };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createNetwork(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    '/api/v1/affiliations',
    {
      schema: {
        operationId: 'proposeAffiliation',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'id',
            'typeCode',
            'sourceOrganizationId',
            'targetKind',
            'targetId',
          ],
          properties: {
            id: uuidSchema,
            typeCode: {
              type: 'string',
              enum: ['member_of', 'affiliated_with'],
            },
            sourceOrganizationId: uuidSchema,
            targetKind: { type: 'string', enum: ['organization', 'network'] },
            targetId: uuidSchema,
          },
        },
        response: {
          201: affiliationRecord,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        typeCode: string;
        sourceOrganizationId: string;
        targetKind: string;
        targetId: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.proposeAffiliation(
            credential(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    '/api/v1/affiliations/:relationshipId/acceptance',
    {
      schema: {
        operationId: 'acceptAffiliation',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['relationshipId'],
          properties: { relationshipId: uuidSchema },
        },
        response: {
          200: affiliationAcceptance,
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as { relationshipId: string };
      return service.acceptAffiliation(
        credential(request),
        params.relationshipId,
      );
    },
  );

  app.post(
    '/api/v1/affiliations/:relationshipId/revocation',
    {
      schema: {
        operationId: 'revokeAffiliation',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['relationshipId'],
          properties: { relationshipId: uuidSchema },
        },
        response: {
          200: affiliationRevocation,
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as { relationshipId: string };
      return service.revokeAffiliation(
        credential(request),
        params.relationshipId,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/affiliations',
    {
      schema: {
        operationId: 'listAffiliations',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(affiliationRecord), ...readErrors },
      },
    },
    async (request) =>
      service.listAffiliations(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/tags',
    {
      schema: {
        operationId: 'createTag',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'label'],
          properties: {
            id: uuidSchema,
            label: { type: 'string', minLength: 1, maxLength: 80 },
          },
        },
        response: {
          201: tagRecord,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as { id: string; label: string };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.createTag(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/tag-assignments',
    {
      schema: {
        operationId: 'assignTag',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'tagId', 'kind', 'entityId'],
          properties: {
            id: uuidSchema,
            tagId: uuidSchema,
            kind: {
              type: 'string',
              enum: ['organization', 'operation', 'site', 'network'],
            },
            entityId: uuidSchema,
          },
        },
        response: {
          201: tagAssignment,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        id: string;
        tagId: string;
        kind: string;
        entityId: string;
      };
      assertIdempotencyKey(request, body.id);
      return reply
        .status(201)
        .send(
          await service.assignTag(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.delete(
    '/api/v1/organizations/:organizationId/tag-assignments/:entityTagId',
    {
      schema: {
        operationId: 'removeTagAssignment',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'entityTagId'],
          properties: { organizationId: uuidSchema, entityTagId: uuidSchema },
        },
        response: {
          200: removedTag,
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        entityTagId: string;
      };
      return service.removeTag(
        credential(request),
        params.organizationId,
        params.entityTagId,
        selectedOrganization(request),
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/record-choices',
    {
      schema: {
        operationId: 'listRecordChoices',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['kind'],
          properties: {
            kind: { type: 'string', enum: recordChoiceKinds },
            relatedId: uuidSchema,
            search: { type: 'string', maxLength: 200 },
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          200: collectionSchemaOf({
            type: 'object',
            additionalProperties: false,
            required: [
              'id',
              'label',
              'detail',
              'state',
              'relatedId',
              'reference',
              'occursAt',
            ],
            properties: {
              id: uuidSchema,
              label: { type: 'string' },
              detail: { type: ['string', 'null'] },
              state: { type: ['string', 'null'] },
              relatedId: { ...uuidSchema, type: ['string', 'null'] },
              reference: { type: ['string', 'null'] },
              occursAt: { type: ['string', 'null'], format: 'date-time' },
            },
          }),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.listRecordChoices(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as {
          kind: string;
          relatedId?: string;
          search?: string;
          limit?: number;
          cursor?: string;
        },
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/records',
    {
      schema: {
        operationId: 'listOrganizationRecords',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
            tagId: uuidSchema,
          },
        },
        response: {
          200: collectionSchemaOf(organizationRecord),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.listRecords(
        credential(request),
        organizationId(request),
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string; tagId?: string },
      ),
  );

  app.put(
    '/api/v1/me/channel-choices',
    {
      schema: {
        operationId: 'setChannelChoice',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'channel', 'purpose', 'state'],
          properties: {
            id: uuidSchema,
            channel: {
              type: 'string',
              enum: ['email', 'phone', 'mail', 'push'],
            },
            purpose: { type: 'string', minLength: 1, maxLength: 80 },
            state: { type: 'string', enum: ['opted_in', 'opted_out'] },
          },
        },
        response: {
          200: channelChoice,
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const body = request.body as {
        id: string;
        channel: string;
        purpose: string;
        state: string;
      };
      assertIdempotencyKey(request, body.id);
      return service.setChannelChoice(credential(request), body);
    },
  );

  app.get(
    '/api/v1/me/channel-choices',
    {
      schema: {
        operationId: 'listChannelChoices',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(channelChoice), ...readErrors },
      },
    },
    async (request) =>
      service.listChannelChoices(
        credential(request),
        request.query as { limit?: number; cursor?: string },
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/accounts/:personId',
    {
      schema: {
        operationId: 'getOrganizationAccount',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId'],
          properties: { organizationId: uuidSchema, personId: uuidSchema },
        },
        response: {
          200: accountRecord,
          ...readErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.account(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/accounts/:personId/disable',
    {
      schema: {
        operationId: 'disableOrganizationAccount',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId'],
          properties: { organizationId: uuidSchema, personId: uuidSchema },
        },
        response: {
          200: suspendedAccount,
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.suspendAccess(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/accounts/:personId/sign-out',
    {
      schema: {
        operationId: 'signOutOrganizationPerson',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId'],
          properties: { organizationId: uuidSchema, personId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['personId', 'organizationId', 'revokedCount'],
            properties: {
              personId: uuidSchema,
              organizationId: uuidSchema,
              revokedCount: { type: 'integer', minimum: 0 },
            },
          },
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.signOutPerson(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/security-events',
    {
      schema: {
        operationId: 'listOrganizationSecurityEvents',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(securityEventRecord),
          ...readErrors,
        },
      },
    },
    async (request) =>
      service.securityEvents(
        credential(request),
        (request.params as { organizationId: string }).organizationId,
        request.query as { limit?: number; cursor?: string },
        selectedOrganization(request),
      ),
  );

  app.get(
    '/api/v1/organizations/:organizationId/session-policy',
    {
      schema: {
        operationId: 'getOrganizationSessionPolicy',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        response: { 200: sessionPolicySchema, ...readErrors },
      },
    },
    async (request) =>
      service.sessionPolicy(
        credential(request),
        (request.params as { organizationId: string }).organizationId,
        selectedOrganization(request),
      ),
  );

  app.put(
    '/api/v1/organizations/:organizationId/session-policy',
    {
      schema: {
        operationId: 'setOrganizationSessionPolicy',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['idleTimeoutMinutes'],
          properties: {
            idleTimeoutMinutes: {
              type: ['integer', 'null'],
              minimum: 5,
              maximum: 1440,
            },
          },
        },
        response: { 200: sessionPolicySchema, ...writeErrors },
      },
    },
    async (request) =>
      service.setSessionPolicy(
        credential(request),
        (request.params as { organizationId: string }).organizationId,
        (request.body as { idleTimeoutMinutes: number | null })
          .idleTimeoutMinutes,
        selectedOrganization(request),
      ),
  );

  app.post(
    '/api/v1/organizations/:organizationId/accounts/:personId/enable',
    {
      schema: {
        operationId: 'enableOrganizationAccount',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'personId'],
          properties: { organizationId: uuidSchema, personId: uuidSchema },
        },
        response: {
          200: restoredAccount,
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        personId: string;
      };
      return service.restoreAccess(
        credential(request),
        params.organizationId,
        params.personId,
        selectedOrganization(request),
      );
    },
  );

  app.post(
    '/api/v1/account-administration/:personId/status',
    {
      schema: {
        operationId: 'setGlobalAccountStatus',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['personId'],
          properties: { personId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['status'],
          properties: {
            status: { type: 'string', enum: ['active', 'disabled'] },
          },
        },
        response: {
          200: accountRecord,
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as { personId: string };
      const body = request.body as { status: 'active' | 'disabled' };
      return service.setGlobalAccountStatus(
        credential(request),
        params.personId,
        body.status,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/guardian-authorities',
    {
      preValidation: (request, _reply, done) => {
        const body = request.body as { scope?: unknown } | undefined;
        assertGuardianAuthorityScope(body?.scope);
        done();
      },
      schema: {
        operationId: 'establishGuardianAuthority',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: organizationParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['authorityId', 'guardianId', 'dependentId', 'scope'],
          properties: {
            authorityId: uuidSchema,
            guardianId: uuidSchema,
            dependentId: uuidSchema,
            scope: guardianAuthorityScopeSchema,
          },
        },
        response: {
          201: guardianAuthority,
          ...writeErrors,
        },
      },
    },
    async (request, reply) => {
      const body = request.body as {
        authorityId: string;
        guardianId: string;
        dependentId: string;
        scope: Record<string, unknown>;
      };
      assertIdempotencyKey(request, body.authorityId);
      return reply
        .status(201)
        .send(
          await service.establishGuardian(
            credential(request),
            organizationId(request),
            selectedOrganization(request),
            body,
          ),
        );
    },
  );

  app.put(
    '/api/v1/organizations/:organizationId/operations/:operationId/profiles/:profileId',
    {
      schema: {
        operationId: 'upsertPersonOperationProfile',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'operationId', 'profileId'],
          properties: {
            organizationId: uuidSchema,
            operationId: uuidSchema,
            profileId: uuidSchema,
          },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['personId', 'displayName'],
          properties: {
            personId: uuidSchema,
            displayName: { type: 'string', minLength: 1, maxLength: 200 },
            birthDate: { type: 'string', format: 'date' },
            localIdentifier: { type: 'string', maxLength: 80 },
          },
        },
        response: {
          200: savedProfile,
          ...writeErrors,
        },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        operationId: string;
        profileId: string;
      };
      const body = request.body as {
        personId: string;
        displayName: string;
        birthDate?: string;
        localIdentifier?: string;
      };
      assertIdempotencyKey(request, params.profileId);
      return service.upsertProfile(
        credential(request),
        params.organizationId,
        params.operationId,
        params.profileId,
        selectedOrganization(request),
        body,
      );
    },
  );

  app.get(
    '/api/v1/organizations/:organizationId/operations/:operationId/profiles',
    {
      schema: {
        operationId: 'listPersonOperationProfiles',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'operationId'],
          properties: {
            organizationId: uuidSchema,
            operationId: uuidSchema,
          },
        },
        querystring: pageQuerySchema,
        response: { 200: collectionSchemaOf(listedProfile), ...readErrors },
      },
    },
    async (request) => {
      const params = request.params as {
        organizationId: string;
        operationId: string;
      };
      return service.listProfiles(
        credential(request),
        params.organizationId,
        params.operationId,
        selectedOrganization(request),
        request.query as { limit?: number; cursor?: string },
      );
    },
  );
}

/** Friendly organization and Site route identity (migration 0062). */
export function registerFriendlySiteIdentityRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createOrganizationService(database, undefined);
  const slug = {
    type: 'string',
    minLength: 1,
    maxLength: 80,
    pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
  } as const;
  const slugFields = { organizationSlug: slug, siteSlug: slug };
  const identityFields = {
    organizationId: uuidSchema,
    siteId: uuidSchema,
  };
  const identityRecord = recordSchemaOf({ ...identityFields, ...slugFields });

  app.post<{
    Params: { organizationId: string; siteId: string };
    Body: { organizationSlug: string; siteSlug: string };
  }>(
    '/api/v1/organizations/:organizationId/sites/:siteId/route-identity',
    {
      schema: {
        operationId: 'claimFriendlySiteIdentity',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf(identityFields),
        body: recordSchemaOf(slugFields),
        response: { 200: identityRecord, ...writeErrors },
      },
    },
    (request) =>
      service.claimFriendlySiteIdentity(
        credential(request),
        request.params.organizationId,
        request.params.siteId,
        request.body,
      ),
  );

  app.get<{
    Params: { organizationSlug: string; siteSlug: string };
  }>(
    '/api/v1/site-route-identities/:organizationSlug/:siteSlug',
    {
      schema: {
        operationId: 'resolveFriendlySiteIdentity',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: recordSchemaOf(slugFields),
        response: { 200: identityRecord, ...readErrors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.resolveFriendlySiteIdentity(
        credential(request),
        request.params.organizationSlug,
        request.params.siteSlug,
        readRequestSelection(request.headers),
      );
    },
  );
}

const eventPurposes = ['recruitment', 'community', 'organization'] as const;
const eventVisibilities = ['public', 'members', 'invited'] as const;
const instantSchema = { type: 'string', format: 'date-time' } as const;
const eventTitle = { type: 'string', minLength: 1, maxLength: 200 } as const;
const eventDescription = {
  type: 'string',
  maxLength: 4000,
  nullable: true,
} as const;
const expectedRevision = { type: 'integer', minimum: 1 } as const;
const organizationEventRecord = recordSchemaOf({
  id: uuidSchema,
  calendarEventId: uuidSchema,
  operationId: uuidSchema,
  organizationId: uuidSchema,
  calendarId: uuidSchema,
  purpose: { type: 'string', enum: [...eventPurposes] },
  visibility: { type: 'string', enum: [...eventVisibilities] },
  publicationState: { type: 'string', enum: ['draft', 'published'] },
  state: { type: 'string', enum: ['scheduled', 'cancelled', 'completed'] },
  title: text,
  description: nullableText,
  startsAt: instantSchema,
  endsAt: instantSchema,
  timezone: text,
  siteId: nullableUuid,
  spaceId: nullableUuid,
  organizerPersonId: nullableUuid,
  revision: { type: 'integer' },
  createdAt: instantSchema,
});
const eventParams = {
  type: 'object',
  additionalProperties: false,
  required: ['eventId'],
  properties: { eventId: uuidSchema },
} as const;
const eventReadErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;
const eventWriteErrors = {
  ...eventReadErrors,
  409: errorSchema,
  422: errorSchema,
} as const;
const seriesFrequency = {
  type: 'string',
  enum: ['daily', 'weekly', 'monthly'],
} as const;
const organizationEventSeriesCreated = recordSchemaOf({
  seriesId: uuidSchema,
  occurrences: {
    type: 'array',
    items: recordSchemaOf({
      sequence: { type: 'integer' },
      eventId: uuidSchema,
      startsAt: instantSchema,
      endsAt: instantSchema,
    }),
  },
});
const organizationEventSeriesRecord = recordSchemaOf({
  seriesId: uuidSchema,
  frequency: seriesFrequency,
  interval: { type: 'integer' },
  count: { type: 'integer' },
  sequence: { type: 'integer' },
  scheduledFollowing: { type: 'integer' },
});
const revisionCommand = {
  type: 'object',
  additionalProperties: false,
  required: ['expectedRevision'],
  properties: { expectedRevision },
} as const;

/** Organizer commands and reads for organization events in the selected workspace. */
export function registerOrganizationEventRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createOrganizationEventService(database);
  const credential = (request: FastifyRequest) =>
    bearerCredential(request.headers.authorization);
  const eventId = (request: FastifyRequest) =>
    (request.params as { eventId: string }).eventId;

  app.get(
    '/api/v1/organization-events',
    {
      schema: {
        operationId: 'listOrganizationEvents',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          required: ['operationId'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
          },
        },
        response: {
          200: collectionSchemaOf(organizationEventRecord),
          ...eventReadErrors,
        },
      },
    },
    async (request) =>
      service.list(
        credential(request),
        request.query as {
          operationId: string;
          limit?: number;
          cursor?: string;
        },
      ),
  );

  app.get(
    '/api/v1/organization-events/rooms',
    {
      schema: {
        operationId: 'listOrganizationEventRooms',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        description:
          "Active rooms at sites serving the operation for the whole interval, with availability. Excludes the given event's own reservation. Empty when the actor cannot plan events in the operation.",
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'startsAt', 'endsAt'],
          properties: {
            operationId: uuidSchema,
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
            eventId: uuidSchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: {
                type: 'array',
                maxItems: 200,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'spaceId',
                    'name',
                    'kind',
                    'capacity',
                    'siteId',
                    'siteName',
                    'available',
                  ],
                  properties: {
                    spaceId: uuidSchema,
                    name: { type: 'string' },
                    kind: { type: 'string' },
                    capacity: { type: ['integer', 'null'] },
                    siteId: uuidSchema,
                    siteName: { type: 'string' },
                    available: { type: 'boolean' },
                  },
                },
              },
            },
          },
          ...eventReadErrors,
        },
      },
    },
    async (request) =>
      service.rooms(
        credential(request),
        request.query as {
          operationId: string;
          startsAt: string;
          endsAt: string;
          eventId?: string;
        },
      ),
  );

  app.get(
    '/api/v1/organization-events/invitee-candidates',
    {
      schema: {
        operationId: 'searchOrganizationEventInvitees',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        description:
          'Active people taking part in the operation whose name matches the query. Empty when the actor cannot plan events in the operation.',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'query'],
          properties: {
            operationId: uuidSchema,
            query: { type: 'string', minLength: 2, maxLength: 100 },
            limit: { type: 'integer', minimum: 1, maximum: 25 },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: {
                type: 'array',
                maxItems: 25,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['personId', 'displayName'],
                  properties: {
                    personId: uuidSchema,
                    displayName: { type: 'string' },
                  },
                },
              },
            },
          },
          ...eventReadErrors,
        },
      },
    },
    async (request) =>
      service.inviteeCandidates(
        credential(request),
        request.query as { operationId: string; query: string; limit?: number },
      ),
  );

  app.get(
    '/api/v1/organization-events/:eventId',
    {
      schema: {
        operationId: 'getOrganizationEvent',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: eventParams,
        response: { 200: organizationEventRecord, ...eventReadErrors },
      },
    },
    async (request) => service.get(credential(request), eventId(request)),
  );

  app.put(
    '/api/v1/organization-events/:eventId',
    {
      schema: {
        operationId: 'createOrganizationEvent',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: eventParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'purpose',
            'visibility',
            'title',
            'startsAt',
            'endsAt',
            'timezone',
          ],
          properties: {
            operationId: uuidSchema,
            purpose: { type: 'string', enum: [...eventPurposes] },
            visibility: { type: 'string', enum: [...eventVisibilities] },
            title: eventTitle,
            description: eventDescription,
            startsAt: instantSchema,
            endsAt: instantSchema,
            timezone: { type: 'string', minLength: 1, maxLength: 100 },
            siteId: nullableUuid,
            spaceId: nullableUuid,
            meetingHostId: {
              ...nullableUuid,
              description:
                'Who hosts the online meeting: an active person taking part in the operation. The organizer creating the event when absent.',
            },
          },
        },
        response: { 200: organizationEventRecord, ...eventWriteErrors },
      },
    },
    async (request) => {
      assertIdempotencyKey(request, eventId(request));
      return service.create(
        credential(request),
        eventId(request),
        request.body as OrganizationEventCommand,
      );
    },
  );

  app.put(
    '/api/v1/organization-event-series/:seriesId',
    {
      schema: {
        operationId: 'createOrganizationEventSeries',
        tags: ['Organization'],
        summary:
          'Create a repeating organization event; each occurrence is its own event',
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['seriesId'],
          properties: { seriesId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'purpose',
            'visibility',
            'title',
            'startsAt',
            'endsAt',
            'timezone',
            'frequency',
            'interval',
            'count',
          ],
          properties: {
            operationId: uuidSchema,
            purpose: { type: 'string', enum: [...eventPurposes] },
            visibility: { type: 'string', enum: [...eventVisibilities] },
            title: eventTitle,
            description: eventDescription,
            startsAt: instantSchema,
            endsAt: instantSchema,
            timezone: { type: 'string', minLength: 1, maxLength: 100 },
            siteId: nullableUuid,
            spaceId: nullableUuid,
            meetingHostId: {
              ...nullableUuid,
              description:
                'Who hosts the online meeting: an active person taking part in the operation. The organizer creating the event when absent.',
            },
            frequency: seriesFrequency,
            interval: { type: 'integer', minimum: 1, maximum: 12 },
            count: { type: 'integer', minimum: 2, maximum: 52 },
          },
        },
        response: {
          200: organizationEventSeriesCreated,
          ...eventWriteErrors,
        },
      },
    },
    async (request) => {
      const seriesId = (request.params as { seriesId: string }).seriesId;
      assertIdempotencyKey(request, seriesId);
      return service.createSeries(
        credential(request),
        seriesId,
        request.body as OrganizationEventCommand & {
          frequency: 'daily' | 'weekly' | 'monthly';
          interval: number;
          count: number;
        },
      );
    },
  );

  app.get(
    '/api/v1/organization-events/:eventId/series',
    {
      schema: {
        operationId: 'getOrganizationEventSeries',
        tags: ['Organization'],
        summary: 'The repeating series an organization event belongs to',
        security: [{ bearerAuth: [] }],
        params: eventParams,
        response: { 200: organizationEventSeriesRecord, ...eventReadErrors },
      },
    },
    async (request) => service.series(credential(request), eventId(request)),
  );

  app.post(
    '/api/v1/organization-events/:eventId/series-cancellation',
    {
      schema: {
        operationId: 'cancelOrganizationEventSeriesFrom',
        tags: ['Organization'],
        summary: 'Cancel this event and every later one in its series',
        security: [{ bearerAuth: [] }],
        params: eventParams,
        response: {
          200: recordSchemaOf({ cancelled: { type: 'integer' } }),
          ...eventWriteErrors,
        },
      },
    },
    async (request) =>
      service.cancelSeriesFrom(credential(request), eventId(request)),
  );

  app.post(
    '/api/v1/organization-events/:eventId/series-change',
    {
      schema: {
        operationId: 'changeOrganizationEventSeriesFrom',
        tags: ['Organization'],
        summary:
          'Change the title, description, time and length of this event and every later one in its series',
        security: [{ bearerAuth: [] }],
        params: eventParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'startsAt', 'endsAt'],
          properties: {
            title: eventTitle,
            description: eventDescription,
            startsAt: instantSchema,
            endsAt: instantSchema,
          },
        },
        response: {
          200: recordSchemaOf({ changed: { type: 'integer' } }),
          ...eventWriteErrors,
        },
      },
    },
    async (request) =>
      service.changeSeriesFrom(
        credential(request),
        eventId(request),
        request.body as {
          title: string;
          description?: string | null;
          startsAt: string;
          endsAt: string;
        },
      ),
  );

  app.post(
    '/api/v1/organization-events/:eventId/revision',
    {
      schema: {
        operationId: 'reviseOrganizationEvent',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: eventParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedRevision', 'title', 'visibility'],
          properties: {
            expectedRevision,
            title: eventTitle,
            description: eventDescription,
            visibility: { type: 'string', enum: [...eventVisibilities] },
          },
        },
        response: { 200: organizationEventRecord, ...eventWriteErrors },
      },
    },
    async (request) =>
      service.revise(
        credential(request),
        eventId(request),
        request.body as OrganizationEventRevision,
      ),
  );

  app.post(
    '/api/v1/organization-events/:eventId/reschedule',
    {
      schema: {
        operationId: 'rescheduleOrganizationEvent',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: eventParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'expectedStart',
            'expectedEnd',
            'startsAt',
            'endsAt',
            'spaceId',
          ],
          properties: {
            expectedStart: instantSchema,
            expectedEnd: instantSchema,
            startsAt: instantSchema,
            endsAt: instantSchema,
            spaceId: nullableUuid,
          },
        },
        response: { 200: organizationEventRecord, ...eventWriteErrors },
      },
    },
    async (request) =>
      service.reschedule(
        credential(request),
        eventId(request),
        request.body as OrganizationEventReschedule,
      ),
  );

  app.post(
    '/api/v1/organization-events/:eventId/publication',
    {
      schema: {
        operationId: 'publishOrganizationEvent',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: eventParams,
        body: revisionCommand,
        response: { 200: organizationEventRecord, ...eventWriteErrors },
      },
    },
    async (request) =>
      service.transition(
        credential(request),
        eventId(request),
        'publish',
        request.body as { expectedRevision: number },
      ),
  );

  app.post(
    '/api/v1/organization-events/:eventId/cancellation',
    {
      schema: {
        operationId: 'cancelOrganizationEvent',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        params: eventParams,
        body: revisionCommand,
        response: { 200: organizationEventRecord, ...eventWriteErrors },
      },
    },
    async (request) =>
      service.transition(
        credential(request),
        eventId(request),
        'cancel',
        request.body as { expectedRevision: number },
      ),
  );

  const inviteeList = {
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        maxItems: 2000,
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'participantId',
            'personId',
            'displayName',
            'responseState',
            'respondedAt',
          ],
          properties: {
            participantId: uuidSchema,
            personId: uuidSchema,
            displayName: { type: 'string' },
            responseState: {
              type: ['string', 'null'],
              enum: ['invited', 'accepted', 'declined', 'tentative', null],
            },
            respondedAt: { type: ['string', 'null'], format: 'date-time' },
          },
        },
      },
    },
  } as const;
  const inviteeParams = {
    type: 'object',
    additionalProperties: false,
    required: ['eventId', 'personId'],
    properties: { eventId: uuidSchema, personId: uuidSchema },
  } as const;
  const inviteeTarget = (request: { params: unknown }) =>
    request.params as { eventId: string; personId: string };

  app.get(
    '/api/v1/organization-events/:eventId/invitees',
    {
      schema: {
        operationId: 'listOrganizationEventInvitees',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        description:
          'People invited to the event, with their answers. Organizers only.',
        params: eventParams,
        response: { 200: inviteeList, ...eventReadErrors },
      },
    },
    async (request) => service.invitees(credential(request), eventId(request)),
  );

  const meetingHostSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['personId', 'displayName', 'assigned'],
    properties: {
      personId: uuidSchema,
      displayName: { type: 'string' },
      assigned: {
        type: 'boolean',
        description:
          'False when the organizer who created the event hosts by default.',
      },
    },
  };

  app.get(
    '/api/v1/organization-events/:eventId/meeting-host',
    {
      schema: {
        operationId: 'getOrganizationEventMeetingHost',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        description:
          "Who hosts the event's online meeting: they run it like an organizer and are who a host-only recording records. Organizers only.",
        params: eventParams,
        response: { 200: meetingHostSchema, ...eventReadErrors },
      },
    },
    async (request) =>
      service.meetingHost(credential(request), eventId(request)),
  );

  app.put(
    '/api/v1/organization-events/:eventId/meeting-host',
    {
      schema: {
        operationId: 'setOrganizationEventMeetingHost',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        description:
          "Assigns the event's meeting host: an active person taking part in the operation, or the organizer who created the event. Repeating it changes nothing.",
        params: eventParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['personId'],
          properties: { personId: uuidSchema },
        },
        response: { 200: meetingHostSchema, ...eventWriteErrors },
      },
    },
    async (request) =>
      service.setMeetingHost(
        credential(request),
        eventId(request),
        (request.body as { personId: string }).personId,
      ),
  );

  app.put(
    '/api/v1/organization-events/:eventId/invitees/:personId',
    {
      schema: {
        operationId: 'inviteOrganizationEventPerson',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        description:
          'Invites a person who takes part in the operation. Repeating the invitation changes nothing. A published event notifies the invitee.',
        params: inviteeParams,
        response: { 200: inviteeList, ...eventWriteErrors },
      },
    },
    async (request) => {
      const target = inviteeTarget(request);
      return service.changeInvitee(
        credential(request),
        target.eventId,
        target.personId,
        'invite',
      );
    },
  );

  const registrationSchema = recordSchemaOf({
    eventId: uuidSchema,
    state: { type: 'string', enum: ['none', 'registered', 'cancelled'] },
    registeredAt: { type: ['string', 'null'], format: 'date-time' },
    canRegister: { type: 'boolean' },
  });

  app.get(
    '/api/v1/organization-events/:eventId/registration',
    {
      schema: {
        operationId: 'getMyOrganizationEventRegistration',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        description:
          'Whether the signed-in person is registered for this published event.',
        params: eventParams,
        response: { 200: registrationSchema, ...eventReadErrors },
      },
    },
    async (request) =>
      service.registration(credential(request), eventId(request)),
  );

  app.post(
    '/api/v1/organization-events/:eventId/registration',
    {
      schema: {
        operationId: 'registerOrganizationEvent',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        description:
          'Registers the signed-in person for a published public or members event. Repeating the registration returns the current registration. Invited events use invitations.',
        params: eventParams,
        response: { 200: registrationSchema, ...eventWriteErrors },
      },
    },
    async (request) =>
      service.changeRegistration(
        credential(request),
        eventId(request),
        'register',
      ),
  );

  app.delete(
    '/api/v1/organization-events/:eventId/registration',
    {
      schema: {
        operationId: 'cancelOrganizationEventRegistration',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        description:
          'Cancels the signed-in person’s registration. Cancelling when not registered changes nothing.',
        params: eventParams,
        response: { 200: registrationSchema, ...eventWriteErrors },
      },
    },
    async (request) =>
      service.changeRegistration(
        credential(request),
        eventId(request),
        'cancel',
      ),
  );

  app.get(
    '/api/v1/organization-events/:eventId/registrations',
    {
      schema: {
        operationId: 'listOrganizationEventRegistrations',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        description: 'People registered for the event. Organizers only.',
        params: eventParams,
        response: { 200: inviteeList, ...eventReadErrors },
      },
    },
    async (request) =>
      service.registrations(credential(request), eventId(request)),
  );

  app.delete(
    '/api/v1/organization-events/:eventId/invitees/:personId',
    {
      schema: {
        operationId: 'removeOrganizationEventInvitee',
        tags: ['Organization'],
        security: [{ bearerAuth: [] }],
        description:
          'Removes an invitee and withdraws their open notices about the event. Removing someone not invited changes nothing.',
        params: inviteeParams,
        response: { 200: inviteeList, ...eventWriteErrors },
      },
    },
    async (request) => {
      const target = inviteeTarget(request);
      return service.changeInvitee(
        credential(request),
        target.eventId,
        target.personId,
        'remove',
      );
    },
  );
}
