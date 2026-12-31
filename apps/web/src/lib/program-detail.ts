import { formatDate } from './format.js';

/** The program read of `getOrganizationProgram`, as the page uses it. */
export interface ProgramDetail {
  status: string;
  latestVersion: { description: string } | null;
  offerings: readonly { offeringId: string }[];
  classes: readonly ProgramClass[];
  measures: {
    seats: { enrolled: number; capacity: number } | null;
    weeklyEnrollments: readonly { weekStart: string; count: number }[];
    completion: { completed: number; ended: number } | null;
    attendance: { attended: number; recorded: number } | null;
  };
}

export interface ProgramClass {
  classId: string;
  title: string;
  state: string;
  deliveryMode: string;
  capacity: number | null;
  startsAt: string | null;
  endsAt: string | null;
  siteNames: readonly string[];
  enrolled: number;
}

const DAY = 86_400_000;

export const deliveryLabels: Record<string, string> = {
  onsite: 'In person',
  online_live: 'Online, live',
  self_paced: 'Self-paced',
  blended: 'Blended',
  facilitated: 'Facilitated',
};

const classStates = {
  planned: { label: 'Scheduled', tone: 'neutral' },
  active: { label: 'Running', tone: 'success' },
  completed: { label: 'Completed', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'attention' },
} as const;

const programStates = {
  draft: { label: 'Draft', tone: 'neutral' },
  active: { label: 'Active', tone: 'success' },
  retired: { label: 'Retired', tone: 'attention' },
} as const;

/** The header status of a program lifecycle state. */
export function programRecordStatus(status: string) {
  return (
    programStates[status as keyof typeof programStates] ?? {
      label: status,
      tone: 'neutral' as const,
    }
  );
}

/** The status shown for a Class. */
export function classStatus(state: string) {
  return (
    classStates[state as keyof typeof classStates] ?? {
      label: state,
      tone: 'neutral' as const,
    }
  );
}

/** When a Class runs, as one line. */
export function classSchedule(item: ProgramClass) {
  if (!item.startsAt && !item.endsAt) return 'Not scheduled';
  const start = formatDate(item.startsAt, { empty: 'Open start' });
  const end = formatDate(item.endsAt, { empty: 'no end date' });
  return start + ' – ' + end;
}

/** Where a Class meets: its sites, or how it is delivered. */
export function classLocation(item: ProgramClass) {
  if (item.siteNames.length > 0) return item.siteNames.join(', ');
  return deliveryLabels[item.deliveryMode] ?? item.deliveryMode;
}

/** How full a Class is; a Class without a capacity shows its count alone. */
export function classEnrollment(item: ProgramClass) {
  return item.capacity === null
    ? item.enrolled + ' enrolled'
    : item.enrolled + ' of ' + item.capacity;
}

/** A whole percentage of a part over a positive whole, or null. */
export function percent(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

/**
 * Conditions that need action. A scheduled Class that starts within four
 * weeks and is less than half full needs promotion; a program with no
 * Classes has nothing to enroll in.
 */
export function programAttention(
  program: ProgramDetail,
  now = Date.now(),
): { id: string; title: string; detail: string }[] {
  const items: { id: string; title: string; detail: string }[] = [];
  for (const item of program.classes) {
    if (item.state !== 'planned' || !item.capacity || !item.startsAt) continue;
    const starts = Date.parse(item.startsAt);
    if (Number.isNaN(starts) || starts < now || starts - now > 28 * DAY)
      continue;
    if (item.enrolled * 2 >= item.capacity) continue;
    items.push({
      id: 'low-enrollment-' + item.classId,
      title: `${item.title} is ${item.enrolled} of ${item.capacity} full`,
      detail: 'It starts ' + formatDate(item.startsAt) + '.',
    });
  }
  if (program.status === 'active' && program.classes.length === 0) {
    items.push({
      id: 'no-classes',
      title: 'No Classes',
      detail: 'Learners have nothing to enroll in until a Class is placed.',
    });
  }
  return items;
}

/** What a draft program still needs before it can run. */
export function programReadiness(program: ProgramDetail) {
  if (program.status !== 'draft') return undefined;
  const ready = (value: boolean): 'ready' | 'blocked' =>
    value ? 'ready' : 'blocked';
  return {
    title: 'Before you publish',
    description: "Learners can't see this program until it is published.",
    items: [
      {
        id: 'description',
        label: 'Description',
        state: ready(Boolean(program.latestVersion?.description.trim())),
      },
      {
        id: 'offering',
        label: 'At least one offering',
        state: ready(program.offerings.length > 0),
      },
      {
        id: 'class',
        label: 'At least one Class',
        state:
          program.classes.length > 0
            ? ('ready' as const)
            : ('pending' as const),
      },
    ],
  };
}

export interface OfferingVersionRow {
  offeringId: string;
  offeringVersionId: string;
}

export interface DeploymentRow {
  id: string;
  name: string;
  offeringVersionId: string;
}

/** Deployments of each offering, whichever version of it they run. */
export function deploymentsByOffering<T extends DeploymentRow>(
  versions: readonly OfferingVersionRow[],
  deployments: readonly T[],
): ReadonlyMap<string, readonly T[]> {
  const offeringOf = new Map(
    versions.map((item) => [item.offeringVersionId, item.offeringId]),
  );
  const grouped = new Map<string, T[]>();
  for (const deployment of deployments) {
    const offeringId = offeringOf.get(deployment.offeringVersionId);
    if (!offeringId) continue;
    grouped.set(offeringId, [...(grouped.get(offeringId) ?? []), deployment]);
  }
  return grouped;
}
