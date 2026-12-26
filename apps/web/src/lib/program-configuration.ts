import type {
  ProgramAdmissionDraft,
  ProgramAudienceDraft,
  ProgramCalendarDateDraft,
  ProgramCalendarDraft,
  ProgramCredentialDraft,
  ProgramEligibilityRuleDraft,
  ProgramOutcomesDraft,
  ProgramPricingDraft,
  ProgramRegistrationWindowDraft,
  ProgramReviewDraft,
  ProgramRulesDraft,
  ProgramStudioFieldRule,
  ProgramStudioObligation,
  ProgramStudioReviewSection,
  ProgramStudioWebsiteFact,
  ProgramWebsiteDraft,
  ProgramWebsiteQuestionDraft,
  ProgramWebsiteSectionDraft,
} from '@becomuna/brentwood/pages';
import type { paths } from '@becomuna/sdk';
import { formErrors } from './administration-form.js';

/**
 * Program Studio's mapping between the program configuration API and
 * Brentwood's drafts, and the checks the forms run before a command. The
 * database enforces the same rules; these explain them before saving.
 */

export const organizationPath =
  '/api/v1/organizations/{organizationId}' as const;
export const configurationPath =
  `${organizationPath}/programs/{programId}/configuration` as const;
export const optionsPath =
  `${organizationPath}/program-configuration-options` as const;
export const blueprintsPath = `${organizationPath}/program-blueprints` as const;

export type Configuration =
  paths[typeof configurationPath]['get']['responses'][200]['content']['application/json'];
export type Options =
  paths[typeof optionsPath]['get']['responses'][200]['content']['application/json'];
export type Blueprint =
  paths[typeof blueprintsPath]['get']['responses'][200]['content']['application/json']['items'][number];
export type BlueprintFields = Blueprint['fields'];
export type Settings = NonNullable<Configuration['settings']>;
type AudienceBody = Settings['audience'];

const unitLabels: Record<string, string> = {
  carnegie_unit: 'Carnegie units',
  semester_hour: 'Semester hours',
  quarter_hour: 'Quarter hours',
  ceu: 'CEUs',
};

const emptyAudience: ProgramAudienceDraft = {
  audience: 'minors',
  minorBasis: 'grade',
  minorBands: [],
  adultBands: [],
  customMinAge: '',
  customMaxAge: '',
  ageMeasuredOn: 'program_start',
  ageCutoffDate: '',
  familyParticipation: 'none',
  ageExceptionsAllowed: false,
};

export const audienceKeys = [
  'audience',
  'minorBasis',
  'minorBands',
  'adultBands',
  'customMinAge',
  'customMaxAge',
  'ageMeasuredOn',
  'familyParticipation',
  'ageExceptionsAllowed',
] as const;

const ageText = (value: number | null | undefined) =>
  value === null || value === undefined ? '' : String(value);

/** A blueprint field's value, unless the blueprint leaves it open. */
function given<T>(
  field: { kind: 'defaulted' | 'locked' | 'open'; value?: T } | undefined,
): T | undefined {
  return field?.kind === 'open' ? undefined : field?.value;
}

/** The answers a blueprint fills in, as the audience form's starting draft. */
export function blueprintAudience(
  fields: BlueprintFields | undefined,
): ProgramAudienceDraft {
  return {
    ...emptyAudience,
    audience: given(fields?.audience) ?? emptyAudience.audience,
    minorBasis: given(fields?.minorBasis) ?? emptyAudience.minorBasis,
    minorBands: given(fields?.minorBands) ?? [],
    adultBands: given(fields?.adultBands) ?? [],
    customMinAge: ageText(given(fields?.customMinAge)),
    customMaxAge: ageText(given(fields?.customMaxAge)),
    ageMeasuredOn: given(fields?.ageMeasuredOn) ?? emptyAudience.ageMeasuredOn,
    familyParticipation:
      given(fields?.familyParticipation) ?? emptyAudience.familyParticipation,
    ageExceptionsAllowed:
      given(fields?.ageExceptionsAllowed) ?? emptyAudience.ageExceptionsAllowed,
  };
}

export function savedAudience(audience: AudienceBody): ProgramAudienceDraft {
  return {
    audience: audience.audience,
    minorBasis: audience.minorBasis ?? 'grade',
    minorBands: audience.minorBands,
    adultBands: audience.adultBands,
    customMinAge: ageText(audience.customMinAge),
    customMaxAge: ageText(audience.customMaxAge),
    ageMeasuredOn: audience.ageMeasuredOn,
    ageCutoffDate: audience.ageCutoffDate ?? '',
    familyParticipation: audience.familyParticipation,
    ageExceptionsAllowed: audience.ageExceptionsAllowed,
  };
}

/** The blueprint's rules for the fields it shapes. */
export function rulesFor<K extends string>(
  fields: BlueprintFields | undefined,
  keys: readonly K[],
  source: string,
): Partial<Record<K, ProgramStudioFieldRule>> {
  const rules: Partial<Record<K, ProgramStudioFieldRule>> = {};
  for (const key of keys) {
    const kind = fields?.[key as keyof BlueprintFields]?.kind;
    if (kind === 'defaulted' || kind === 'locked')
      rules[key] = { kind, source };
  }
  return rules;
}

/** A blueprint answered the audience completely when nothing in it is open. */
export function answeredAudience(fields: BlueprintFields | undefined) {
  if (!fields) return false;
  const set = (key: keyof BlueprintFields) =>
    fields[key] !== undefined && fields[key]?.kind !== 'open';
  return (
    set('audience') &&
    (set('minorBands') || set('adultBands')) &&
    set('ageMeasuredOn') &&
    set('familyParticipation')
  );
}

const age = (text: string) => (text.trim() === '' ? null : Number(text));

/** The audience as the API takes it: only the chosen audiences' bands. */
export function audienceBody(draft: ProgramAudienceDraft) {
  const minors = draft.audience !== 'adults';
  const adults = draft.audience !== 'minors';
  return {
    audience: draft.audience,
    minorBasis: minors ? draft.minorBasis : null,
    minorBands: minors ? [...draft.minorBands] : [],
    adultBands: adults ? [...draft.adultBands] : [],
    customMinAge: age(draft.customMinAge),
    customMaxAge: draft.customMinAge.trim() ? age(draft.customMaxAge) : null,
    ageMeasuredOn: draft.ageMeasuredOn,
    ageCutoffDate:
      draft.ageMeasuredOn === 'cutoff_date' ? draft.ageCutoffDate : null,
    familyParticipation: draft.familyParticipation,
    ageExceptionsAllowed: draft.ageExceptionsAllowed,
  };
}

const wholeAge = /^\d{1,3}$/;

export function audienceErrors(draft: ProgramAudienceDraft) {
  const custom = draft.customMinAge.trim() !== '';
  const min = Number(draft.customMinAge);
  const max = Number(draft.customMaxAge);
  return formErrors<ProgramAudienceDraft>({
    audience: undefined,
    minorBasis: undefined,
    minorBands:
      draft.audience !== 'adults' && draft.minorBands.length === 0 && !custom
        ? 'Choose at least one grade or age band, or give an age range.'
        : undefined,
    adultBands:
      draft.audience !== 'minors' && draft.adultBands.length === 0 && !custom
        ? 'Choose at least one adult band, or give an age range.'
        : undefined,
    customMinAge:
      custom && (!wholeAge.test(draft.customMinAge.trim()) || min > 120)
        ? 'Enter an age in whole years.'
        : !custom && draft.customMaxAge.trim()
          ? 'Give the youngest age too.'
          : custom && draft.audience === 'adults' && min < 18
            ? 'Adults are 18 or older.'
            : undefined,
    customMaxAge:
      draft.customMaxAge.trim() &&
      (!wholeAge.test(draft.customMaxAge.trim()) || max > 120 || max < min)
        ? 'Enter an age no younger than the youngest age.'
        : custom && draft.audience === 'minors' && !draft.customMaxAge.trim()
          ? 'Give the oldest age, 17 or younger.'
          : custom && draft.audience === 'minors' && max > 17
            ? 'Children and teens are 17 or younger.'
            : undefined,
    ageMeasuredOn: undefined,
    ageCutoffDate:
      draft.ageMeasuredOn === 'cutoff_date' &&
      !/^\d{4}-\d{2}-\d{2}$/.test(draft.ageCutoffDate)
        ? 'Choose the cutoff date.'
        : undefined,
    familyParticipation: undefined,
    ageExceptionsAllowed: undefined,
  });
}

// The API takes up to two decimals; the database caps units at 1000 and
// contact hours at 10000.
const decimal = /^\d{1,6}(\.\d{1,2})?$/;
const within = (value: string, most: number) =>
  decimal.test(value.trim()) && Number(value) > 0 && Number(value) <= most;
export type CredentialField = Exclude<keyof ProgramCredentialDraft, 'type'>;

export function outcomesCheck(
  draft: ProgramOutcomesDraft,
  options: Options | undefined,
) {
  const types = options?.credentialTypes ?? [];
  const credentialErrors: Record<
    string,
    Partial<Record<CredentialField, string>>
  > = {};
  for (const item of draft.credentials) {
    const type = types.find((option) => option.key === item.type);
    if (!type) continue;
    const missing: Partial<Record<CredentialField, string>> = {};
    if (
      type.requiresIssuer &&
      !item.issuerOrganizationId &&
      !item.issuerName.trim()
    )
      missing.issuerName = 'Say who awards it.';
    if (type.requiresUnits && !item.unitType)
      missing.unitType = 'Choose a unit.';
    if (type.requiresUnits && !within(item.unitAmount, 1000))
      missing.unitAmount =
        'Enter the number of units, such as 0.5, up to 1000 with at most two decimals.';
    if (type.requiresContactHours && !within(item.contactHours, 10000))
      missing.contactHours =
        'Enter the contact hours, such as 15, up to 10000 with at most two decimals.';
    if (type.requiresCertifyingBody && !item.certifyingBody.trim())
      missing.certifyingBody = 'Name the certifying body.';
    if (type.requiresExamName && !item.examName.trim())
      missing.examName = 'Name the exam.';
    if (type.requiresCompletionRule && !item.completionRule.trim())
      missing.completionRule = 'Say what learners must complete.';
    if (Object.keys(missing).length) credentialErrors[item.type] = missing;
  }
  const kinds = (outcome: 'credit' | 'certificate') =>
    draft.credentials.filter(
      (item) =>
        types.find((option) => option.key === item.type)?.outcome === outcome,
    ).length;
  const errors = formErrors<ProgramOutcomesDraft>({
    isCredit:
      draft.isCredit === null
        ? 'Say whether the program awards credit.'
        : draft.isCredit && kinds('credit') === 0
          ? 'Choose at least one kind of credit.'
          : undefined,
    isCertificate:
      draft.isCertificate === null
        ? 'Say whether the program awards a certificate.'
        : draft.isCertificate && kinds('certificate') === 0
          ? 'Choose at least one kind of certificate.'
          : undefined,
    credentials: Object.keys(credentialErrors).length
      ? 'Some credentials need more details.'
      : undefined,
  });
  return { errors, credentialErrors };
}

const optionalText = (text: string) => text.trim() || null;

export function credentialBody(item: ProgramCredentialDraft) {
  const issuerOrganizationId = optionalText(item.issuerOrganizationId ?? '');
  return {
    type: item.type as Settings['outcomes']['credentials'][number]['type'],
    // A listed organization, or else an issuer named in words.
    issuerOrganizationId,
    issuerName: issuerOrganizationId ? null : optionalText(item.issuerName),
    unitType: (optionalText(item.unitType) ??
      null) as Settings['outcomes']['credentials'][number]['unitType'],
    unitAmount: optionalText(item.unitAmount),
    contactHours: optionalText(item.contactHours),
    certifyingBody: optionalText(item.certifyingBody),
    examName: optionalText(item.examName),
    completionRule: optionalText(item.completionRule),
  };
}

export function savedOutcomes(
  settings: Settings | null | undefined,
  fields: BlueprintFields | undefined,
): ProgramOutcomesDraft {
  const outcomes = settings?.outcomes;
  if (outcomes && outcomes.isCredit !== null) {
    return {
      isCredit: outcomes.isCredit,
      isCertificate: outcomes.isCertificate,
      credentials: outcomes.credentials.map((item) => ({
        type: item.type,
        issuerOrganizationId: item.issuerOrganizationId ?? '',
        issuerName: item.issuerName ?? '',
        unitType: item.unitType ?? '',
        unitAmount: item.unitAmount ?? '',
        contactHours: item.contactHours ?? '',
        certifyingBody: item.certifyingBody ?? '',
        examName: item.examName ?? '',
        completionRule: item.completionRule ?? '',
      })),
    };
  }
  // Not answered yet: start from what the blueprint suggests.
  return {
    isCredit: given(fields?.isCredit) ?? null,
    isCertificate: given(fields?.isCertificate) ?? null,
    credentials: (given(fields?.credentialTypes) ?? []).map((type) => ({
      type,
      issuerName: '',
      unitType: '',
      unitAmount: '',
      contactHours: '',
      certifyingBody: '',
      examName: '',
      completionRule: '',
    })),
  };
}

export const issuersPath = `${organizationPath}/program-issuers` as const;
export type Issuer =
  paths[typeof issuersPath]['get']['responses'][200]['content']['application/json']['items'][number];

/** The organization first, then the organizations it works with. */
export const issuerOptions = (items: readonly Issuer[] | undefined) =>
  (items ?? []).map((item) => ({
    value: item.organizationId,
    label: item.relationship === 'self' ? item.name : `${item.name} (partner)`,
  }));

export const blueprintCard = (blueprint: Blueprint) => ({
  id: blueprint.blueprintVersionId,
  title: blueprint.title,
  summary: blueprint.summary,
  owner: blueprint.owner === 'platform' ? 'Becomuna' : 'your organization',
});

// Rules (step 4): attendance, completion, eligibility beyond age and staffing.

type RulesBody = Settings['rules'];
type EligibilityField = keyof ProgramEligibilityRuleDraft;

export const rulesKeys = [
  'attendanceStyle',
  'minimumAttendancePercent',
  'minimumSeatHours',
  'assessmentRequired',
  'eligibility',
  'learnersPerAdult',
  'curriculumApprovalRequired',
] as const;

const numberText = (value: number | string | null | undefined) =>
  value === null || value === undefined ? '' : String(value);

/** The saved rules, or what the blueprint suggests before the step is answered. */
export function savedRules(
  settings: Settings | null | undefined,
  fields: BlueprintFields | undefined,
): ProgramRulesDraft {
  const rules = settings?.rules;
  if (rules && rules.attendanceStyle !== null) {
    return {
      attendanceStyle: rules.attendanceStyle,
      minimumAttendancePercent: numberText(rules.minimumAttendancePercent),
      minimumSeatHours: numberText(rules.minimumSeatHours),
      assessmentRequired: rules.assessmentRequired,
      eligibility: rules.eligibility.map((rule) => ({ ...rule })),
      learnersPerAdult: numberText(rules.learnersPerAdult),
      curriculumApprovalRequired: rules.curriculumApprovalRequired,
    };
  }
  return {
    attendanceStyle: given(fields?.attendanceStyle) ?? '',
    minimumAttendancePercent: numberText(
      given(fields?.minimumAttendancePercent),
    ),
    minimumSeatHours: numberText(given(fields?.minimumSeatHours)),
    assessmentRequired: given(fields?.assessmentRequired) ?? false,
    eligibility: (given(fields?.eligibility) ?? []).map((rule) => ({
      ...rule,
    })),
    learnersPerAdult: numberText(given(fields?.learnersPerAdult)),
    curriculumApprovalRequired:
      given(fields?.curriculumApprovalRequired) ?? false,
  };
}

const wholeNumber = /^\d{1,3}$/;

/** Checks the form runs before saving, with a message per condition. */
export function rulesCheck(draft: ProgramRulesDraft) {
  const eligibilityErrors: Record<
    number,
    Partial<Record<EligibilityField, string>>
  > = {};
  draft.eligibility.forEach((rule, index) => {
    const missing: Partial<Record<EligibilityField, string>> = {};
    if (!rule.kind) missing.kind = 'Choose what kind of condition it is.';
    if (!rule.description.trim())
      missing.description = 'Describe the condition.';
    if (!rule.verification) missing.verification = "Choose how it's checked.";
    if (Object.keys(missing).length) eligibilityErrors[index] = missing;
  });
  const percent = draft.minimumAttendancePercent.trim();
  const hours = draft.minimumSeatHours.trim();
  const ratio = draft.learnersPerAdult.trim();
  const errors = formErrors<ProgramRulesDraft>({
    attendanceStyle: draft.attendanceStyle
      ? undefined
      : 'Choose how attendance is taken.',
    minimumAttendancePercent:
      percent &&
      (!wholeNumber.test(percent) ||
        Number(percent) < 1 ||
        Number(percent) > 100)
        ? 'Enter a whole percent from 1 to 100.'
        : undefined,
    minimumSeatHours:
      hours && !within(hours, 10000)
        ? 'Enter the hours, such as 12.5, up to 10000 with at most two decimals.'
        : undefined,
    assessmentRequired: undefined,
    eligibility:
      draft.eligibility.length > 10
        ? 'Add at most 10 conditions.'
        : Object.keys(eligibilityErrors).length
          ? 'Some conditions need more details.'
          : undefined,
    learnersPerAdult:
      ratio &&
      (!wholeNumber.test(ratio) || Number(ratio) < 1 || Number(ratio) > 100)
        ? 'Enter a whole number from 1 to 100.'
        : undefined,
    curriculumApprovalRequired: undefined,
  });
  return { errors, eligibilityErrors };
}

/** The rules as the API takes them. */
export function rulesBody(draft: ProgramRulesDraft) {
  const whole = (text: string) => (text.trim() ? Number(text.trim()) : null);
  return {
    attendanceStyle: draft.attendanceStyle as NonNullable<
      RulesBody['attendanceStyle']
    >,
    minimumAttendancePercent: whole(draft.minimumAttendancePercent),
    minimumSeatHours: optionalText(draft.minimumSeatHours),
    assessmentRequired: draft.assessmentRequired,
    learnersPerAdult: whole(draft.learnersPerAdult),
    curriculumApprovalRequired: draft.curriculumApprovalRequired,
    eligibility: draft.eligibility.map((rule) => ({
      kind: rule.kind as RulesBody['eligibility'][number]['kind'],
      description: rule.description.trim(),
      verification:
        rule.verification as RulesBody['eligibility'][number]['verification'],
    })),
  };
}

export const eligibilityKindOptions = (options: Options | undefined) =>
  (options?.eligibilityKinds ?? []).map((item) => ({
    value: item.key,
    label: item.label,
  }));
export const verificationOptions = (options: Options | undefined) =>
  (options?.eligibilityVerifications ?? []).map((item) => ({
    value: item.key,
    label: item.label,
  }));

// Calendar (step 5): dates, the calendar followed, meetings, delivery and site.

export const calendarChoicesPath =
  `${organizationPath}/program-calendar-choices` as const;
export type CalendarChoices =
  paths[typeof calendarChoicesPath]['get']['responses'][200]['content']['application/json'];
type CalendarBody = Settings['calendar'];
type CalendarDateField = keyof ProgramCalendarDateDraft;

export const calendarKeys = [
  'startsOn',
  'endsOn',
  'ongoing',
  'reviewOn',
  'calendarSource',
  'academicYearId',
  'dates',
  'pattern',
  'daysOfWeek',
  'startTime',
  'endTime',
  'timezone',
  'deliveryMode',
  'onsiteDaysPerWeek',
  'onsiteSupervised',
  'siteId',
] as const;

/** Blueprint keys as the catalog names them, by the calendar answer they shape. */
const calendarBlueprintKeys: Partial<
  Record<(typeof calendarKeys)[number], keyof BlueprintFields>
> = {
  ongoing: 'end',
  endsOn: 'end',
  calendarSource: 'calendarSource',
  pattern: 'pattern',
  deliveryMode: 'delivery',
  onsiteSupervised: 'onsiteSupervised',
};

/** The blueprint's rules for the calendar answers it shapes. */
export function calendarRules(
  fields: BlueprintFields | undefined,
  source: string,
): Partial<Record<(typeof calendarKeys)[number], ProgramStudioFieldRule>> {
  const rules: Partial<
    Record<(typeof calendarKeys)[number], ProgramStudioFieldRule>
  > = {};
  for (const [answer, key] of Object.entries(calendarBlueprintKeys)) {
    const kind = fields?.[key]?.kind;
    if (kind === 'defaulted' || kind === 'locked')
      rules[answer as (typeof calendarKeys)[number]] = { kind, source };
  }
  return rules;
}

/** The saved calendar, or what the blueprint and the site suggest. */
export function savedCalendar(
  settings: Settings | null | undefined,
  fields: BlueprintFields | undefined,
  choices: CalendarChoices | undefined,
): ProgramCalendarDraft {
  const calendar = settings?.calendar;
  if (calendar && calendar.pattern !== null) {
    return {
      startsOn: calendar.startsOn ?? '',
      endsOn: calendar.endsOn ?? '',
      ongoing: calendar.ongoing,
      reviewOn: calendar.reviewOn ?? '',
      calendarSource: calendar.calendarSource ?? 'own',
      academicYearId: calendar.academicYearId ?? '',
      dates: calendar.dates.map((item) => ({
        kind: item.kind,
        name: item.name,
        startsOn: item.startsOn,
        endsOn: item.endsOn ?? '',
      })),
      pattern: calendar.pattern,
      daysOfWeek: [...calendar.daysOfWeek],
      startTime: calendar.startTime ?? '',
      endTime: calendar.endTime ?? '',
      timezone: calendar.timezone ?? '',
      deliveryMode: calendar.deliveryMode ?? '',
      onsiteDaysPerWeek: numberText(calendar.onsiteDaysPerWeek),
      onsiteSupervised: calendar.onsiteSupervised,
      siteId: calendar.siteId ?? '',
    };
  }
  const site = choices?.sites.length === 1 ? choices.sites[0] : undefined;
  const source = given(fields?.calendarSource);
  return {
    startsOn: '',
    endsOn: '',
    ongoing: given(fields?.end) === 'ongoing',
    reviewOn: '',
    // A blueprint that follows a school or district calendar starts on the
    // academic year choice; the person picks which year.
    calendarSource: source && source !== 'own' ? 'academic_year' : 'own',
    academicYearId: '',
    dates: [],
    pattern: given(fields?.pattern) ?? '',
    daysOfWeek: [],
    startTime: '',
    endTime: '',
    timezone: site?.timezone ?? '',
    deliveryMode: given(fields?.delivery) ?? '',
    onsiteDaysPerWeek: '',
    onsiteSupervised: given(fields?.onsiteSupervised) ?? false,
    siteId: site?.siteId ?? '',
  };
}

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Checks the form runs before saving, with a message per date row. */
export function calendarCheck(draft: ProgramCalendarDraft) {
  const dateErrors: Record<
    number,
    Partial<Record<CalendarDateField, string>>
  > = {};
  draft.dates.forEach((item, index) => {
    const missing: Partial<Record<CalendarDateField, string>> = {};
    if (!item.kind) missing.kind = 'Choose what kind of date it is.';
    if (!item.name.trim()) missing.name = 'Name the date.';
    if (!isoDate.test(item.startsOn)) missing.startsOn = 'Choose the date.';
    if (item.kind === 'term' && !item.endsOn)
      missing.endsOn = 'A term has an end date.';
    else if (item.endsOn && item.endsOn < item.startsOn)
      missing.endsOn = 'End on or after the start.';
    if (Object.keys(missing).length) dateErrors[index] = missing;
  });
  const meets = draft.pattern !== '' && draft.pattern !== 'self_paced';
  const onsite = draft.onsiteDaysPerWeek.trim();
  const errors = formErrors<ProgramCalendarDraft>({
    startsOn: isoDate.test(draft.startsOn)
      ? undefined
      : 'Choose the start date.',
    endsOn: draft.ongoing
      ? undefined
      : !isoDate.test(draft.endsOn)
        ? 'Choose the end date, or say the program has none.'
        : draft.endsOn < draft.startsOn
          ? 'End on or after the start date.'
          : undefined,
    ongoing: undefined,
    reviewOn: !draft.ongoing
      ? undefined
      : !isoDate.test(draft.reviewOn)
        ? 'Choose when the program is reviewed.'
        : draft.reviewOn < draft.startsOn
          ? 'Review on or after the start date.'
          : undefined,
    calendarSource: undefined,
    academicYearId:
      draft.calendarSource === 'academic_year' && !draft.academicYearId
        ? 'Choose the academic year.'
        : undefined,
    dates:
      draft.dates.length > 60
        ? 'Add at most 60 dates.'
        : Object.keys(dateErrors).length
          ? 'Some dates need more details.'
          : undefined,
    pattern: draft.pattern ? undefined : 'Choose when learners meet.',
    daysOfWeek:
      draft.pattern === 'weekly' && draft.daysOfWeek.length === 0
        ? 'Choose at least one day.'
        : undefined,
    startTime:
      meets && !clock.test(draft.startTime)
        ? 'Choose the start time.'
        : undefined,
    endTime:
      meets && !clock.test(draft.endTime)
        ? 'Choose the end time.'
        : meets && draft.endTime <= draft.startTime
          ? 'End after the start time.'
          : undefined,
    timezone: draft.timezone ? undefined : 'Choose the time zone.',
    deliveryMode: draft.deliveryMode
      ? undefined
      : 'Choose how it is delivered.',
    onsiteDaysPerWeek:
      draft.deliveryMode === 'blended' && !/^[1-7]$/.test(onsite)
        ? 'Enter 1 to 7 days.'
        : undefined,
    onsiteSupervised: undefined,
    siteId: draft.siteId ? undefined : 'Choose the site.',
  });
  return { errors, dateErrors };
}

/** The calendar as the API takes it: only what the pattern and delivery use. */
export function calendarBody(draft: ProgramCalendarDraft) {
  const meets = draft.pattern !== 'self_paced';
  return {
    startsOn: draft.startsOn,
    endsOn: draft.ongoing ? null : draft.endsOn || null,
    ongoing: draft.ongoing,
    reviewOn: draft.ongoing ? draft.reviewOn || null : null,
    calendarSource: draft.calendarSource,
    academicYearId:
      draft.calendarSource === 'academic_year'
        ? draft.academicYearId || null
        : null,
    dates: draft.dates.map((item) => ({
      kind: item.kind as CalendarBody['dates'][number]['kind'],
      name: item.name.trim(),
      startsOn: item.startsOn,
      endsOn: item.endsOn || null,
    })),
    pattern: draft.pattern as NonNullable<CalendarBody['pattern']>,
    daysOfWeek: (draft.pattern === 'weekly'
      ? [...draft.daysOfWeek]
      : []) as CalendarBody['daysOfWeek'],
    startTime: meets ? draft.startTime || null : null,
    endTime: meets ? draft.endTime || null : null,
    timezone: draft.timezone,
    deliveryMode: draft.deliveryMode as NonNullable<
      CalendarBody['deliveryMode']
    >,
    onsiteDaysPerWeek:
      draft.deliveryMode === 'blended' && draft.onsiteDaysPerWeek.trim()
        ? Number(draft.onsiteDaysPerWeek)
        : null,
    onsiteSupervised: draft.onsiteSupervised,
    siteId: draft.siteId,
  };
}

const weekdayLabels: Record<string, string> = {
  monday: 'Monday',
  tuesday: 'Tuesday',
  wednesday: 'Wednesday',
  thursday: 'Thursday',
  friday: 'Friday',
  saturday: 'Saturday',
  sunday: 'Sunday',
};

const keyed = (items: readonly { key: string; label: string }[] | undefined) =>
  (items ?? []).map((item) => ({ value: item.key, label: item.label }));
const described = (
  items:
    readonly { key: string; label: string; description: string }[] | undefined,
) =>
  (items ?? []).map((item) => ({
    value: item.key,
    label: item.label,
    description: item.description,
  }));
const longDate = (text: string) =>
  new Date(`${text}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

export function calendarOptions(
  options: Options | undefined,
  choices: CalendarChoices | undefined,
) {
  return {
    dateKinds: keyed(options?.calendarDateKinds),
    patterns: keyed(options?.meetingPatterns),
    weekdays: (options?.weekdays ?? []).map((value) => ({
      value,
      label: weekdayLabels[value] ?? value,
    })),
    deliveryModes: keyed(options?.deliveryModes),
    sites: (choices?.sites ?? []).map((site) => ({
      value: site.siteId,
      label: site.kind === 'virtual' ? `${site.name} (online)` : site.name,
    })),
    academicYears: (choices?.academicYears ?? []).map((year) => ({
      value: year.academicYearId,
      label: `${year.name}, ${year.operationName} (${longDate(year.startsOn)} to ${longDate(year.endsOn)})`,
    })),
    timezones: (choices?.timezones ?? []).map((zone) => ({
      value: zone,
      label: zone.replace(/_/g, ' '),
    })),
  };
}

// Admission (step 6): how learners get a place and when registration opens.

type AdmissionBody = Settings['admission'];
type WindowField = keyof ProgramRegistrationWindowDraft;
export const admissionKeys = [
  'admission',
  'commitment',
  'capacity',
  'waitlist',
  'familyEnrollment',
  'registrationWindows',
] as const;

export function savedAdmission(
  settings: Settings | null | undefined,
  fields: BlueprintFields | undefined,
): ProgramAdmissionDraft {
  const saved = settings?.admission;
  if (saved && saved.admission !== null) {
    return {
      admission: saved.admission,
      commitment: saved.commitment ?? '',
      capacity: numberText(saved.capacity),
      waitlist: saved.waitlist,
      familyEnrollment: saved.familyEnrollment,
      registrationWindows: saved.registrationWindows.map((window) => ({
        label: window.label,
        opensOn: window.opensOn,
        closesOn: window.closesOn,
        lateUntil: window.lateUntil ?? '',
      })),
    };
  }
  return {
    admission: given(fields?.admission) ?? '',
    commitment: given(fields?.commitment) ?? '',
    capacity: '',
    waitlist: given(fields?.waitlist) ?? false,
    familyEnrollment: given(fields?.familyEnrollment) ?? false,
    registrationWindows: [],
  };
}

export function admissionCheck(draft: ProgramAdmissionDraft) {
  const windowErrors: Record<number, Partial<Record<WindowField, string>>> = {};
  draft.registrationWindows.forEach((window, index) => {
    const missing: Partial<Record<WindowField, string>> = {};
    if (!window.label.trim()) missing.label = 'Name the window.';
    if (!isoDate.test(window.opensOn))
      missing.opensOn = 'Choose when it opens.';
    if (!isoDate.test(window.closesOn))
      missing.closesOn = 'Choose when it closes.';
    else if (window.closesOn < window.opensOn)
      missing.closesOn = 'Close on or after it opens.';
    if (window.lateUntil && window.lateUntil <= window.closesOn)
      missing.lateUntil = 'Late registration ends after it closes.';
    if (Object.keys(missing).length) windowErrors[index] = missing;
  });
  const capacity = draft.capacity.trim();
  const errors = formErrors<ProgramAdmissionDraft>({
    admission: draft.admission
      ? undefined
      : 'Choose how learners are admitted.',
    commitment: draft.commitment ? undefined : 'Choose the commitment.',
    capacity:
      capacity &&
      (!/^\d{1,5}$/.test(capacity) ||
        Number(capacity) < 1 ||
        Number(capacity) > 10000)
        ? 'Enter a whole number from 1 to 10000.'
        : undefined,
    waitlist:
      draft.waitlist && !capacity ? 'A waitlist needs a capacity.' : undefined,
    familyEnrollment: undefined,
    registrationWindows:
      draft.registrationWindows.length > 10
        ? 'Add at most 10 registration windows.'
        : Object.keys(windowErrors).length
          ? 'Some registration windows need more details.'
          : undefined,
  });
  return { errors, windowErrors };
}

export function admissionBody(draft: ProgramAdmissionDraft) {
  const capacity = draft.capacity.trim();
  return {
    admission: draft.admission as NonNullable<AdmissionBody['admission']>,
    commitment: draft.commitment as NonNullable<AdmissionBody['commitment']>,
    capacity: capacity ? Number(capacity) : null,
    waitlist: capacity ? draft.waitlist : false,
    familyEnrollment: draft.familyEnrollment,
    registrationWindows: draft.registrationWindows.map((window) => ({
      label: window.label.trim(),
      opensOn: window.opensOn,
      closesOn: window.closesOn,
      lateUntil: window.lateUntil || null,
    })),
  };
}

export const admissionOptions = (options: Options | undefined) => ({
  admissions: described(options?.admissions),
  commitments: keyed(options?.commitments),
});

// Pricing (step 7): what families pay, refunds and funding.

type PricingBody = Settings['pricing'];
export const pricingKeys = [
  'priceModel',
  'amount',
  'currency',
  'billingInterval',
  'refundPolicy',
  'refundTerms',
  'fundingSources',
] as const;
const pricedModels = ['tuition', 'per_session', 'subscription'];

export function savedPricing(
  settings: Settings | null | undefined,
  fields: BlueprintFields | undefined,
): ProgramPricingDraft {
  const saved = settings?.pricing;
  if (saved && saved.priceModel !== null) {
    return {
      priceModel: saved.priceModel,
      amount: saved.amount ?? '',
      currency: saved.currency ?? 'USD',
      billingInterval: saved.billingInterval ?? '',
      refundPolicy: saved.refundPolicy ?? '',
      refundTerms: saved.refundTerms ?? '',
      fundingSources: [...saved.fundingSources],
    };
  }
  return {
    priceModel: given(fields?.priceModel) ?? '',
    amount: '',
    currency: 'USD',
    billingInterval: '',
    refundPolicy: given(fields?.refundPolicy) ?? '',
    refundTerms: '',
    fundingSources: [...(given(fields?.fundingSources) ?? [])],
  };
}

const money = /^\d{1,7}(\.\d{1,2})?$/;

export function pricingCheck(draft: ProgramPricingDraft) {
  const priced = pricedModels.includes(draft.priceModel);
  const amount = draft.amount.trim();
  return formErrors<ProgramPricingDraft>({
    priceModel: draft.priceModel ? undefined : 'Choose how families pay.',
    amount:
      priced &&
      (!money.test(amount) || !(Number(amount) > 0) || Number(amount) > 1000000)
        ? 'Enter the price, such as 450 or 12.50.'
        : undefined,
    currency: priced && !draft.currency ? 'Choose the currency.' : undefined,
    billingInterval:
      draft.priceModel === 'subscription' && !draft.billingInterval
        ? 'Choose how often it is billed.'
        : undefined,
    refundPolicy:
      draft.priceModel && draft.priceModel !== 'free' && !draft.refundPolicy
        ? 'Choose the refund policy.'
        : undefined,
    refundTerms:
      draft.refundPolicy === 'custom' && !draft.refundTerms.trim()
        ? 'Write the refund terms.'
        : draft.refundTerms.length > 1000
          ? 'Keep the terms to 1000 characters.'
          : undefined,
    fundingSources: undefined,
  });
}

export function pricingBody(draft: ProgramPricingDraft) {
  const priced = pricedModels.includes(draft.priceModel);
  const free = draft.priceModel === 'free';
  return {
    priceModel: draft.priceModel as NonNullable<PricingBody['priceModel']>,
    amount: priced ? draft.amount.trim() || null : null,
    currency: priced ? draft.currency || null : null,
    billingInterval: (draft.priceModel === 'subscription'
      ? draft.billingInterval || null
      : null) as PricingBody['billingInterval'],
    refundPolicy: (free
      ? null
      : draft.refundPolicy || null) as PricingBody['refundPolicy'],
    refundTerms: free ? null : draft.refundTerms.trim() || null,
    fundingSources: [
      ...new Set(draft.fundingSources),
    ] as PricingBody['fundingSources'],
  };
}

export const pricingOptions = (options: Options | undefined) => ({
  priceModels: described(options?.priceModels),
  currencies: (options?.currencies ?? []).map((value) => ({
    value,
    label: value,
  })),
  billingIntervals: keyed(options?.billingIntervals),
  refundPolicies: keyed(options?.refundPolicies),
  fundingSources: described(options?.fundingSources),
});

export const credentialOptions = (options: Options | undefined) =>
  options?.credentialTypes ?? [];
export const unitOptions = (options: Options | undefined) =>
  (options?.unitTypes ?? []).map((value) => ({
    value,
    label: unitLabels[value] ?? value,
  }));

// Website (step 8): the page's own words; facts come from the answers.

export function savedPage(
  settings: Settings | null | undefined,
  configuration: Pick<Configuration, 'title' | 'description'> | undefined,
): ProgramWebsiteDraft {
  const page = settings?.page;
  if (page?.headline != null) {
    return {
      headline: page.headline,
      summary: page.summary ?? '',
      highlights: [...page.highlights],
      sections: page.sections.map((item) => ({ ...item })),
      questions: page.questions.map((item) => ({ ...item })),
    };
  }
  // A new page starts from the program's name and description.
  return {
    headline: configuration?.title ?? '',
    summary: configuration?.description ?? '',
    highlights: [],
    sections: [],
    questions: [],
  };
}

export function pageCheck(draft: ProgramWebsiteDraft) {
  const sectionErrors: Record<
    number,
    Partial<Record<keyof ProgramWebsiteSectionDraft, string>>
  > = {};
  draft.sections.forEach((item, index) => {
    const missing: Partial<Record<keyof ProgramWebsiteSectionDraft, string>> =
      {};
    if (!item.heading.trim()) missing.heading = 'Write the heading.';
    else if (item.heading.trim().length > 120)
      missing.heading = 'Use 120 characters or fewer.';
    if (!item.body.trim()) missing.body = 'Write the text.';
    else if (item.body.trim().length > 4000)
      missing.body = 'Use 4000 characters or fewer.';
    if (Object.keys(missing).length) sectionErrors[index] = missing;
  });
  const questionErrors: Record<
    number,
    Partial<Record<keyof ProgramWebsiteQuestionDraft, string>>
  > = {};
  draft.questions.forEach((item, index) => {
    const missing: Partial<Record<keyof ProgramWebsiteQuestionDraft, string>> =
      {};
    if (!item.question.trim()) missing.question = 'Write the question.';
    else if (item.question.trim().length > 200)
      missing.question = 'Use 200 characters or fewer.';
    if (!item.answer.trim()) missing.answer = 'Write the answer.';
    else if (item.answer.trim().length > 2000)
      missing.answer = 'Use 2000 characters or fewer.';
    if (Object.keys(missing).length) questionErrors[index] = missing;
  });
  const headline = draft.headline.trim();
  const summary = draft.summary.trim();
  const errors = formErrors<ProgramWebsiteDraft>({
    headline: !headline
      ? 'Write the headline.'
      : headline.length > 120
        ? 'Use 120 characters or fewer.'
        : undefined,
    summary: !summary
      ? 'Write a summary families see first.'
      : summary.length > 400
        ? 'Use 400 characters or fewer.'
        : undefined,
    highlights:
      draft.highlights.length > 6
        ? 'Add at most 6 highlights.'
        : draft.highlights.some(
              (item) => !item.trim() || item.trim().length > 120,
            )
          ? 'Write each highlight in 120 characters or fewer, or remove it.'
          : undefined,
    sections:
      draft.sections.length > 8
        ? 'Add at most 8 sections.'
        : Object.keys(sectionErrors).length
          ? 'Some sections need more details.'
          : undefined,
    questions:
      draft.questions.length > 12
        ? 'Add at most 12 questions.'
        : Object.keys(questionErrors).length
          ? 'Some questions need an answer.'
          : undefined,
  });
  return { errors, sectionErrors, questionErrors };
}

export function pageBody(draft: ProgramWebsiteDraft) {
  return {
    headline: draft.headline.trim(),
    summary: draft.summary.trim(),
    highlights: draft.highlights.map((item) => item.trim()),
    sections: draft.sections.map((item) => ({
      heading: item.heading.trim(),
      body: item.body.trim(),
    })),
    questions: draft.questions.map((item) => ({
      question: item.question.trim(),
      answer: item.answer.trim(),
    })),
  };
}

const labelOf = (
  items: readonly { key: string; label: string }[] | undefined,
  key: string | null | undefined,
) => items?.find((item) => item.key === key)?.label ?? key ?? '';

const clockText = (value: string | null) => {
  if (!value) return '';
  const [hour = 0, minute = 0] = value.split(':').map(Number);
  return new Date(Date.UTC(2000, 0, 1, hour, minute)).toLocaleTimeString(
    'en-US',
    { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' },
  );
};

/** What the other steps answered, as the page and the review show it. */
export function programFacts(
  settings: Settings | null | undefined,
  options: Options | undefined,
  choices: CalendarChoices | undefined,
): ProgramStudioWebsiteFact[] {
  if (!settings) return [];
  const facts: ProgramStudioWebsiteFact[] = [];
  const add = (step: string, label: string, value: string) => {
    if (value) facts.push({ step, label, value });
  };
  const { audience, outcomes, rules, calendar, admission, pricing } = settings;
  add(
    'audience',
    'Ages',
    audience.maxAge == null
      ? `${audience.minAge} and up`
      : `${audience.minAge} to ${audience.maxAge}`,
  );
  add(
    'outcomes',
    'Learners earn',
    [
      outcomes.isCredit ? 'Credit' : '',
      outcomes.isCertificate ? 'A certificate' : '',
    ]
      .filter(Boolean)
      .join(' and ') || (outcomes.isCredit === false ? 'No credit' : ''),
  );
  add(
    'rules',
    'Attendance',
    rules.attendanceStyle === 'per_session'
      ? 'Taken each session'
      : rules.attendanceStyle === 'daily_sign_in_out'
        ? 'Daily sign in and out'
        : '',
  );
  if (calendar.startsOn)
    add(
      'calendar',
      'Dates',
      calendar.ongoing
        ? `From ${longDate(calendar.startsOn)}, ongoing`
        : calendar.endsOn
          ? `${longDate(calendar.startsOn)} to ${longDate(calendar.endsOn)}`
          : longDate(calendar.startsOn),
    );
  const days = calendar.daysOfWeek
    .map((day) => weekdayLabels[day] ?? day)
    .join(', ');
  const times =
    calendar.startTime && calendar.endTime
      ? `${clockText(calendar.startTime)} to ${clockText(calendar.endTime)}`
      : '';
  add(
    'calendar',
    'Schedule',
    calendar.pattern === 'weekly'
      ? [days, times].filter(Boolean).join(', ')
      : [labelOf(options?.meetingPatterns, calendar.pattern), times]
          .filter(Boolean)
          .join(', '),
  );
  add(
    'calendar',
    'Delivery',
    labelOf(options?.deliveryModes, calendar.deliveryMode),
  );
  add(
    'calendar',
    'Where',
    choices?.sites.find((site) => site.siteId === calendar.siteId)?.name ?? '',
  );
  add(
    'admission',
    'Admission',
    labelOf(options?.admissions, admission.admission),
  );
  if (admission.capacity != null)
    add(
      'admission',
      'Places',
      `${admission.capacity} learners${admission.waitlist ? ', then a waitlist' : ''}`,
    );
  const per =
    pricing.priceModel === 'per_session'
      ? ' per session'
      : pricing.priceModel === 'subscription'
        ? pricing.billingInterval === 'year'
          ? ' a year'
          : ' a month'
        : '';
  add(
    'pricing',
    'Price',
    pricing.amount && pricing.currency
      ? `${new Intl.NumberFormat('en-US', { style: 'currency', currency: pricing.currency }).format(Number(pricing.amount))}${per}`
      : labelOf(options?.priceModels, pricing.priceModel),
  );
  if (pricing.fundingSources.length)
    add(
      'pricing',
      'Families can pay with',
      pricing.fundingSources
        .map((key) => labelOf(options?.fundingSources, key))
        .join(', '),
    );
  return facts;
}

// Review (step 9): every answer, what follows from them, confirmation.

export const reviewPath =
  `${organizationPath}/program-versions/{programVersionId}/review` as const;
export type Review =
  paths[typeof reviewPath]['get']['responses'][200]['content']['application/json'];

/** Each finished step's answers, in studio order. */
export function reviewSections(
  steps: readonly (readonly [string, string, string])[],
  complete: readonly string[],
  facts: readonly ProgramStudioWebsiteFact[],
  settings: Settings | null | undefined,
): ProgramStudioReviewSection[] {
  return steps
    .filter(([id]) => !['start', 'review', 'publish'].includes(id))
    .map(([id, title]) => ({
      step: id,
      title,
      complete: complete.includes(id),
      answers:
        id === 'website'
          ? settings?.page.headline
            ? [{ label: 'Headline', value: settings.page.headline }]
            : []
          : facts
              .filter((fact) => fact.step === id)
              .map(({ label, value }) => ({ label, value })),
    }));
}

export const obligations = (
  items: Review['organization'] | undefined,
): ProgramStudioObligation[] =>
  (items ?? []).map((item) => ({
    id: item.id,
    label: item.label,
    reason: item.reason,
    state: item.state,
    ...(item.source ? { source: item.source } : {}),
  }));

export function savedReview(
  settings: Settings | null | undefined,
): ProgramReviewDraft {
  return {
    jurisdictionId: settings?.review.jurisdictionId ?? '',
    confirmed: false,
  };
}

export function reviewCheck(
  draft: ProgramReviewDraft,
  unfinished: readonly string[],
) {
  return formErrors<ProgramReviewDraft>({
    jurisdictionId: undefined,
    confirmed: unfinished.length
      ? `Finish ${unfinished.join(', ')} first.`
      : draft.confirmed
        ? undefined
        : 'Confirm you have reviewed the answers and what follows from them.',
  });
}
