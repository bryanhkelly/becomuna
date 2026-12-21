import type {
  ProgramAudienceDraft,
  ProgramCredentialDraft,
  ProgramEligibilityRuleDraft,
  ProgramOutcomesDraft,
  ProgramRulesDraft,
  ProgramStudioFieldRule,
} from '@becomuna/brentwood';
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

export const credentialOptions = (options: Options | undefined) =>
  options?.credentialTypes ?? [];
export const unitOptions = (options: Options | undefined) =>
  (options?.unitTypes ?? []).map((value) => ({
    value,
    label: unitLabels[value] ?? value,
  }));
