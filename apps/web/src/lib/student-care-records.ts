import type { StatusTone } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';

type Json<T extends { content: { 'application/json': unknown } }> =
  T['content']['application/json'];
type Get<P extends keyof paths> = paths[P] extends {
  get: {
    responses: {
      200: infer R extends { content: { 'application/json': unknown } };
    };
  };
}
  ? Json<R>
  : never;

export type IncidentSummary =
  Get<'/api/v1/behavior-incidents'>['items'][number];
export type Incident = Get<'/api/v1/behavior-incidents/{incidentId}'>;
export type IncidentEntry = Incident['entries'][number];
export type HealthStudent =
  Get<'/api/v1/student-health/students'>['items'][number];
export type HealthRecord = Omit<
  Get<'/api/v1/me/student-health'>['items'][number],
  'operationId' | 'operationName'
>;
export type HealthAlert = HealthRecord['alerts'][number];
export type Immunization = HealthRecord['immunizations'][number];
export type Medication = HealthRecord['medications'][number];
export type Dose = Medication['doses'][number];
export type ImmunizationRequirement =
  Get<'/api/v1/student-health/immunization-requirements'>['items'][number];
export type HealthView = 'missing' | 'due' | 'alerts' | 'medication' | 'all';

export const behaviorPath = '/student-services?section=behavior';
export const healthRecordsPath = '/student-services?section=health';

export const incidentCategories: Record<Incident['category'], string> = {
  disruption: 'Disruption',
  disrespect: 'Disrespect',
  bullying: 'Bullying or harassment',
  fighting: 'Fighting or hurting someone',
  property: 'Damage or theft',
  substance: 'Tobacco, alcohol or drugs',
  weapon: 'Weapon',
  technology: 'Misuse of technology',
  attendance: 'Skipping class',
  other: 'Something else',
};

export const incidentActions: Record<
  NonNullable<IncidentEntry['action']>,
  string
> = {
  conversation: 'Talked with the student',
  warning: 'Warning',
  restorative: 'Restorative meeting',
  loss_of_privilege: 'Loss of a privilege',
  detention: 'Detention',
  in_school_suspension: 'In-school suspension',
  out_of_school_suspension: 'Out-of-school suspension',
  expulsion: 'Expulsion',
  referral: 'Referred for support',
  none: 'No further action',
  other: 'Something else',
};

export const alertKinds: Record<HealthAlert['kind'], string> = {
  allergy: 'Allergy',
  condition: 'Condition',
  other: 'Other',
};

export const exemptions: Record<
  NonNullable<Immunization['exemption']>,
  string
> = {
  medical: 'Medical',
  religious: 'Religious',
  personal: 'Personal belief',
};

export const doseOutcomes: Record<Dose['outcome'], string> = {
  given: 'Given',
  refused: 'Refused',
  missed: 'Missed',
};

export const healthViews: Record<HealthView, string> = {
  missing: 'Missing an immunization',
  due: 'Immunization due later',
  alerts: 'With an allergy or condition',
  medication: 'With medicine at school',
  all: 'Everyone enrolled',
};

export const immunizationStatus: Record<
  Immunization['status'],
  { label: string; tone: StatusTone }
> = {
  met: { label: 'Complete', tone: 'success' },
  exempt: { label: 'Exempt', tone: 'info' },
  due: { label: 'Due', tone: 'attention' },
  missing: { label: 'Missing', tone: 'danger' },
};

export const medicationState: Record<
  Medication['state'],
  { label: string; tone: StatusTone }
> = {
  current: { label: 'Current', tone: 'success' },
  upcoming: { label: 'Not started', tone: 'info' },
  expired: { label: 'Permission ended', tone: 'neutral' },
  stopped: { label: 'Stopped', tone: 'neutral' },
};

/** Grades as the server counts them, youngest first. */
export const gradeNumbers = [
  { value: '-1', label: 'Pre-kindergarten' },
  { value: '0', label: 'Kindergarten' },
  ...Array.from({ length: 12 }, (_, index) => ({
    value: String(index + 1),
    label: `Grade ${index + 1}`,
  })),
];
const gradeLabel = (grade: number) =>
  gradeNumbers.find((item) => item.value === String(grade))?.label ?? '';

/** Which grades a requirement is for, in words. */
export function requirementGrades({
  fromGrade,
  toGrade,
}: Pick<ImmunizationRequirement, 'fromGrade' | 'toGrade'>): string {
  if (fromGrade === null && toGrade === null) return 'Every grade';
  if (toGrade === null) return `${gradeLabel(fromGrade ?? -1)} and up`;
  if (fromGrade === null) return `Up to ${gradeLabel(toGrade)}`;
  return fromGrade === toGrade
    ? gradeLabel(fromGrade)
    : `${gradeLabel(fromGrade)} to ${gradeLabel(toGrade)}`;
}

/**
 * Dose dates typed one per line, or why they cannot be read. A date is year,
 * month, day, so nobody has to guess which number is the month.
 */
export function readDoseDates(value: string): {
  dates: string[];
  problem?: string;
} {
  const dates = value
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const real = (date: string) => {
    const at = new Date(`${date}T00:00:00Z`);
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      !Number.isNaN(at.getTime()) &&
      at.toISOString().startsWith(date)
    );
  };
  const wrong = dates.find((date) => !real(date));
  if (wrong)
    return {
      dates: [],
      problem: `Write ${wrong} as year-month-day, such as 2024-08-15.`,
    };
  if (new Set(dates).size !== dates.length)
    return { dates: [], problem: 'The same date is there twice.' };
  return dates.length > 10
    ? { dates: [], problem: 'Enter at most 10 doses.' }
    : { dates };
}

/** A moment as a date and time field shows it, where the person is. */
export function localMoment(at: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** The moment a date and time field holds; an error the form shows if none. */
export function momentOf(value: string): string {
  const at = new Date(value);
  if (!value || Number.isNaN(at.getTime()))
    throw new Error('Enter the date and time.');
  return at.toISOString();
}
