import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { readRequestSelection } from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  createProgramConfigurationService,
  type ProgramAdmissionInput,
  type ProgramAudienceInput,
  type ProgramCalendarInput,
  type ProgramCredentialInput,
  type ProgramPageInput,
  type ProgramPricingInput,
  type ProgramRulesInput,
} from './program-configuration-service.js';

const text = { type: 'string' } as const;
const shortText = { type: 'string', maxLength: 200, nullable: true } as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const decimalText = {
  type: 'string',
  pattern: '^[0-9]{1,6}(\\.[0-9]{1,2})?$',
  nullable: true,
} as const;
const age = { type: 'integer', minimum: 0, maximum: 120 } as const;
const nullableAge = { ...age, nullable: true } as const;
const date = { type: 'string', format: 'date', nullable: true } as const;
const instantSchema = { type: 'string', format: 'date-time' } as const;
const bandKey = { type: 'string', pattern: '^[a-z0-9_]{1,40}$' } as const;
const bandList = { type: 'array', maxItems: 14, items: bandKey } as const;
const audienceEnum = {
  type: 'string',
  enum: ['minors', 'adults', 'both'],
} as const;
const basisEnum = { type: 'string', enum: ['grade', 'age'] } as const;
const measuredEnum = {
  type: 'string',
  enum: ['program_start', 'cutoff_date', 'enrollment_date'],
} as const;
const familyEnum = {
  type: 'string',
  enum: ['none', 'guardian_may_attend', 'guardian_must_attend'],
} as const;
const credentialTypeEnum = {
  type: 'string',
  enum: [
    'high_school',
    'college',
    'dual_credit',
    'ceu',
    'completion_certificate',
    'participation_certificate',
    'industry_certification_prep',
    'badge',
    'diploma',
    'equivalency_exam_prep',
  ],
} as const;
const unitTypeEnum = {
  type: 'string',
  enum: ['carnegie_unit', 'semester_hour', 'quarter_hour', 'ceu', null],
  nullable: true,
} as const;
const versionState = {
  type: 'string',
  enum: ['draft', 'published', 'retired'],
} as const;

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;
const commandErrors = {
  ...errors,
  409: errorSchema,
  422: errorSchema,
} as const;

const audienceFields = {
  audience: audienceEnum,
  minorBasis: {
    type: 'string',
    enum: ['grade', 'age', null],
    nullable: true,
  },
  minorBands: bandList,
  adultBands: bandList,
  customMinAge: nullableAge,
  customMaxAge: nullableAge,
  ageMeasuredOn: measuredEnum,
  ageCutoffDate: date,
  familyParticipation: familyEnum,
  ageExceptionsAllowed: { type: 'boolean' },
} as const;
const audienceInput = recordSchemaOf(audienceFields);
const audienceOutput = recordSchemaOf({
  ...audienceFields,
  minAge: age,
  maxAge: nullableAge,
});

const credentialFields = {
  type: credentialTypeEnum,
  issuerOrganizationId: nullableUuid,
  issuerName: shortText,
  unitType: unitTypeEnum,
  unitAmount: decimalText,
  contactHours: decimalText,
  certifyingBody: shortText,
  examName: shortText,
  completionRule: { type: 'string', maxLength: 500, nullable: true },
} as const;
const credentialInput = recordSchemaOf(credentialFields);
const credentialOutput = recordSchemaOf({
  ...credentialFields,
  outcome: { type: 'string', enum: ['credit', 'certificate'] },
});

const attendanceStyleEnum = {
  type: 'string',
  enum: ['per_session', 'daily_sign_in_out'],
} as const;
const eligibilityKindEnum = {
  type: 'string',
  enum: [
    'residency',
    'membership',
    'prerequisite',
    'placement',
    'school_status',
    'income',
  ],
} as const;
const verificationEnum = {
  type: 'string',
  enum: ['self_attested', 'document', 'staff_review'],
} as const;
const eligibilityRule = recordSchemaOf({
  kind: eligibilityKindEnum,
  description: { type: 'string', minLength: 1, maxLength: 500 },
  verification: verificationEnum,
});
const rulesFields = {
  minimumAttendancePercent: {
    type: 'integer',
    minimum: 1,
    maximum: 100,
    nullable: true,
  },
  minimumSeatHours: decimalText,
  assessmentRequired: { type: 'boolean' },
  learnersPerAdult: {
    type: 'integer',
    minimum: 1,
    maximum: 100,
    nullable: true,
  },
  curriculumApprovalRequired: { type: 'boolean' },
  eligibility: { type: 'array', maxItems: 10, items: eligibilityRule },
} as const;
const rulesOutput = recordSchemaOf({
  ...rulesFields,
  attendanceStyle: {
    type: 'string',
    enum: ['per_session', 'daily_sign_in_out', null],
    nullable: true,
  },
});

const calendarDateKindEnum = {
  type: 'string',
  enum: [
    'term',
    'holiday',
    'closure',
    'special',
    'makeup',
    'orientation',
    'drop_deadline',
    'completion',
  ],
} as const;
const patternEnum = {
  type: 'string',
  enum: ['weekly', 'daily', 'intensive', 'one_time', 'self_paced'],
} as const;
const weekdayEnum = {
  type: 'string',
  enum: [
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
    'sunday',
  ],
} as const;
const deliveryEnum = {
  type: 'string',
  enum: ['onsite', 'online_live', 'self_paced', 'blended', 'facilitated'],
} as const;
const requiredDate = { type: 'string', format: 'date' } as const;
const clockTime = {
  type: 'string',
  pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$',
  nullable: true,
} as const;
const calendarDate = recordSchemaOf({
  kind: calendarDateKindEnum,
  name: { type: 'string', minLength: 1, maxLength: 120 },
  startsOn: requiredDate,
  endsOn: date,
});
const calendarFields = {
  startsOn: requiredDate,
  endsOn: date,
  ongoing: { type: 'boolean' },
  reviewOn: date,
  calendarSource: { type: 'string', enum: ['own', 'academic_year'] },
  academicYearId: nullableUuid,
  dates: { type: 'array', maxItems: 60, items: calendarDate },
  pattern: patternEnum,
  daysOfWeek: {
    type: 'array',
    maxItems: 7,
    uniqueItems: true,
    items: weekdayEnum,
  },
  startTime: clockTime,
  endTime: clockTime,
  timezone: { type: 'string', minLength: 1, maxLength: 64 },
  deliveryMode: deliveryEnum,
  onsiteDaysPerWeek: {
    type: 'integer',
    minimum: 1,
    maximum: 7,
    nullable: true,
  },
  onsiteSupervised: { type: 'boolean' },
  siteId: uuidSchema,
} as const;
const nullableOf = <T extends { type: string; enum?: readonly unknown[] }>(
  schema: T,
) => ({
  ...schema,
  ...(schema.enum ? { enum: [...schema.enum, null] } : {}),
  nullable: true,
});
const calendarOutput = recordSchemaOf({
  ...calendarFields,
  startsOn: date,
  calendarSource: nullableOf(calendarFields.calendarSource),
  pattern: nullableOf(patternEnum),
  timezone: { type: 'string', nullable: true },
  deliveryMode: nullableOf(deliveryEnum),
  siteId: nullableUuid,
  adoptedDates: {
    type: 'array',
    items: recordSchemaOf({
      kind: calendarDateKindEnum,
      name: text,
      startsOn: requiredDate,
      endsOn: date,
    }),
  },
});

const admissionEnum = {
  type: 'string',
  enum: ['direct', 'application', 'invitation', 'sponsored_cohort'],
} as const;
const commitmentEnum = {
  type: 'string',
  enum: ['full_program', 'drop_in'],
} as const;
const registrationWindow = recordSchemaOf({
  label: { type: 'string', minLength: 1, maxLength: 120 },
  opensOn: requiredDate,
  closesOn: requiredDate,
  lateUntil: date,
});
const admissionFields = {
  admission: admissionEnum,
  commitment: commitmentEnum,
  capacity: { type: 'integer', minimum: 1, maximum: 10000, nullable: true },
  waitlist: { type: 'boolean' },
  familyEnrollment: { type: 'boolean' },
  registrationWindows: {
    type: 'array',
    maxItems: 10,
    items: registrationWindow,
  },
} as const;
const admissionOutput = recordSchemaOf({
  ...admissionFields,
  admission: nullableOf(admissionEnum),
  commitment: nullableOf(commitmentEnum),
});

const priceModelEnum = {
  type: 'string',
  enum: ['free', 'tuition', 'per_session', 'subscription', 'sponsored'],
} as const;
const billingEnum = { type: 'string', enum: ['month', 'year'] } as const;
const refundEnum = {
  type: 'string',
  enum: ['none', 'full_before_start', 'prorated', 'custom'],
} as const;
const fundingEnum = {
  type: 'string',
  enum: [
    'esa',
    'cclc_21st',
    'workforce',
    'childcare_subsidy',
    'scholarship',
    'employer',
  ],
} as const;
const pricingFields = {
  priceModel: priceModelEnum,
  amount: {
    type: 'string',
    pattern: '^[0-9]{1,7}(\\.[0-9]{1,2})?$',
    nullable: true,
  },
  currency: { type: 'string', pattern: '^[A-Z]{3}$', nullable: true },
  billingInterval: nullableOf(billingEnum),
  refundPolicy: nullableOf(refundEnum),
  refundTerms: { type: 'string', maxLength: 1000, nullable: true },
  fundingSources: {
    type: 'array',
    maxItems: 6,
    uniqueItems: true,
    items: fundingEnum,
  },
} as const;
const pricingOutput = recordSchemaOf({
  ...pricingFields,
  priceModel: nullableOf(priceModelEnum),
});

const pageFields = {
  headline: { type: 'string', minLength: 1, maxLength: 120 },
  summary: { type: 'string', minLength: 1, maxLength: 400 },
  highlights: {
    type: 'array',
    maxItems: 6,
    items: { type: 'string', minLength: 1, maxLength: 120 },
  },
  sections: {
    type: 'array',
    maxItems: 8,
    items: recordSchemaOf({
      heading: { type: 'string', minLength: 1, maxLength: 120 },
      body: { type: 'string', minLength: 1, maxLength: 4000 },
    }),
  },
  questions: {
    type: 'array',
    maxItems: 12,
    items: recordSchemaOf({
      question: { type: 'string', minLength: 1, maxLength: 200 },
      answer: { type: 'string', minLength: 1, maxLength: 2000 },
    }),
  },
} as const;
const pageOutput = recordSchemaOf({
  ...pageFields,
  headline: { type: 'string', nullable: true },
  summary: { type: 'string', nullable: true },
});
const reviewOutput = recordSchemaOf({
  jurisdictionId: nullableUuid,
  reviewedRevision: { type: 'integer', nullable: true },
  reviewedAt: { ...instantSchema, nullable: true },
  current: { type: 'boolean' },
});

const settingsSchema = recordSchemaOf({
  programVersionId: uuidSchema,
  revision: { type: 'integer' },
  blueprintVersionId: nullableUuid,
  audience: audienceOutput,
  outcomes: recordSchemaOf({
    isCredit: { type: 'boolean', nullable: true },
    isCertificate: { type: 'boolean', nullable: true },
    credentials: { type: 'array', maxItems: 20, items: credentialOutput },
  }),
  rules: rulesOutput,
  calendar: calendarOutput,
  admission: admissionOutput,
  pricing: pricingOutput,
  page: pageOutput,
  review: reviewOutput,
  updatedAt: instantSchema,
});

const releaseSchema = recordSchemaOf({
  programVersionId: uuidSchema,
  revision: { type: 'integer', minimum: 1 },
  offeringId: uuidSchema,
  offeringVersionId: uuidSchema,
  publishedAt: instantSchema,
  registrationOpen: { type: 'boolean' },
  registrationChangedAt: { ...instantSchema, nullable: true },
  pageLive: { type: 'boolean' },
  pageChangedAt: { ...instantSchema, nullable: true },
});

const obligationSchema = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'label', 'reason', 'state'],
    properties: {
      id: text,
      label: text,
      reason: text,
      source: text,
      state: { type: 'string', enum: ['ready', 'pending', 'blocked'] },
    },
  },
} as const;

const programReviewSchema = recordSchemaOf({
  jurisdictionId: nullableUuid,
  reviewedRevision: { type: 'integer', nullable: true },
  reviewedAt: { ...instantSchema, nullable: true },
  current: { type: 'boolean', nullable: true },
  organization: obligationSchema,
  families: obligationSchema,
  acknowledgements: obligationSchema,
  claims: {
    type: 'array',
    items: recordSchemaOf({
      id: text,
      label: text,
      reason: text,
      state: { type: 'string', enum: ['verified', 'needs_evidence'] },
    }),
  },
  jurisdictions: {
    type: 'array',
    items: recordSchemaOf({
      jurisdictionId: uuidSchema,
      name: text,
      code: text,
    }),
  },
});

function field<T extends object>(value: T) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['kind'],
    properties: {
      kind: { type: 'string', enum: ['defaulted', 'locked', 'open'] },
      value,
    },
  } as const;
}
const stringList = { type: 'array', items: text } as const;
const blueprintFields = {
  type: 'object',
  additionalProperties: false,
  properties: {
    audience: field(audienceEnum),
    minorBasis: field(basisEnum),
    minorBands: field(stringList),
    adultBands: field(stringList),
    customMinAge: field(age),
    customMaxAge: field(age),
    ageMeasuredOn: field(measuredEnum),
    familyParticipation: field(familyEnum),
    ageExceptionsAllowed: field({ type: 'boolean' }),
    isCredit: field({ type: 'boolean' }),
    isCertificate: field({ type: 'boolean' }),
    credentialTypes: field(stringList),
    attendanceStyle: field(attendanceStyleEnum),
    minimumAttendancePercent: field({ type: 'integer' }),
    minimumSeatHours: field(text),
    assessmentRequired: field({ type: 'boolean' }),
    learnersPerAdult: field({ type: 'integer' }),
    curriculumApprovalRequired: field({ type: 'boolean' }),
    eligibility: field({ type: 'array', items: eligibilityRule }),
    end: field(text),
    admission: field(text),
    calendarSource: field(text),
    delivery: field(text),
    pattern: field(patternEnum),
    onsiteSupervised: field({ type: 'boolean' }),
    commitment: field(commitmentEnum),
    waitlist: field({ type: 'boolean' }),
    familyEnrollment: field({ type: 'boolean' }),
    priceModel: field(priceModelEnum),
    refundPolicy: field(refundEnum),
    fundingSources: field({ type: 'array', items: fundingEnum }),
  },
} as const;

const blueprintSchema = recordSchemaOf({
  blueprintId: uuidSchema,
  blueprintVersionId: uuidSchema,
  code: text,
  title: text,
  summary: text,
  revision: { type: 'integer' },
  owner: { type: 'string', enum: ['platform', 'organization'] },
  fields: blueprintFields,
});

const configurationSchema = recordSchemaOf({
  programId: uuidSchema,
  organizationId: uuidSchema,
  title: text,
  status: { type: 'string', enum: ['draft', 'active', 'retired'] },
  programVersionId: uuidSchema,
  versionRevision: { type: 'integer' },
  versionState,
  description: text,
  configured: { type: 'boolean' },
  blueprint: {
    ...recordSchemaOf({
      blueprintId: uuidSchema,
      blueprintVersionId: uuidSchema,
      code: text,
      title: text,
      revision: { type: 'integer' },
      fields: blueprintFields,
    }),
    nullable: true,
  },
  settings: { ...settingsSchema, nullable: true },
  steps: {
    type: 'array',
    items: recordSchemaOf({
      id: {
        type: 'string',
        enum: [
          'start',
          'audience',
          'outcomes',
          'rules',
          'calendar',
          'admission',
          'pricing',
          'website',
          'review',
          'publish',
        ],
      },
      complete: { type: 'boolean' },
    }),
  },
  release: { ...releaseSchema, nullable: true },
  editable: { type: 'boolean' },
});

const optionsSchema = recordSchemaOf({
  bands: {
    type: 'array',
    items: recordSchemaOf({
      key: text,
      audience: { type: 'string', enum: ['minors', 'adults'] },
      basis: { type: 'string', enum: ['grade', 'age', null], nullable: true },
      label: text,
      minAge: age,
      maxAge: nullableAge,
    }),
  },
  credentialTypes: {
    type: 'array',
    items: recordSchemaOf({
      key: credentialTypeEnum,
      outcome: { type: 'string', enum: ['credit', 'certificate'] },
      label: text,
      requiresIssuer: { type: 'boolean' },
      requiresUnits: { type: 'boolean' },
      requiresContactHours: { type: 'boolean' },
      requiresCertifyingBody: { type: 'boolean' },
      requiresExamName: { type: 'boolean' },
      requiresCompletionRule: { type: 'boolean' },
      requiresCredit: { type: 'boolean' },
    }),
  },
  unitTypes: stringList,
  ageMeasuredOn: { type: 'array', items: measuredEnum },
  familyParticipation: { type: 'array', items: familyEnum },
  attendanceStyles: { type: 'array', items: attendanceStyleEnum },
  eligibilityKinds: {
    type: 'array',
    items: recordSchemaOf({ key: eligibilityKindEnum, label: text }),
  },
  eligibilityVerifications: {
    type: 'array',
    items: recordSchemaOf({ key: verificationEnum, label: text }),
  },
  calendarDateKinds: {
    type: 'array',
    items: recordSchemaOf({ key: calendarDateKindEnum, label: text }),
  },
  meetingPatterns: {
    type: 'array',
    items: recordSchemaOf({ key: patternEnum, label: text }),
  },
  weekdays: { type: 'array', items: weekdayEnum },
  deliveryModes: {
    type: 'array',
    items: recordSchemaOf({ key: deliveryEnum, label: text }),
  },
  admissions: {
    type: 'array',
    items: recordSchemaOf({
      key: admissionEnum,
      label: text,
      description: text,
    }),
  },
  commitments: {
    type: 'array',
    items: recordSchemaOf({ key: commitmentEnum, label: text }),
  },
  priceModels: {
    type: 'array',
    items: recordSchemaOf({
      key: priceModelEnum,
      label: text,
      description: text,
    }),
  },
  currencies: stringList,
  billingIntervals: {
    type: 'array',
    items: recordSchemaOf({ key: billingEnum, label: text }),
  },
  refundPolicies: {
    type: 'array',
    items: recordSchemaOf({ key: refundEnum, label: text }),
  },
  fundingSources: {
    type: 'array',
    items: recordSchemaOf({
      key: fundingEnum,
      label: text,
      description: text,
    }),
  },
});

const calendarChoicesSchema = recordSchemaOf({
  sites: {
    type: 'array',
    items: recordSchemaOf({
      siteId: uuidSchema,
      name: text,
      kind: { type: 'string', enum: ['physical', 'virtual'] },
      timezone: text,
    }),
  },
  academicYears: {
    type: 'array',
    items: recordSchemaOf({
      academicYearId: uuidSchema,
      name: text,
      operationName: text,
      startsOn: requiredDate,
      endsOn: requiredDate,
    }),
  },
  timezones: { type: 'array', items: text },
});

const organizationParams = recordSchemaOf({ organizationId: uuidSchema });

const issuerSchema = recordSchemaOf({
  organizationId: uuidSchema,
  name: text,
  relationship: { type: 'string', enum: ['self', 'related'] },
});

const exceptionState = {
  type: 'string',
  enum: ['requested', 'approved', 'declined', 'revoked'],
} as const;
const exceptionSchema = recordSchemaOf({
  id: uuidSchema,
  classId: uuidSchema,
  classTitle: text,
  programId: uuidSchema,
  programTitle: text,
  personId: uuidSchema,
  personName: text,
  state: exceptionState,
  reason: text,
  requestedAt: instantSchema,
  decidedAt: { ...instantSchema, nullable: true },
  decisionNote: { type: 'string', nullable: true },
  revision: { type: 'integer' },
  mayDecide: { type: 'boolean' },
});

/** The organization named in the path; the database owns the authority. */
function pathOrganizationCredential(
  request: FastifyRequest,
  organizationId: string,
) {
  const selection = readRequestSelection(request.headers);
  if (
    selection.organizationId &&
    selection.organizationId !== organizationId.toLowerCase()
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  return bearerCredential(request.headers.authorization);
}

/** The selected organization must be the named one, organization-wide. */
function organizationCredential(
  request: FastifyRequest,
  organizationId: string,
) {
  const selection = readRequestSelection(request.headers);
  if (
    selection.organizationId &&
    selection.organizationId !== organizationId.toLowerCase()
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  if (selection.operationId || selection.siteId) {
    throw new ApiError(
      403,
      'context_required',
      'Choose an organization-wide workspace for this action.',
    );
  }
  return bearerCredential(request.headers.authorization);
}

/**
 * Program configuration (migrations 0160 and 0162): what Program Studio
 * offers and saves, credential issuers and age exceptions. Program authoring needs manage_organization or write_catalog in
 * the organization, organization-wide. Settings change only while the
 * program version is a draft; locked blueprint fields refuse other values.
 */
export function registerProgramConfigurationRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  const service = createProgramConfigurationService(database);
  const security = [{ bearerAuth: [] }];

  app.get<{ Params: { organizationId: string } }>(
    '/api/v1/organizations/:organizationId/program-configuration-options',
    {
      schema: {
        operationId: 'getProgramConfigurationOptions',
        tags: ['Programs'],
        summary: 'Read the program settings catalogs',
        description:
          'The platform age and grade bands with their inclusive ages, the credit and certificate types with the details each requires, unit types, when age can be measured and the family participation choices.',
        security,
        params: organizationParams,
        response: { 200: optionsSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const organizationId = request.params.organizationId.toLowerCase();
      return service.options(
        organizationCredential(request, organizationId),
        organizationId,
      );
    },
  );

  app.get<{ Params: { organizationId: string } }>(
    '/api/v1/organizations/:organizationId/program-blueprints',
    {
      schema: {
        operationId: 'listProgramBlueprints',
        tags: ['Programs'],
        summary: 'List the blueprints a program can start from',
        description:
          "The platform catalog and the organization's own blueprints, each at its latest published version, with each field's kind: defaulted (pre-filled), locked (not changeable) or open (to be answered). A field a blueprint leaves out is open.",
        security,
        params: organizationParams,
        response: { 200: collectionSchemaOf(blueprintSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const organizationId = request.params.organizationId.toLowerCase();
      return service.blueprints(
        organizationCredential(request, organizationId),
        organizationId,
      );
    },
  );

  app.post<{
    Params: { organizationId: string };
    Body: {
      blueprintVersionId: string | null;
      title: string;
      description: string;
      audience: ProgramAudienceInput;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/configured-programs',
    {
      schema: {
        operationId: 'createConfiguredProgram',
        tags: ['Programs'],
        summary: 'Create a draft program with its audience',
        description:
          'Creates a draft program and its first version from a blueprint version, or blank, with the audience it serves. A program cannot be saved without ages. Locked blueprint fields refuse other values. Replays by idempotency key.',
        security,
        params: organizationParams,
        body: recordSchemaOf({
          blueprintVersionId: nullableUuid,
          title: { type: 'string', minLength: 1, maxLength: 120 },
          description: { type: 'string', minLength: 1, maxLength: 2000 },
          audience: audienceInput,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: configurationSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.create(
        organizationCredential(request, organizationId),
        organizationId,
        request.body,
      );
    },
  );

  app.get<{ Params: { organizationId: string; programId: string } }>(
    '/api/v1/organizations/:organizationId/programs/:programId/configuration',
    {
      schema: {
        operationId: 'getProgramConfiguration',
        tags: ['Programs'],
        summary: "Read a program's configuration",
        description:
          "The program's latest version with its settings, the blueprint it started from with each field's kind, and the progress of Program Studio's first steps. A program of another organization is not found. A program made before configuration has no settings.",
        security,
        params: recordSchemaOf({
          organizationId: uuidSchema,
          programId: uuidSchema,
        }),
        response: { 200: configurationSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const organizationId = request.params.organizationId.toLowerCase();
      return service.configuration(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programId.toLowerCase(),
      );
    },
  );

  app.put<{
    Params: { organizationId: string; programVersionId: string };
    Body: {
      expectedRevision: number;
      audience: ProgramAudienceInput;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/audience',
    {
      schema: {
        operationId: 'setProgramAudience',
        tags: ['Programs'],
        summary: "Change a draft program's audience",
        description:
          'Replaces who the program serves, its bands or custom range, when age is measured, family participation and whether age exceptions are allowed. Checked against the expected settings revision; replays by idempotency key.',
        security,
        params: recordSchemaOf({
          organizationId: uuidSchema,
          programVersionId: uuidSchema,
        }),
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          audience: audienceInput,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: settingsSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.setAudience(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
        request.body,
      );
    },
  );

  app.get<{ Params: { organizationId: string } }>(
    '/api/v1/organizations/:organizationId/program-issuers',
    {
      schema: {
        operationId: 'listProgramIssuers',
        tags: ['Programs'],
        summary:
          "List the organizations that may issue a program's credentials",
        description:
          'The organization itself and the organizations it has an accepted, current relationship with. A credential naming any other issuer organization is refused; an issuer outside Becomuna can still be named in words.',
        security,
        params: organizationParams,
        response: { 200: collectionSchemaOf(issuerSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const organizationId = request.params.organizationId.toLowerCase();
      return service.issuers(
        organizationCredential(request, organizationId),
        organizationId,
      );
    },
  );

  app.get<{
    Params: { organizationId: string };
    Querystring: { classId?: string; state?: string };
  }>(
    '/api/v1/organizations/:organizationId/program-age-exceptions',
    {
      schema: {
        operationId: 'listProgramAgeExceptions',
        tags: ['Programs'],
        summary: 'List age exceptions',
        description:
          "The organization's age exceptions that the actor may request (enrollment staff for the class) or decide (people who manage the class's site or the organization), requested first, then the most recent; at most 200.",
        security,
        params: organizationParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { classId: uuidSchema, state: exceptionState },
        },
        response: { 200: collectionSchemaOf(exceptionSchema), ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const organizationId = request.params.organizationId.toLowerCase();
      return service.ageExceptions(
        pathOrganizationCredential(request, organizationId),
        organizationId,
        {
          classId: request.query.classId?.toLowerCase() ?? null,
          state: request.query.state ?? null,
        },
      );
    },
  );

  app.post<{
    Params: { organizationId: string };
    Body: {
      classId: string;
      personId: string;
      reason: string;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/program-age-exceptions',
    {
      schema: {
        operationId: 'requestProgramAgeException',
        tags: ['Programs'],
        summary: 'Request an age exception for one learner in one class',
        description:
          "For staff who manage enrollment in the class, when its program allows age exceptions. An approved exception admits a learner whose age is outside the program's bands to that class. One open request or approval per learner and class. Replays by idempotency key.",
        security,
        params: organizationParams,
        body: recordSchemaOf({
          classId: uuidSchema,
          personId: uuidSchema,
          reason: { type: 'string', minLength: 1, maxLength: 1000 },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: exceptionSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.requestAgeException(
        pathOrganizationCredential(request, organizationId),
        organizationId,
        {
          ...request.body,
          classId: request.body.classId.toLowerCase(),
          personId: request.body.personId.toLowerCase(),
        },
      );
    },
  );

  app.post<{
    Params: { organizationId: string; exceptionId: string };
    Body: {
      expectedRevision: number;
      decision: 'approve' | 'decline' | 'revoke';
      note: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/program-age-exceptions/:exceptionId/decision',
    {
      schema: {
        operationId: 'decideProgramAgeException',
        tags: ['Programs'],
        summary: 'Approve, decline or revoke an age exception',
        description:
          "For people who manage the class's site or the organization. A requested exception is approved or declined; an approved one can be revoked, which does not end enrollments already made. Checked against the expected revision; replays by idempotency key.",
        security,
        params: recordSchemaOf({
          organizationId: uuidSchema,
          exceptionId: uuidSchema,
        }),
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          decision: { type: 'string', enum: ['approve', 'decline', 'revoke'] },
          note: { type: 'string', maxLength: 1000, nullable: true },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: exceptionSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.decideAgeException(
        pathOrganizationCredential(request, organizationId),
        organizationId,
        request.params.exceptionId.toLowerCase(),
        request.body,
      );
    },
  );

  app.put<{
    Params: { organizationId: string; programVersionId: string };
    Body: {
      expectedRevision: number;
      isCredit: boolean;
      isCertificate: boolean;
      credentials: ProgramCredentialInput[];
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/outcomes',
    {
      schema: {
        operationId: 'setProgramOutcomes',
        tags: ['Programs'],
        summary: "Set what a draft program's learners earn",
        description:
          'Answers "Awards credit?" and "Awards a certificate?" and replaces the credential types with their details. Each yes needs at least one type of its kind. Credit needs an issuer; high school, college and dual credit need units; continuing education units need contact hours (10 hours is one unit); a diploma needs credit. Checked against the expected settings revision; replays by idempotency key.',
        security,
        params: recordSchemaOf({
          organizationId: uuidSchema,
          programVersionId: uuidSchema,
        }),
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          isCredit: { type: 'boolean' },
          isCertificate: { type: 'boolean' },
          credentials: { type: 'array', maxItems: 20, items: credentialInput },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: settingsSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.setOutcomes(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
        request.body,
      );
    },
  );
  app.put<{
    Params: { organizationId: string; programVersionId: string };
    Body: ProgramRulesInput & {
      expectedRevision: number;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/rules',
    {
      schema: {
        operationId: 'setProgramRules',
        tags: ['Programs'],
        summary:
          "Set a draft program's attendance, completion, eligibility and staffing rules",
        description:
          'Sets how attendance is taken (required), what finishing needs (a minimum share of sessions attended, minimum hours, an assessment), the learners each adult may supervise and whether curriculum must be approved, and replaces the conditions beyond age a learner must meet (at most 10), each with how it is checked. Requirements that follow from these answers are derived at Review. Checked against the expected settings revision; replays by idempotency key.',
        security,
        params: recordSchemaOf({
          organizationId: uuidSchema,
          programVersionId: uuidSchema,
        }),
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          attendanceStyle: attendanceStyleEnum,
          ...rulesFields,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: settingsSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.setRules(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
        request.body,
      );
    },
  );

  app.get<{ Params: { organizationId: string } }>(
    '/api/v1/organizations/:organizationId/program-calendar-choices',
    {
      schema: {
        operationId: 'getProgramCalendarChoices',
        tags: ['Programs'],
        summary:
          "Read the sites and academic years a program's calendar can use",
        description:
          "The organization's sites that are not suspended or closed, the academic years of the operations it runs that are not closed, newest first, and the time zones a program may meet in.",
        security,
        params: organizationParams,
        response: { 200: calendarChoicesSchema, ...errors },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const organizationId = request.params.organizationId.toLowerCase();
      return service.calendarChoices(
        organizationCredential(request, organizationId),
        organizationId,
      );
    },
  );

  app.put<{
    Params: { organizationId: string; programVersionId: string };
    Body: ProgramCalendarInput & {
      expectedRevision: number;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/calendar',
    {
      schema: {
        operationId: 'setProgramCalendar',
        tags: ['Programs'],
        summary:
          'Set when a draft program runs, when learners meet, how it is delivered and where',
        description:
          "Sets the start date and either an end date or ongoing with a review date; the calendar it follows (its own, or one of the organization's academic years, whose terms and closures it then shows); the meeting pattern with days for weekly meetings and start and end times unless self-paced; the time zone; the delivery mode, with days on site for blended programs; and the organization's site. Replaces the terms, closures and key dates the program adds (at most 60). Checked against the expected settings revision; replays by idempotency key.",
        security,
        params: recordSchemaOf({
          organizationId: uuidSchema,
          programVersionId: uuidSchema,
        }),
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          ...calendarFields,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: settingsSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      const body = request.body;
      return service.setCalendar(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
        {
          ...body,
          academicYearId: body.academicYearId?.toLowerCase() ?? null,
          siteId: body.siteId.toLowerCase(),
        },
      );
    },
  );

  app.put<{
    Params: { organizationId: string; programVersionId: string };
    Body: ProgramAdmissionInput & {
      expectedRevision: number;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/admission',
    {
      schema: {
        operationId: 'setProgramAdmission',
        tags: ['Programs'],
        summary:
          'Set how learners get a place in a draft program and when registration is open',
        description:
          'Sets the admission method (direct registration, application, invitation or a sponsored cohort), the commitment (the whole program or drop-in), capacity with an optional waitlist (which needs a capacity) and whether a family may enroll several learners together, and replaces the registration windows (at most 10), each with an optional late registration. Guardian consent is not an admission choice: it follows from the audience. Checked against the expected settings revision; replays by idempotency key.',
        security,
        params: recordSchemaOf({
          organizationId: uuidSchema,
          programVersionId: uuidSchema,
        }),
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          ...admissionFields,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: settingsSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.setAdmission(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
        request.body,
      );
    },
  );

  app.put<{
    Params: { organizationId: string; programVersionId: string };
    Body: ProgramPricingInput & {
      expectedRevision: number;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/pricing',
    {
      schema: {
        operationId: 'setProgramPricing',
        tags: ['Programs'],
        summary:
          'Set what families pay for a draft program, refunds and the funding they can use',
        description:
          'Sets the price model (free, tuition, per session, subscription or sponsored); tuition, per session and subscription need an amount (up to 1000000, two decimals) and currency, and a subscription its billing interval. A program that is not free needs a refund policy, and custom refunds need their terms. Replaces the funding sources families may use. Checked against the expected settings revision; replays by idempotency key.',
        security,
        params: recordSchemaOf({
          organizationId: uuidSchema,
          programVersionId: uuidSchema,
        }),
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          ...pricingFields,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: settingsSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.setPricing(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
        request.body,
      );
    },
  );
  const versionParams = recordSchemaOf({
    organizationId: uuidSchema,
    programVersionId: uuidSchema,
  });

  app.put<{
    Params: { organizationId: string; programVersionId: string };
    Body: ProgramPageInput & {
      expectedRevision: number;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/page',
    {
      schema: {
        operationId: 'setProgramPage',
        tags: ['Programs'],
        summary: "Write a draft program's public page",
        description:
          'Sets the headline and summary, up to six highlights, eight sections and twelve questions families ask. Facts such as dates, ages, price and place come from the other answers and are not written here. Checked against the expected settings revision; replays by idempotency key.',
        security,
        params: versionParams,
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          ...pageFields,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: settingsSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.setPage(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
        request.body,
      );
    },
  );

  app.get<{ Params: { organizationId: string; programVersionId: string } }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/review',
    {
      schema: {
        operationId: 'getProgramReview',
        tags: ['Programs'],
        summary: 'What follows from a program version’s answers',
        description:
          'What the organization must do, what families must provide and what families will see and acknowledge, each with its reason; the claims the page makes that need evidence; and the jurisdictions whose published requirements the review can add.',
        security,
        params: versionParams,
        response: { 200: programReviewSchema, ...errors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.review(
        pathOrganizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
      );
    },
  );

  app.put<{
    Params: { organizationId: string; programVersionId: string };
    Body: {
      expectedRevision: number;
      jurisdictionId: string | null;
      idempotencyKey: string;
    };
  }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/review',
    {
      schema: {
        operationId: 'confirmProgramReview',
        tags: ['Programs'],
        summary: 'Confirm the review of a draft program',
        description:
          'Confirms the answers and what follows from them, optionally within a jurisdiction. Every earlier step must be answered. Any later change makes the review stale. Checked against the expected settings revision; replays by idempotency key.',
        security,
        params: versionParams,
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          jurisdictionId: nullableUuid,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: settingsSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.confirmReview(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
        {
          ...request.body,
          jurisdictionId: request.body.jurisdictionId?.toLowerCase() ?? null,
        },
      );
    },
  );

  app.post<{
    Params: { organizationId: string; programVersionId: string };
    Body: { expectedRevision: number; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/publication',
    {
      schema: {
        operationId: 'publishConfiguredProgram',
        tags: ['Programs'],
        summary: 'Publish a reviewed draft program',
        description:
          'Publishes the version, makes the program active and creates the offering families register through. Needs the review confirmed for the current answers. Registration stays closed and the page stays down until their own commands. Replays by idempotency key.',
        security,
        params: versionParams,
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: releaseSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.publish(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
        request.body,
      );
    },
  );

  app.put<{
    Params: { organizationId: string; programVersionId: string };
    Body: { expectedRevision: number; open: boolean; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/registration',
    {
      schema: {
        operationId: 'setProgramRegistration',
        tags: ['Programs'],
        summary: "Open or close a published program's registration",
        description:
          'Records whether families may register for the published program. Checked against the expected release revision; replays by idempotency key.',
        security,
        params: versionParams,
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          open: { type: 'boolean' },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: releaseSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.setRelease(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
        'set_program_registration',
        {
          expectedRevision: request.body.expectedRevision,
          value: request.body.open,
          idempotencyKey: request.body.idempotencyKey,
        },
      );
    },
  );

  app.put<{
    Params: { organizationId: string; programVersionId: string };
    Body: { expectedRevision: number; live: boolean; idempotencyKey: string };
  }>(
    '/api/v1/organizations/:organizationId/program-versions/:programVersionId/page-state',
    {
      schema: {
        operationId: 'setProgramPageLive',
        tags: ['Programs'],
        summary: "Put a published program's page live or take it down",
        description:
          'A live page is readable by anyone. Checked against the expected release revision; replays by idempotency key.',
        security,
        params: versionParams,
        body: recordSchemaOf({
          expectedRevision: { type: 'integer', minimum: 1 },
          live: { type: 'boolean' },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: releaseSchema, ...commandErrors },
      },
    },
    async (request) => {
      const organizationId = request.params.organizationId.toLowerCase();
      return service.setRelease(
        organizationCredential(request, organizationId),
        organizationId,
        request.params.programVersionId.toLowerCase(),
        'set_program_page_live',
        {
          expectedRevision: request.body.expectedRevision,
          value: request.body.live,
          idempotencyKey: request.body.idempotencyKey,
        },
      );
    },
  );

  app.get<{ Params: { programId: string } }>(
    '/api/v1/public/programs/:programId',
    {
      schema: {
        operationId: 'getPublicProgramPage',
        tags: ['Programs'],
        summary: "A program's live public page",
        description:
          'The page an organization put live: what it wrote and the facts from its answers. Not found unless the page is live.',
        security: [],
        params: recordSchemaOf({ programId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            programId: uuidSchema,
            title: text,
            organizationName: text,
            registrationOpen: { type: 'boolean' },
            offerings: {
              type: 'array',
              description:
                'Where the program can be joined now: offerings whose registration is open to anyone.',
              items: recordSchemaOf({
                deploymentId: uuidSchema,
                organizationName: text,
                siteNames: { type: 'array', items: text },
                startsAt: { ...instantSchema, nullable: true },
                endsAt: { ...instantSchema, nullable: true },
                registrationClosesAt: { ...instantSchema, nullable: true },
              }),
            },
            settings: {
              type: 'object',
              additionalProperties: false,
              required: [
                'programVersionId',
                'audience',
                'outcomes',
                'rules',
                'calendar',
                'admission',
                'pricing',
                'page',
                'updatedAt',
              ],
              properties: {
                programVersionId: uuidSchema,
                audience: audienceOutput,
                outcomes: settingsSchema.properties.outcomes,
                rules: rulesOutput,
                calendar: calendarOutput,
                admission: admissionOutput,
                pricing: pricingOutput,
                page: pageOutput,
                updatedAt: instantSchema,
              },
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return service.publicPage(request.params.programId.toLowerCase());
    },
  );
}
