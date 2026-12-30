import type { paths } from '@becomuna/sdk';
import { enrollmentQueuePath } from './enrollment-queues.js';
import { familyPath } from './family.js';
import { formatDate, formatDateTime } from './format.js';
import type { HomeTask } from './home-tasks.js';
import { recordPath } from './record-routes.js';
import { officeStatus } from './school-office.js';
import { launchStudioHref, siteSettingsHref } from './site-paths.js';

export type WorkPage =
  paths['/api/v1/me/work-items']['get']['responses'][200]['content']['application/json'];
export type WorkItem = WorkPage['items'][number];
export type WorkKind = WorkItem['kind'];
export type WorkUrgency = WorkItem['urgency'];
export type WorkCounts = Pick<WorkPage, 'counts' | 'kinds'>;

/** How one item reads, and where it is done. */
type WorkView = Pick<
  HomeTask,
  'title' | 'description' | 'dueLabel' | 'status' | 'tone' | 'href'
>;

interface WorkKindView {
  title: string;
  /** How a count of these reads: one, then several. */
  noun: readonly [string, string];
  action: string;
  view: (item: WorkItem) => WorkView;
}

const id = (item: WorkItem) => encodeURIComponent(item.recordId ?? '');
const joined = (...parts: (string | null | false | undefined)[]) =>
  parts.filter(Boolean).join(' · ');

/** The words for a date, when there is one. */
function dated(label: string, value: string | null, day = false) {
  return value
    ? {
        dueLabel: `${label} ${day ? formatDate(value) : formatDateTime(value)}`,
      }
    : {};
}

const changeKinds: Record<string, string> = {
  add: 'Add',
  drop: 'Drop',
  withdraw: 'Withdraw from',
};
const classChange = (item: WorkItem) =>
  `${changeKinds[item.state ?? ''] ?? 'Change'} ${item.title ?? ''}`;

const applicationNeeds: Record<string, string> = {
  information: 'The registrar needs more information',
  offer: 'Reply to an offer',
  draft: 'Finish an application',
};

const assignmentStates: Record<string, string> = {
  missing: 'Missing',
  past_due: 'Late',
  returned: 'Returned to you',
  reopened: 'Open again',
};

function tutoringNeed({ state, count }: WorkItem) {
  if (state === 'needs_tutor') return 'Needs a tutor';
  if (state === 'needs_times')
    return count === 1 ? 'Needs 1 time' : `Needs ${count ?? ''} times`;
  return count === 1
    ? '1 session to confirm'
    : `${count ?? ''} sessions to confirm`;
}

const submission = (item: WorkItem): WorkView => ({
  title: `${item.title ?? ''}: ${item.personName ?? ''}`,
  description: item.context ?? '',
  ...dated('Submitted', item.since),
  href: `/teaching/classes/${item.classId ?? ''}?view=assignments&submission=${id(item)}`,
});

/** Every kind of work, in the order the filter lists them. */
const workKinds: Readonly<Record<WorkKind, WorkKindView>> = {
  assignments: {
    title: 'Assignments',
    noun: ['assignment to hand in', 'assignments to hand in'],
    action: 'Open assignment',
    view: (item) => ({
      title: item.title ?? '',
      description: item.context ?? '',
      ...dated('Due', item.dueAt),
      ...(item.state && assignmentStates[item.state]
        ? { status: assignmentStates[item.state], tone: 'attention' as const }
        : {}),
      href: recordPath({
        kind: 'assignment',
        classId: item.classId ?? '',
        assignmentId: item.recordId ?? '',
      }),
    }),
  },
  'my-applications': {
    title: 'Applications and offers',
    noun: ['application that needs you', 'applications that need you'],
    action: 'Open application',
    view: (item) => ({
      title: applicationNeeds[item.state ?? ''] ?? 'Open an application',
      description: joined(
        item.role === 'guardian' && item.personName,
        item.title,
      ),
      ...dated('Reply by', item.dueAt),
      href: `${recordPath({ kind: 'offering', deploymentId: item.deploymentId ?? '' })}?personId=${encodeURIComponent(item.personId ?? '')}`,
    }),
  },
  'field-trips': {
    title: 'Field trips to decide',
    noun: ['field trip to decide', 'field trips to decide'],
    action: 'Review permission',
    view: (item) => ({
      title: `Decide on a field trip: ${item.title ?? ''}`,
      description: joined(
        item.role === 'guardian' && item.personName,
        item.context,
      ),
      ...dated('Leaves', item.dueAt),
      href:
        item.role === 'guardian'
          ? familyPath(item.personId ?? '', 'field-trips')
          : '/learning/field-trips',
    }),
  },
  'family-course-changes': {
    title: 'Class changes for your child',
    noun: ['class change for your child', 'class changes for your children'],
    action: 'Decide',
    view: (item) => ({
      title: classChange(item),
      description: item.personName ?? '',
      ...dated('Requested', item.since),
      href: familyPath(item.personId ?? '', 'course-changes'),
    }),
  },
  'program-approvals': {
    title: 'Programs to approve',
    noun: ['program to approve', 'programs to approve'],
    action: 'Review program',
    view: (item) => ({
      title: `Approve a program: ${item.title ?? ''}`,
      description: item.personName ?? '',
      ...dated('Requested', item.since),
      href: '/family',
    }),
  },
  'study-groups': {
    title: 'Study groups to decide',
    noun: ['study group to decide', 'study groups to decide'],
    action: 'Review study group',
    view: (item) => ({
      title: `Decide on a study group: ${item.title ?? ''}`,
      description: joined(item.personName, item.context),
      href: `/family/classes/${item.classId ?? ''}/study-groups?learnerId=${encodeURIComponent(item.personId ?? '')}`,
    }),
  },
  'guardian-requests': {
    title: 'Children asking for a guardian',
    noun: ['child asking for a guardian', 'children asking for a guardian'],
    action: 'Review request',
    view: (item) => ({
      title: `${item.title ?? 'A child'} asked you to be their guardian`,
      ...dated('Asked', item.since),
      href: '/family',
    }),
  },
  'role-invitations': {
    title: 'Roles to accept',
    noun: ['role to accept', 'roles to accept'],
    action: 'Review invitation',
    view: (item) => ({
      title: `Accept your role: ${item.title ?? ''}`,
      description: item.context ?? '',
      href: '/me/role-invitation',
    }),
  },
  grade: {
    title: 'Work to grade',
    noun: ['submission to grade', 'submissions to grade'],
    action: 'Grade',
    view: submission,
  },
  release: {
    title: 'Grades to release',
    noun: ['grade to release', 'grades to release'],
    action: 'Release grade',
    view: submission,
  },
  'grade-reviews': {
    title: 'Grades to look at again',
    noun: ['class with a grade question', 'classes with grade questions'],
    action: 'Review grades',
    view: (item) => ({
      title: item.title ?? '',
      description: `Learners asking about a grade: ${item.count ?? 0}`,
      ...dated('Asked', item.since),
      href: recordPath({
        kind: 'class',
        classId: item.classId ?? '',
        view: { as: 'teaching', tab: 'grades' },
      }),
    }),
  },
  'session-attendance': {
    title: 'Attendance not recorded',
    noun: ['session without attendance', 'sessions without attendance'],
    action: 'Record attendance',
    view: (item) => ({
      title: item.title ?? '',
      description: `Learners not recorded: ${item.count ?? 0} of ${item.total ?? 0}`,
      ...dated('Ended', item.dueAt),
      href: recordPath({ kind: 'session', occurrenceId: item.recordId ?? '' }),
    }),
  },
  'room-duties': {
    title: 'Room duties today',
    noun: ['room duty today', 'room duties today'],
    action: 'Open duty',
    view: (item) => ({
      title: item.title ?? '',
      ...dated('Starts', item.since),
      href: `/facilitation?duty=${id(item)}`,
    }),
  },
  'tutoring-sessions': {
    title: 'Tutoring you gave',
    noun: ['tutoring session to mark', 'tutoring sessions to mark'],
    action: 'Mark as held',
    view: (item) => ({
      title: item.personName ?? '',
      description: item.title ?? '',
      ...dated('Started', item.since),
      href: recordPath({
        kind: 'personal-event',
        eventId: item.recordId ?? '',
      }),
    }),
  },
  applications: {
    title: 'Applications to review',
    noun: ['application to review', 'applications to review'],
    action: 'Review application',
    view: (item) => ({
      title: item.personName ?? '',
      description: item.title ?? '',
      ...dated('Received', item.since),
      href: `/enrollments?application=${id(item)}`,
    }),
  },
  'absence-calls': {
    title: 'Absence calls',
    noun: ['family to call', 'families to call'],
    action: 'Call family',
    view: (item) => {
      const status =
        item.state && item.state in officeStatus
          ? officeStatus[item.state as keyof typeof officeStatus]
          : undefined;
      return {
        title: item.personName ?? '',
        description: joined(
          item.title,
          item.count ? `Calls made: ${item.count}` : '',
        ),
        ...(status ? { status: status.label } : {}),
        href: `/attendance?student=${id(item)}`,
      };
    },
  },
  'absence-notices': {
    title: 'Absence notices',
    noun: ['absence notice to acknowledge', 'absence notices to acknowledge'],
    action: 'Acknowledge',
    view: (item) => ({
      title: item.personName ?? '',
      description: item.title ?? '',
      ...dated('Absent', item.dueOn, true),
      href: `/attendance?notice=${id(item)}`,
    }),
  },
  excuses: {
    title: 'Excuse requests',
    noun: ['excuse request to review', 'excuse requests to review'],
    action: 'Review excuse',
    view: (item) => ({
      title: item.personName ?? '',
      description: item.title ?? '',
      ...dated('Absent', item.dueOn, true),
      href: `/attendance?excuse=${id(item)}`,
    }),
  },
  'course-changes': {
    title: 'Class changes to decide',
    noun: ['class change to decide', 'class changes to decide'],
    action: 'Decide',
    view: (item) => ({
      title: item.personName ?? '',
      description: classChange(item),
      ...dated('Requested', item.since),
      href: `${enrollmentQueuePath('course-changes')}&request=${id(item)}`,
    }),
  },
  tutoring: {
    title: 'Tutoring to arrange',
    noun: ['tutoring purchase to arrange', 'tutoring purchases to arrange'],
    action: 'Arrange',
    view: (item) => ({
      title: item.personName ?? '',
      description: joined(item.title, tutoringNeed(item)),
      ...dated('Bought', item.since),
      href: `/work?tutoring=${id(item)}`,
    }),
  },
  transfers: {
    title: 'Records transfers',
    noun: ['records transfer to send', 'records transfers to send'],
    action: 'Open request',
    view: (item) => ({
      title: item.personName ?? '',
      description: `To ${item.title ?? ''}`,
      ...dated('Last day', item.dueOn, true),
      ...(item.state === 'needs_transcript'
        ? { status: 'Needs a transcript', tone: 'attention' as const }
        : {}),
      href: `/registrar?learnerId=${encodeURIComponent(item.personId ?? '')}&request=${id(item)}`,
    }),
  },
  'record-corrections': {
    title: 'Records to correct',
    noun: ['list of records to correct', 'lists of records to correct'],
    action: 'Review corrections',
    view: (item) => ({
      title: 'Records people asked to correct',
      description: `Waiting: ${item.count ?? 0}`,
      ...dated('Oldest', item.since),
      href: '/registrar',
    }),
  },
  guardians: {
    title: 'Guardians to confirm',
    noun: ['list of guardians to confirm', 'lists of guardians to confirm'],
    action: 'Review guardians',
    view: (item) => ({
      title: 'Guardians to confirm',
      description: `Waiting: ${item.count ?? 0}`,
      ...dated('Oldest', item.since),
      href: enrollmentQueuePath('guardians'),
    }),
  },
  'site-setup': {
    title: 'Unfinished setup',
    noun: ['site to finish setting up', 'sites to finish setting up'],
    action: 'Open site setup',
    view: (item) => ({
      title: `${item.state === 'started' ? 'Continue' : 'Start'} setting up ${item.title ?? ''}`,
      href: launchStudioHref({ ...siteOf(item), openLaunchId: item.launchId }),
    }),
  },
  websites: {
    title: 'Unpublished website changes',
    noun: ['unpublished website change', 'unpublished website changes'],
    action: 'Review website',
    view: (item) => ({
      title: item.title ?? '',
      description: item.context ?? '',
      status: item.state === 'not_published' ? 'Not published' : 'Changed',
      href: `${siteSettingsHref(siteOf(item))}/website`,
    }),
  },
  'attendance-gaps': {
    title: 'Attendance gaps, last 7 days',
    noun: ['day with missing attendance', 'days with missing attendance'],
    action: 'Open attendance',
    view: (item) => ({
      title: item.dueOn ? formatDate(item.dueOn) : '',
      description: `Learners not recorded: ${item.count ?? 0} of ${item.total ?? 0}`,
      href: `/attendance?date=${encodeURIComponent(item.dueOn ?? '')}`,
    }),
  },
  'learning-hours': {
    title: 'Learning hours to confirm',
    noun: ['session of hours to confirm', 'sessions of hours to confirm'],
    action: 'Review hours',
    view: (item) => ({
      title: item.title ?? '',
      description: `Learners to confirm: ${item.count ?? 0}`,
      ...dated('Ended', item.since),
      href: `/learning-hours?session=${id(item)}`,
    }),
  },
  'launch-approvals': {
    title: 'Sites asking to launch',
    noun: ['site asking to launch', 'sites asking to launch'],
    action: 'Review launch',
    view: (item) => ({
      title: item.title ?? '',
      description: item.context ?? '',
      ...dated('Asked', item.since),
      href: '/platform/launch-approvals',
    }),
  },
};

function siteOf(item: WorkItem) {
  return {
    organizationId: item.organizationId ?? '',
    operationId: item.operationId,
    siteId: item.siteId ?? '',
  };
}

export const workKindIds = Object.keys(workKinds) as WorkKind[];

export type WorkTask = HomeTask & { kind: WorkKind; urgency: WorkUrgency };

/** One item, saying what it is, whom it is for and where it is done. */
export function workTask(item: WorkItem): WorkTask {
  const { view, action } = workKinds[item.kind];
  return {
    id: item.key,
    kind: item.kind,
    urgency: item.urgency,
    actionLabel: action,
    actionAllowed: true,
    ...view(item),
  };
}

/** What an item is, for a list that mixes kinds. */
export function workKindName(kind: WorkKind) {
  const [one] = workKinds[kind].noun;
  return one.charAt(0).toUpperCase() + one.slice(1);
}

/** The kinds that can be chosen: those with work, and the one showing. */
export function workKindChoices(
  { kinds }: Pick<WorkCounts, 'kinds'>,
  chosen?: WorkKind,
) {
  const counts = new Map(kinds.map((entry) => [entry.kind, entry.count]));
  return workKindIds
    .filter((kind) => counts.get(kind) || kind === chosen)
    .map((kind) => ({
      id: kind,
      label: `${workKinds[kind].title} (${counts.get(kind) ?? 0})`,
    }));
}

const urgencies: readonly { id: WorkUrgency; title: string }[] = [
  { id: 'overdue', title: 'Overdue' },
  { id: 'today', title: 'Today' },
  { id: 'upcoming', title: 'Upcoming' },
  { id: 'waiting', title: 'Waiting' },
];

/**
 * The items under their headings, in the order they were read. A heading
 * counts everything waiting, including what is not shown yet.
 */
export function workByUrgency(
  items: readonly WorkItem[],
  { counts, kinds }: WorkCounts,
  chosen?: WorkKind,
) {
  const totals = chosen ? kinds.find((entry) => entry.kind === chosen) : counts;
  return urgencies.flatMap(({ id: urgency, title }) => {
    const tasks = items
      .filter((item) => item.urgency === urgency)
      .map(workTask);
    return tasks.length
      ? [
          {
            id: urgency,
            title,
            heading: `${title} (${Math.max(totals?.[urgency] ?? 0, tasks.length)})`,
            tasks,
          },
        ]
      : [];
  });
}

/**
 * Home shows one line for each kind of work, the most urgent kinds first. A
 * single item opens directly; several open the queue at that kind.
 */
export function summarizeWork(
  items: readonly WorkItem[],
  { kinds }: Pick<WorkCounts, 'kinds'>,
  without: readonly WorkKind[] = [],
): HomeTask[] {
  const rank = (entry: WorkCounts['kinds'][number]) =>
    urgencies.findIndex(({ id: urgency }) => entry[urgency] > 0);
  return kinds
    .filter((entry) => entry.count && !without.includes(entry.kind))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        workKindIds.indexOf(a.kind) - workKindIds.indexOf(b.kind),
    )
    .map((entry): HomeTask => {
      const only =
        entry.count === 1
          ? items.find((item) => item.kind === entry.kind)
          : undefined;
      if (only) return homeTask(only);
      return {
        id: `kind:${entry.kind}`,
        title: `${entry.count} ${workKinds[entry.kind].noun[entry.count === 1 ? 0 : 1]}`,
        ...(entry.overdue
          ? { status: `${entry.overdue} overdue`, tone: 'attention' as const }
          : {}),
        actionLabel: 'Open Work queue',
        actionAllowed: true,
        href: `/work?type=${entry.kind}`,
      };
    });
}

/** One item on Home, which has no headings to say that it is overdue. */
export function homeTask(item: WorkItem): HomeTask {
  const task = workTask(item);
  return task.urgency === 'overdue' && !task.status
    ? { ...task, status: 'Overdue', tone: 'attention' }
    : task;
}
