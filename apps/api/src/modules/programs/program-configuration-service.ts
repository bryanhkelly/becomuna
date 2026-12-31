import type { Database, Sql } from '../../foundation/database.js';
import {
  withCommandAttributionBoundary,
  withOrganizationLevelPrincipal,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import { instant } from '../../foundation/http.js';
import {
  publicProgramSteps,
  type PublicStep,
} from '../../foundation/registration-policy.js';
import * as repository from './repository.js';
import { idFor } from './command-id.js';

export type ProgramAudienceInput = {
  audience: 'minors' | 'adults' | 'both';
  minorBasis: 'grade' | 'age' | null;
  minorBands: string[];
  adultBands: string[];
  customMinAge: number | null;
  customMaxAge: number | null;
  ageMeasuredOn: 'program_start' | 'cutoff_date' | 'enrollment_date';
  ageCutoffDate: string | null;
  familyParticipation: 'none' | 'guardian_may_attend' | 'guardian_must_attend';
  ageExceptionsAllowed: boolean;
};

export type ProgramCredentialInput = {
  type: string;
  issuerOrganizationId: string | null;
  issuerName: string | null;
  unitType: string | null;
  unitAmount: string | null;
  contactHours: string | null;
  certifyingBody: string | null;
  examName: string | null;
  completionRule: string | null;
};

export type ProgramEligibilityRuleInput = {
  kind: string;
  description: string;
  verification: string;
};

export type ProgramRulesInput = {
  attendanceStyle: 'per_session' | 'daily_sign_in_out';
  minimumAttendancePercent: number | null;
  minimumSeatHours: string | null;
  assessmentRequired: boolean;
  learnersPerAdult: number | null;
  curriculumApprovalRequired: boolean;
  eligibility: ProgramEligibilityRuleInput[];
};

export type ProgramCalendarDateInput = {
  kind:
    | 'term'
    | 'holiday'
    | 'closure'
    | 'special'
    | 'makeup'
    | 'orientation'
    | 'drop_deadline'
    | 'completion';
  name: string;
  startsOn: string;
  endsOn: string | null;
};

export type ProgramCalendarInput = {
  startsOn: string;
  endsOn: string | null;
  ongoing: boolean;
  reviewOn: string | null;
  calendarSource: 'own' | 'academic_year';
  academicYearId: string | null;
  dates: ProgramCalendarDateInput[];
  pattern: 'weekly' | 'daily' | 'intensive' | 'one_time' | 'self_paced';
  daysOfWeek: string[];
  startTime: string | null;
  endTime: string | null;
  timezone: string;
  deliveryMode:
    'onsite' | 'online_live' | 'self_paced' | 'blended' | 'facilitated';
  onsiteDaysPerWeek: number | null;
  onsiteSupervised: boolean;
  siteId: string;
};

export type ProgramRegistrationWindowInput = {
  label: string;
  opensOn: string;
  closesOn: string;
  lateUntil: string | null;
};

export type ProgramAdmissionInput = {
  admission:
    'direct' | 'application' | 'approval' | 'invitation' | 'sponsored_cohort';
  commitment: 'full_program' | 'drop_in';
  capacity: number | null;
  waitlist: boolean;
  familyEnrollment: boolean;
  registrationWindows: ProgramRegistrationWindowInput[];
};

export type ProgramPricingInput = {
  priceModel: 'free' | 'tuition' | 'per_session' | 'subscription' | 'sponsored';
  amount: string | null;
  currency: string | null;
  billingInterval: 'month' | 'year' | null;
  refundPolicy: 'none' | 'full_before_start' | 'prorated' | 'custom' | null;
  refundTerms: string | null;
  fundingSources: string[];
};

export type ProgramPageInput = {
  headline: string;
  summary: string;
  highlights: string[];
  sections: { heading: string; body: string }[];
  questions: { question: string; answer: string }[];
};

type CredentialType = {
  key: string;
  outcome: 'credit' | 'certificate';
  label: string;
  requiresIssuer: boolean;
  requiresUnits: boolean;
  requiresContactHours: boolean;
  requiresCertifyingBody: boolean;
  requiresExamName: boolean;
  requiresCompletionRule: boolean;
  requiresCredit: boolean;
};

type Options = {
  bands: {
    key: string;
    audience: 'minors' | 'adults';
    basis: 'grade' | 'age' | null;
    label: string;
    minAge: number;
    maxAge: number | null;
  }[];
  credentialTypes: CredentialType[];
  priceModels: { key: string }[];
  unitTypes: string[];
  ageMeasuredOn: string[];
  familyParticipation: string[];
};

type StoredCredential = Omit<ProgramCredentialInput, 'type'> & {
  type: string;
  outcome: string;
};

type StoredSettings = {
  programVersionId: string;
  revision: number;
  blueprintVersionId: string | null;
  audience: ProgramAudienceInput & { minAge: number; maxAge: number | null };
  outcomes: {
    isCredit: boolean | null;
    isCertificate: boolean | null;
    credentials: StoredCredential[];
  };
  rules: Omit<ProgramRulesInput, 'attendanceStyle'> & {
    attendanceStyle: ProgramRulesInput['attendanceStyle'] | null;
  };
  pricing: Omit<ProgramPricingInput, 'priceModel'> & {
    priceModel: ProgramPricingInput['priceModel'] | null;
  };
  review: {
    jurisdictionId: string | null;
    reviewedRevision: number | null;
    reviewedAt: string | null;
    current: boolean;
  };
  updatedAt: string;
};

function invalid(message: string): never {
  throw new ApiError(422, 'invalid_precondition', message);
}

/** A decimal string without trailing zeros, as decimals cross the API. */
function decimal(value: string | null): string | null {
  if (value == null) return null;
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

function projectSettings(settings: StoredSettings) {
  return {
    ...settings,
    outcomes: {
      ...settings.outcomes,
      credentials: settings.outcomes.credentials.map((item) => ({
        ...item,
        unitAmount: decimal(item.unitAmount),
        contactHours: decimal(item.contactHours),
      })),
    },
    rules: {
      ...settings.rules,
      minimumSeatHours: decimal(settings.rules.minimumSeatHours),
    },
    pricing: {
      ...settings.pricing,
      amount: decimal(settings.pricing.amount),
    },
    review: {
      ...settings.review,
      reviewedAt: instant(settings.review.reviewedAt),
    },
    updatedAt: instant(settings.updatedAt) ?? '',
  };
}

type StoredRelease = {
  programVersionId: string;
  revision: number;
  offeringId: string;
  offeringVersionId: string;
  publishedAt: string;
  registrationOpen: boolean;
  registrationChangedAt: string | null;
  pageLive: boolean;
  pageChangedAt: string | null;
};

type PublicOffering = {
  deploymentId: string;
  organizationName: string;
  siteNames: string[];
  startsAt: string | null;
  endsAt: string | null;
  registrationClosesAt: string | null;
  /** Missing on a database without the admission-to-class migration. */
  takesApplications?: boolean;
  /** Missing on a database without the deadlines migration, which lists only
   * what is open now. */
  registrationOpen?: boolean;
  registrationOpensAt?: string | null;
  applicationsOpen?: boolean;
  applicationsOpenAt?: string | null;
  applicationsCloseAt?: string | null;
  timeZone?: string;
};

/** What the registration policy of an offering says about it. Without one, or
 * without the migration, the facts of its dates stand as they are. */
function byPolicy(offering: PublicOffering, step: PublicStep | undefined) {
  const facts = {
    registrationPolicy: step?.policy ?? null,
    nextStep: step?.step ?? null,
  };
  if (!step?.policy) return facts;
  const applies = step.policy === 'admission' || step.policy === 'approval';
  return {
    ...facts,
    takesApplications: applies,
    applicationsOpen: applies && (offering.applicationsOpen ?? false),
    // People are let in first, so an open class is not an open door.
    registrationOpen:
      step.policy === 'open' && (offering.registrationOpen ?? true),
  };
}

function projectRelease(release: StoredRelease) {
  return {
    ...release,
    publishedAt: instant(release.publishedAt) ?? '',
    registrationChangedAt: instant(release.registrationChangedAt),
    pageChangedAt: instant(release.pageChangedAt),
  };
}

function projectConfiguration(configuration: Record<string, unknown>) {
  const settings = configuration['settings'] as StoredSettings | null;
  const release = configuration['release'] as StoredRelease | null;
  return {
    ...configuration,
    settings: settings ? projectSettings(settings) : null,
    release: release ? projectRelease(release) : null,
  };
}

/** Explain a page the database would refuse, naming the part. */
function checkPage(page: ProgramPageInput) {
  if (!present(page.headline)) invalid('Write the headline.');
  if (!present(page.summary)) invalid('Write the summary.');
  page.highlights.forEach((item, index) => {
    if (!present(item)) invalid(`Write highlight ${index + 1} or remove it.`);
  });
  page.sections.forEach((item, index) => {
    if (!present(item.heading) || !present(item.body))
      invalid(`Section ${index + 1} needs a heading and text.`);
  });
  page.questions.forEach((item, index) => {
    if (!present(item.question) || !present(item.answer))
      invalid(`Question ${index + 1} needs a question and an answer.`);
  });
}

function pagePayload(page: ProgramPageInput) {
  return {
    headline: page.headline.trim(),
    summary: page.summary.trim(),
    highlights: page.highlights.map((item) => item.trim()),
    sections: page.sections.map((item) => ({
      heading: item.heading.trim(),
      body: item.body.trim(),
    })),
    questions: page.questions.map((item) => ({
      question: item.question.trim(),
      answer: item.answer.trim(),
    })),
  };
}

function projectException(exception: Record<string, unknown>) {
  return {
    ...exception,
    requestedAt: instant(exception['requestedAt']) ?? '',
    decidedAt: instant(exception['decidedAt']),
  };
}

async function readOptions(sql: Sql): Promise<Options> {
  const row = (await repository.programConfigurationOptions(sql)).rows[0];
  const options = row?.options as Options;
  // A price each month or year is not offered: nothing bills it.
  return {
    ...options,
    priceModels: options.priceModels.filter(
      (model) => model.key !== 'subscription',
    ),
  };
}

const present = (value: string | null | undefined) =>
  value != null && value.trim() !== '';

/**
 * Explain an audience the database would refuse, naming the setting. The
 * database stays the authority; this only makes the refusal readable.
 */
function checkAudience(options: Options, audience: ProgramAudienceInput) {
  const minors = audience.audience !== 'adults';
  const adults = audience.audience !== 'minors';
  const custom = audience.customMinAge != null;
  if (minors && !audience.minorBasis)
    invalid('Choose whether minors are grouped by grade or by age.');
  if (!minors && audience.minorBasis)
    invalid('An audience of adults has no grade or age grouping for minors.');
  for (const key of audience.minorBands) {
    const band = options.bands.find((item) => item.key === key);
    if (
      !minors ||
      band?.audience !== 'minors' ||
      band.basis !== audience.minorBasis
    )
      invalid(`The band ${key} does not fit this audience.`);
  }
  for (const key of audience.adultBands) {
    const band = options.bands.find((item) => item.key === key);
    if (!adults || band?.audience !== 'adults')
      invalid(`The band ${key} does not fit this audience.`);
  }
  if (!custom && minors && audience.minorBands.length === 0)
    invalid('Choose at least one band for minors.');
  if (!custom && adults && audience.adultBands.length === 0)
    invalid('Choose at least one band for adults.');
  if (audience.customMaxAge != null && !custom)
    invalid('A custom age range needs a minimum age.');
  if (
    custom &&
    audience.customMaxAge != null &&
    audience.customMaxAge < (audience.customMinAge ?? 0)
  )
    invalid('The custom maximum age is below the minimum.');
  if (
    custom &&
    audience.audience === 'minors' &&
    (audience.customMaxAge ?? 99) > 17
  )
    invalid('A custom range for minors ends at 17 or younger.');
  if (
    custom &&
    audience.audience === 'adults' &&
    (audience.customMinAge ?? 0) < 18
  )
    invalid('A custom range for adults starts at 18 or older.');
  if (
    (audience.ageMeasuredOn === 'cutoff_date') !==
    (audience.ageCutoffDate != null)
  )
    invalid(
      'A cutoff date is needed only when age is measured on a cutoff date.',
    );
}

function checkOutcomes(
  options: Options,
  isCredit: boolean,
  isCertificate: boolean,
  credentials: ProgramCredentialInput[],
) {
  const seen = new Set<string>();
  for (const item of credentials) {
    const type = options.credentialTypes.find(
      (entry) => entry.key === item.type,
    );
    if (!type) invalid(`Unknown credential type ${item.type}.`);
    if (seen.has(type.key)) invalid(`${type.label} is listed twice.`);
    seen.add(type.key);
    if (type.outcome === 'credit' && !isCredit)
      invalid(`${type.label} needs "Awards credit?" answered yes.`);
    if (type.outcome === 'certificate' && !isCertificate)
      invalid(`${type.label} needs "Awards a certificate?" answered yes.`);
    if (type.requiresCredit && !isCredit)
      invalid(`${type.label} needs a program that awards credit.`);
    if (
      type.requiresIssuer &&
      !item.issuerOrganizationId &&
      !present(item.issuerName)
    )
      invalid(`${type.label} needs an issuer.`);
    if (type.requiresUnits && (!item.unitType || !present(item.unitAmount)))
      invalid(`${type.label} needs a unit type and amount.`);
    if (type.requiresUnits && !options.unitTypes.includes(item.unitType ?? ''))
      invalid(`${type.label} has an unknown unit type.`);
    if (type.requiresUnits && !(Number(item.unitAmount) > 0))
      invalid(`${type.label} needs a unit amount above zero.`);
    if (type.requiresUnits && Number(item.unitAmount) > 1000)
      invalid(`${type.label} allows at most 1000 units.`);
    if (type.requiresContactHours && !(Number(item.contactHours) > 0))
      invalid(`${type.label} needs contact hours above zero.`);
    if (type.requiresContactHours && Number(item.contactHours) > 10000)
      invalid(`${type.label} allows at most 10000 contact hours.`);
    if (type.requiresCertifyingBody && !present(item.certifyingBody))
      invalid(`${type.label} needs the certifying body.`);
    if (type.requiresExamName && !present(item.examName))
      invalid(`${type.label} needs the exam name.`);
    if (type.requiresCompletionRule && !present(item.completionRule))
      invalid(`${type.label} needs a completion rule.`);
  }
  const has = (outcome: string) =>
    credentials.some(
      (item) =>
        options.credentialTypes.find((entry) => entry.key === item.type)
          ?.outcome === outcome,
    );
  if (isCredit && !has('credit')) invalid('Choose the type of credit awarded.');
  if (isCertificate && !has('certificate'))
    invalid('Choose the type of certificate or credential awarded.');
}

/** Explain rules the database would refuse, naming the answer. */
function checkRules(rules: ProgramRulesInput) {
  const hours = rules.minimumSeatHours;
  if (hours != null && !(Number(hours) > 0))
    invalid('Minimum hours must be above zero.');
  if (hours != null && Number(hours) > 10000)
    invalid('Minimum hours can be at most 10000.');
  rules.eligibility.forEach((rule, index) => {
    if (!present(rule.description)) invalid(`Describe condition ${index + 1}.`);
  });
}

const weekOrder = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

/** Explain calendar answers the database would refuse, naming the answer. */
function checkCalendar(calendar: ProgramCalendarInput) {
  const { startsOn, endsOn, reviewOn } = calendar;
  if (calendar.ongoing && !reviewOn)
    invalid('An ongoing program needs a review date.');
  if (!calendar.ongoing && !endsOn)
    invalid('Give the end date, or say the program is ongoing.');
  if (!calendar.ongoing && endsOn && endsOn < startsOn)
    invalid('The end date must be on or after the start date.');
  if (calendar.ongoing && reviewOn && reviewOn < startsOn)
    invalid('The review date must be on or after the start date.');
  if (calendar.calendarSource === 'academic_year' && !calendar.academicYearId)
    invalid('Choose the academic year the program follows.');
  if (calendar.pattern === 'self_paced') {
    if (calendar.startTime || calendar.daysOfWeek.length)
      invalid('A self-paced program has no meeting days or times.');
  } else {
    if (!calendar.startTime || !calendar.endTime)
      invalid('Give the time meetings start and end.');
    if (calendar.endTime <= calendar.startTime)
      invalid('Meetings must end after they start.');
    if (calendar.pattern === 'weekly' && calendar.daysOfWeek.length === 0)
      invalid('Choose the days learners meet each week.');
    if (calendar.pattern !== 'weekly' && calendar.daysOfWeek.length)
      invalid('Only weekly meetings choose days.');
  }
  if (calendar.deliveryMode === 'blended' && calendar.onsiteDaysPerWeek == null)
    invalid('Say how many days each week are on site.');
  calendar.dates.forEach((item, index) => {
    const label = `date ${index + 1}`;
    if (!present(item.name)) invalid(`Name ${label}.`);
    if (item.kind === 'term' && !item.endsOn)
      invalid(`Give the end of ${label}; a term has one.`);
    if (item.endsOn && item.endsOn < item.startsOn)
      invalid(`The end of ${label} must be on or after its start.`);
  });
}

/** Only the answers the chosen pattern and delivery use reach the database. */
function calendarPayload(calendar: ProgramCalendarInput) {
  const meets = calendar.pattern !== 'self_paced';
  return {
    startsOn: calendar.startsOn,
    endsOn: calendar.ongoing ? null : calendar.endsOn,
    ongoing: calendar.ongoing,
    reviewOn: calendar.ongoing ? calendar.reviewOn : null,
    calendarSource: calendar.calendarSource,
    academicYearId:
      calendar.calendarSource === 'academic_year'
        ? calendar.academicYearId
        : null,
    dates: calendar.dates.map((item) => ({
      kind: item.kind,
      name: item.name.trim(),
      startsOn: item.startsOn,
      endsOn: item.endsOn,
    })),
    pattern: calendar.pattern,
    daysOfWeek:
      calendar.pattern === 'weekly'
        ? weekOrder.filter((day) => calendar.daysOfWeek.includes(day))
        : [],
    startTime: meets ? calendar.startTime : null,
    endTime: meets ? calendar.endTime : null,
    timezone: calendar.timezone,
    deliveryMode: calendar.deliveryMode,
    onsiteDaysPerWeek:
      calendar.deliveryMode === 'blended' ? calendar.onsiteDaysPerWeek : null,
    onsiteSupervised: calendar.onsiteSupervised,
    siteId: calendar.siteId,
  };
}

/** Explain admission answers the database would refuse, naming the answer. */
function checkAdmission(admission: ProgramAdmissionInput) {
  if (admission.waitlist && admission.capacity == null)
    invalid('A waitlist needs a capacity.');
  admission.registrationWindows.forEach((window, index) => {
    const label = `registration window ${index + 1}`;
    if (!present(window.label)) invalid(`Name ${label}.`);
    if (window.closesOn < window.opensOn)
      invalid(`The ${label} must close on or after it opens.`);
    if (window.lateUntil && window.lateUntil <= window.closesOn)
      invalid(`Late registration for ${label} must end after it closes.`);
  });
}

const pricedModels = ['tuition', 'per_session', 'subscription'];

/** Explain pricing answers the database would refuse, naming the answer. */
function checkPricing(pricing: ProgramPricingInput) {
  // Checkout takes one payment; nothing bills each month or year.
  if (pricing.priceModel === 'subscription')
    invalid('A price each month or year cannot be collected yet.');
  const priced = pricedModels.includes(pricing.priceModel);
  if (priced && !pricing.amount) invalid('Give the price.');
  if (priced && !(Number(pricing.amount) > 0))
    invalid('The price must be above zero.');
  if (priced && Number(pricing.amount) > 1000000)
    invalid('The price can be at most 1000000.');
  if (priced && !pricing.currency) invalid('Choose the currency.');
  if (pricing.priceModel !== 'free' && !pricing.refundPolicy)
    invalid('Choose the refund policy.');
  if (pricing.refundPolicy === 'custom' && !present(pricing.refundTerms))
    invalid('Write the refund terms families see before they pay.');
}

/** Only the answers the price model uses reach the database. */
function pricingPayload(pricing: ProgramPricingInput) {
  const priced = pricedModels.includes(pricing.priceModel);
  const free = pricing.priceModel === 'free';
  return {
    priceModel: pricing.priceModel,
    amount: priced ? pricing.amount : null,
    currency: priced ? pricing.currency : null,
    billingInterval:
      pricing.priceModel === 'subscription' ? pricing.billingInterval : null,
    refundPolicy: free ? null : pricing.refundPolicy,
    refundTerms:
      !free && present(pricing.refundTerms)
        ? pricing.refundTerms!.trim()
        : null,
    fundingSources: [...new Set(pricing.fundingSources)],
  };
}

/** Only the details a credential type uses reach the database. */
function credentialPayload(options: Options, item: ProgramCredentialInput) {
  const type = options.credentialTypes.find((entry) => entry.key === item.type);
  return {
    type: item.type,
    issuerOrganizationId: item.issuerOrganizationId,
    issuerName: present(item.issuerName) ? item.issuerName!.trim() : null,
    unitType: type?.requiresUnits ? item.unitType : null,
    unitAmount: type?.requiresUnits ? item.unitAmount : null,
    contactHours: type?.requiresContactHours ? item.contactHours : null,
    certifyingBody: type?.requiresCertifyingBody ? item.certifyingBody : null,
    examName: type?.requiresExamName ? item.examName : null,
    completionRule: type?.requiresCompletionRule ? item.completionRule : null,
  };
}

/**
 * Program configuration (migration 0160): the options and blueprint
 * catalog Program Studio offers, one program's configuration, and the
 * commands that create a configured program and change its audience and
 * outcomes while it is a draft. Authority is program authoring in the
 * organization (manage_organization or write_catalog), organization-wide.
 */
/** The classes of one public offering, and whether these are all of them. */
function publicClasses(
  rows: Awaited<ReturnType<typeof repository.publicProgramClasses>>,
) {
  return {
    classes: rows.map((row) => ({
      classId: row.class_id,
      title: row.title,
      deliveryMode: row.delivery_mode,
      meetings: row.meetings,
    })),
    classesComplete: rows.length === (rows[0]?.total ?? 0),
  };
}

export function createProgramConfigurationService(database: Database) {
  return {
    options(credential: string, organizationId: string) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        true,
        async (sql) => readOptions(sql),
      );
    },
    blueprints(credential: string, organizationId: string) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const result = await repository.listProgramBlueprints(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
          ]);
          return {
            items: result.rows.map((row) => ({
              blueprintId: row.blueprint_id,
              blueprintVersionId: row.blueprint_version_id,
              code: row.code,
              title: row.title,
              summary: row.summary,
              revision: row.revision,
              owner: row.owner_id ? 'organization' : 'platform',
              fields: row.settings.fields ?? {},
            })),
            nextCursor: null,
          };
        },
      );
    },
    configuration(
      credential: string,
      organizationId: string,
      programId: string,
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const row = (
            await repository.getProgramConfiguration(sql, [
              principal.sessionId,
              principal.digest,
              organizationId,
              programId,
            ])
          ).rows[0];
          if (!row?.configuration) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          return projectConfiguration(row.configuration);
        },
      );
    },
    create(
      credential: string,
      organizationId: string,
      body: {
        blueprintVersionId: string | null;
        title: string;
        description: string;
        audience: ProgramAudienceInput;
        idempotencyKey: string;
      },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          checkAudience(await readOptions(sql), body.audience);
          const key = body.idempotencyKey;
          const row = (
            await repository.createConfiguredProgram(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
              programId: idFor('configured-program', key, organizationId),
              programVersionId: idFor(
                'configured-program-version',
                key,
                organizationId,
              ),
              blueprintVersionId: body.blueprintVersionId,
              title: body.title,
              description: body.description,
              audience: body.audience,
              commandId: idFor(
                'configured-program-command',
                key,
                organizationId,
              ),
            })
          ).rows[0];
          return projectConfiguration(row!.configuration);
        },
      );
    },
    setAudience(
      credential: string,
      organizationId: string,
      programVersionId: string,
      body: {
        expectedRevision: number;
        audience: ProgramAudienceInput;
        idempotencyKey: string;
      },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          checkAudience(await readOptions(sql), body.audience);
          const row = (
            await repository.setProgramAudience(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
              programVersionId,
              expectedRevision: body.expectedRevision,
              audience: body.audience,
              commandId: idFor(
                'program-audience',
                body.idempotencyKey,
                programVersionId,
              ),
            })
          ).rows[0];
          return projectSettings(row!.settings as StoredSettings);
        },
      );
    },
    issuers(credential: string, organizationId: string) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const result = await repository.listProgramIssuers(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
          ]);
          return {
            items: result.rows.map((row) => ({
              organizationId: row.organization_id,
              name: row.name,
              relationship: row.related ? 'related' : 'self',
            })),
            nextCursor: null,
          };
        },
      );
    },
    ageExceptions(
      credential: string,
      organizationId: string,
      filter: { classId: string | null; state: string | null },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const result = await repository.listProgramAgeExceptions(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            filter.classId,
            filter.state,
          ]);
          return {
            items: result.rows.map((row) => projectException(row.exception)),
            nextCursor: null,
          };
        },
        organizationId,
      );
    },
    requestAgeException(
      credential: string,
      organizationId: string,
      body: {
        classId: string;
        personId: string;
        reason: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          if (!present(body.reason))
            invalid('Give the reason for the exception.');
          const key = body.idempotencyKey;
          const row = (
            await repository.requestProgramAgeException(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
              exceptionId: idFor('program-age-exception', key, organizationId),
              classId: body.classId,
              personId: body.personId,
              reason: body.reason.trim(),
              commandId: idFor(
                'program-age-exception-command',
                key,
                organizationId,
              ),
            })
          ).rows[0];
          return projectException(row!.exception);
        },
        organizationId,
      );
    },
    decideAgeException(
      credential: string,
      organizationId: string,
      exceptionId: string,
      body: {
        expectedRevision: number;
        decision: 'approve' | 'decline' | 'revoke';
        note: string | null;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const row = (
            await repository.decideProgramAgeException(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
              exceptionId,
              expectedRevision: body.expectedRevision,
              decision: body.decision,
              note: present(body.note) ? body.note!.trim() : null,
              commandId: idFor(
                'program-age-exception-decision',
                body.idempotencyKey,
                exceptionId,
              ),
            })
          ).rows[0];
          return projectException(row!.exception);
        },
        organizationId,
      );
    },
    setOutcomes(
      credential: string,
      organizationId: string,
      programVersionId: string,
      body: {
        expectedRevision: number;
        isCredit: boolean;
        isCertificate: boolean;
        credentials: ProgramCredentialInput[];
        idempotencyKey: string;
      },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const options = await readOptions(sql);
          checkOutcomes(
            options,
            body.isCredit,
            body.isCertificate,
            body.credentials,
          );
          const row = (
            await repository.setProgramOutcomes(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
              programVersionId,
              expectedRevision: body.expectedRevision,
              isCredit: body.isCredit,
              isCertificate: body.isCertificate,
              credentials: body.credentials.map((item) =>
                credentialPayload(options, item),
              ),
              commandId: idFor(
                'program-outcomes',
                body.idempotencyKey,
                programVersionId,
              ),
            })
          ).rows[0];
          return projectSettings(row!.settings as StoredSettings);
        },
      );
    },
    setRules(
      credential: string,
      organizationId: string,
      programVersionId: string,
      body: ProgramRulesInput & {
        expectedRevision: number;
        idempotencyKey: string;
      },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          checkRules(body);
          const row = (
            await repository.setProgramRules(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
              programVersionId,
              expectedRevision: body.expectedRevision,
              rules: {
                attendanceStyle: body.attendanceStyle,
                minimumAttendancePercent: body.minimumAttendancePercent,
                minimumSeatHours: body.minimumSeatHours,
                assessmentRequired: body.assessmentRequired,
                learnersPerAdult: body.learnersPerAdult,
                curriculumApprovalRequired: body.curriculumApprovalRequired,
                eligibility: body.eligibility.map((rule) => ({
                  kind: rule.kind,
                  description: rule.description.trim(),
                  verification: rule.verification,
                })),
              },
              commandId: idFor(
                'program-rules',
                body.idempotencyKey,
                programVersionId,
              ),
            })
          ).rows[0];
          return projectSettings(row!.settings as StoredSettings);
        },
      );
    },
    calendarChoices(credential: string, organizationId: string) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const row = (
            await repository.programCalendarChoices(sql, [
              principal.sessionId,
              principal.digest,
              organizationId,
            ])
          ).rows[0];
          return row!.choices;
        },
      );
    },
    setCalendar(
      credential: string,
      organizationId: string,
      programVersionId: string,
      body: ProgramCalendarInput & {
        expectedRevision: number;
        idempotencyKey: string;
      },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          checkCalendar(body);
          const row = (
            await repository.setProgramCalendar(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
              programVersionId,
              expectedRevision: body.expectedRevision,
              calendar: calendarPayload(body),
              commandId: idFor(
                'program-calendar',
                body.idempotencyKey,
                programVersionId,
              ),
            })
          ).rows[0];
          return projectSettings(row!.settings as StoredSettings);
        },
      );
    },
    setAdmission(
      credential: string,
      organizationId: string,
      programVersionId: string,
      body: ProgramAdmissionInput & {
        expectedRevision: number;
        idempotencyKey: string;
      },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          checkAdmission(body);
          const row = (
            await repository.setProgramSettingsStep(
              sql,
              'set_program_admission',
              {
                sessionId: principal.sessionId,
                digest: principal.digest,
                organizationId,
                programVersionId,
                expectedRevision: body.expectedRevision,
                answers: {
                  admission: body.admission,
                  commitment: body.commitment,
                  capacity: body.capacity,
                  waitlist: body.waitlist,
                  familyEnrollment: body.familyEnrollment,
                  registrationWindows: body.registrationWindows.map(
                    (window) => ({
                      label: window.label.trim(),
                      opensOn: window.opensOn,
                      closesOn: window.closesOn,
                      lateUntil: window.lateUntil,
                    }),
                  ),
                },
                commandId: idFor(
                  'program-admission',
                  body.idempotencyKey,
                  programVersionId,
                ),
              },
            )
          ).rows[0];
          return projectSettings(row!.settings as StoredSettings);
        },
      );
    },
    setPricing(
      credential: string,
      organizationId: string,
      programVersionId: string,
      body: ProgramPricingInput & {
        expectedRevision: number;
        idempotencyKey: string;
      },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          checkPricing(body);
          const row = (
            await repository.setProgramSettingsStep(
              sql,
              'set_program_pricing',
              {
                sessionId: principal.sessionId,
                digest: principal.digest,
                organizationId,
                programVersionId,
                expectedRevision: body.expectedRevision,
                answers: pricingPayload(body),
                commandId: idFor(
                  'program-pricing',
                  body.idempotencyKey,
                  programVersionId,
                ),
              },
            )
          ).rows[0];
          return projectSettings(row!.settings as StoredSettings);
        },
      );
    },
    setPage(
      credential: string,
      organizationId: string,
      programVersionId: string,
      body: ProgramPageInput & {
        expectedRevision: number;
        idempotencyKey: string;
      },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          checkPage(body);
          const row = (
            await repository.setProgramSettingsStep(sql, 'set_program_page', {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
              programVersionId,
              expectedRevision: body.expectedRevision,
              answers: pagePayload(body),
              commandId: idFor(
                'program-page',
                body.idempotencyKey,
                programVersionId,
              ),
            })
          ).rows[0];
          return projectSettings(row!.settings as StoredSettings);
        },
      );
    },
    review(
      credential: string,
      organizationId: string,
      programVersionId: string,
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const review = (
            await repository.programReview(sql, [
              principal.sessionId,
              principal.digest,
              organizationId,
              programVersionId,
            ])
          ).rows[0]?.review;
          if (!review)
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          return {
            ...review,
            reviewedAt: instant(review['reviewedAt']),
          };
        },
      );
    },
    confirmReview(
      credential: string,
      organizationId: string,
      programVersionId: string,
      body: {
        expectedRevision: number;
        jurisdictionId: string | null;
        idempotencyKey: string;
      },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const row = (
            await repository.confirmProgramReview(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
              programVersionId,
              expectedRevision: body.expectedRevision,
              jurisdictionId: body.jurisdictionId,
              commandId: idFor(
                'program-review',
                body.idempotencyKey,
                programVersionId,
              ),
            })
          ).rows[0];
          return projectSettings(row!.settings as StoredSettings);
        },
      );
    },
    publish(
      credential: string,
      organizationId: string,
      programVersionId: string,
      body: { expectedRevision: number; idempotencyKey: string },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const row = (
            await repository.publishConfiguredProgram(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
              programVersionId,
              expectedRevision: body.expectedRevision,
              commandId: idFor(
                'program-publication',
                body.idempotencyKey,
                programVersionId,
              ),
            })
          ).rows[0];
          return projectRelease(row!.release as StoredRelease);
        },
      );
    },
    setRelease(
      credential: string,
      organizationId: string,
      programVersionId: string,
      command: 'set_program_registration' | 'set_program_page_live',
      body: {
        expectedRevision: number;
        value: boolean;
        idempotencyKey: string;
      },
    ) {
      return withOrganizationLevelPrincipal(
        database,
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const row = (
            await repository.setProgramRelease(sql, command, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
              programVersionId,
              expectedRevision: body.expectedRevision,
              value: body.value,
              commandId: idFor(command, body.idempotencyKey, programVersionId),
            })
          ).rows[0];
          return projectRelease(row!.release as StoredRelease);
        },
      );
    },
    async publicPage(programId: string) {
      const { page, classes, steps } = await database.run(
        { readOnly: true },
        async (sql) => {
          const page = (await repository.publicProgramPage(sql, programId))
            .rows[0]?.page;
          const offered = (page?.['offerings'] ?? []) as PublicOffering[];
          return {
            page,
            classes: page
              ? await repository.publicProgramClasses(sql, programId)
              : [],
            steps: await publicProgramSteps(
              sql,
              offered.map((offering) => offering.deploymentId),
            ),
          };
        },
      );
      if (!page)
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      // The public settings carry no review; the response schema keeps only
      // the published facts.
      const settings = page['settings'] as StoredSettings;
      const offerings = (page['offerings'] ?? []) as PublicOffering[];
      return {
        ...page,
        offerings: offerings.map((offering) => ({
          ...offering,
          startsAt: instant(offering.startsAt),
          endsAt: instant(offering.endsAt),
          registrationClosesAt: instant(offering.registrationClosesAt),
          takesApplications: offering.takesApplications ?? false,
          registrationOpen: offering.registrationOpen ?? true,
          registrationOpensAt: instant(offering.registrationOpensAt ?? null),
          applicationsOpen:
            offering.applicationsOpen ?? offering.takesApplications ?? false,
          applicationsOpenAt: instant(offering.applicationsOpenAt ?? null),
          applicationsCloseAt: instant(offering.applicationsCloseAt ?? null),
          timeZone: offering.timeZone ?? null,
          ...publicClasses(
            classes.filter(
              (row) => row.deployment_id === offering.deploymentId,
            ),
          ),
          ...byPolicy(offering, steps.get(offering.deploymentId)),
        })),
        settings: projectSettings({
          ...settings,
          review: {
            jurisdictionId: null,
            reviewedRevision: null,
            reviewedAt: null,
            current: true,
          },
        }),
      };
    },
  };
}
