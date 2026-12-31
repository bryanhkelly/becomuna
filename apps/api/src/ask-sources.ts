import type { Database } from './foundation/database.js';
import type { AskPlanStep } from './modules/assistant/ask-task.js';
import type { AskReference, AskSource } from './modules/assistant/contracts.js';
import type {
  AskFound,
  AskFoundRecord,
  ReadAskSource,
} from './modules/assistant/service.js';
import { readMyLearning } from './modules/learning/my-learning-routes.js';
import { createPeopleService } from './modules/people/service.js';
import { createWorkspaceService } from './modules/workspaces/service.js';

/**
 * What Ask reads, through the same reads the person's own pages use: their
 * work, calendar, learning and record search. Each checks the person's access
 * itself, in their own transaction and workspace. Kinds are named one by one,
 * so a kind added to a source is not sent until it is added here. Health,
 * safeguarding, custody and support records are not among them.
 */

/**
 * How a kind of work reads. Left out on purpose: absence calls, absence
 * notices and excuses, which can say why someone was away; guardian
 * confirmations and requests, which say who has charge of a child; check-ins,
 * attendance letters, returns from leave, message reports and student services
 * requests, which are about support or conduct; and staff qualifications.
 */
const workKinds: Record<string, { what: string; aboutOthers?: true }> = {
  grade: { what: 'Work to grade' },
  release: { what: 'Grade to release' },
  'grade-reviews': { what: 'Grade questions to answer', aboutOthers: true },
  'session-attendance': {
    what: 'Session without attendance',
    aboutOthers: true,
  },
  'room-duties': { what: 'Room duty' },
  'tutoring-sessions': { what: 'Tutoring session to mark as held' },
  applications: { what: 'Application to review' },
  'course-changes': { what: 'Class change to decide' },
  tutoring: { what: 'Tutoring to arrange' },
  transfers: { what: 'Records transfer to send' },
  'record-corrections': {
    what: 'Record corrections to decide',
    aboutOthers: true,
  },
  'site-setup': { what: 'Site to set up' },
  websites: { what: 'Website to publish' },
  'attendance-gaps': { what: 'Day with attendance missing', aboutOthers: true },
  'learning-hours': { what: 'Learning hours to confirm', aboutOthers: true },
  'launch-approvals': { what: 'Site waiting for launch approval' },
  assignments: { what: 'Assignment to hand in' },
  'my-applications': { what: 'Application that needs the person' },
  'field-trips': { what: 'Field trip to decide' },
  'family-course-changes': { what: 'Class change to decide for a child' },
  'program-approvals': { what: 'Program to approve for a child' },
  'study-groups': { what: 'Study group to decide for a child' },
  'role-invitations': { what: 'Role to accept' },
  assessments: { what: 'Quiz or test to take' },
  'seat-offers': { what: 'Seat held until it expires' },
  scoring: { what: 'Quiz or test to score' },
  results: { what: 'Results to review, add or release' },
  'study-group-requests': { what: 'Class with study groups to decide' },
  'earlier-learning': { what: 'Earlier learning to decide' },
  'seats-to-offer': { what: 'Class with a free seat to offer' },
  inquiries: { what: 'People who asked about programs' },
  'age-exceptions': { what: 'Age exceptions to decide', aboutOthers: true },
  'site-documents': { what: 'Site document to renew' },
  disputes: { what: 'Payment dispute to answer' },
  'supplier-payables': { what: 'Supplier payments to approve' },
};

/** Supervision duties are left out: their titles are written by staff. */
const calendarSources: Record<string, { what: string; aboutOthers?: true }> = {
  learning: { what: 'Class session' },
  teaching: { what: 'Session the person teaches' },
  event: { what: 'Community event' },
  conference: { what: 'Conference', aboutOthers: true },
  personal: { what: 'Appointment' },
  closure: { what: 'No classes' },
  due: { what: 'Due date' },
  family: { what: 'A child’s session or due date', aboutOthers: true },
};

const recordKinds: Record<string, { what: string; aboutOthers?: true }> = {
  child: { what: 'The person’s child' },
  person: { what: 'Person' },
  contact: { what: 'Person' },
  class: { what: 'Class' },
  assignment: { what: 'Assignment' },
  class_assignment: { what: 'Assignment the person teaches' },
  program: { what: 'Program' },
  site: { what: 'Site' },
  application: { what: 'Application' },
  my_application: { what: 'The person’s application' },
  event: { what: 'Event' },
  personal_event: { what: 'Calendar entry' },
  conversation: { what: 'Conversation', aboutOthers: true },
  credential: { what: 'The person’s certificate or badge' },
  child_credential: { what: 'A child’s certificate or badge' },
  purchase: { what: 'The person’s purchase' },
  invoice: { what: 'Invoice', aboutOthers: true },
};
const peopleKinds = new Set(['child', 'person', 'contact']);
/** Kinds that are always about someone, named by their person id. */
const personalKinds = new Set([
  'application',
  'my_application',
  'child_credential',
]);

/** Every kind Ask may read, by source. */
export const askKinds = {
  work: Object.keys(workKinds),
  calendar: Object.keys(calendarSources),
  records: Object.keys(recordKinds),
};

const words = (value: string) => value.replaceAll(/[_-]/g, ' ');
const kindOf = <T>(kinds: Record<string, T>, kind: string) =>
  Object.hasOwn(kinds, kind) ? kinds[kind] : undefined;

function reference(
  source: AskSource,
  kind: string,
  title: string,
  known: Partial<AskReference>,
): AskReference {
  return {
    source,
    kind,
    title,
    id: null,
    state: null,
    role: null,
    startsAt: null,
    sourceId: null,
    participantId: null,
    personId: null,
    organizationId: null,
    operationId: null,
    classId: null,
    deploymentId: null,
    siteId: null,
    launchId: null,
    ...known,
  };
}

/** The details that have a value. */
const given = (details: Record<string, string | number | null | undefined>) =>
  Object.fromEntries(
    Object.entries(details).flatMap(([name, value]) =>
      value === null || value === undefined || value === ''
        ? []
        : [[name, String(value)]],
    ),
  );

const nextDay = (day: string, days = 1) =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

/** The first instant of a day in a time zone. */
export function dayStart(day: string, timeZone: string): Date {
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  const wanted = Date.parse(day);
  let at = wanted;
  // The offset can differ between the guess and the day itself, once.
  for (let turn = 0; turn < 2; turn += 1) {
    const part = Object.fromEntries(
      clock.formatToParts(at).map(({ type, value }) => [type, Number(value)]),
    );
    const shown = Date.UTC(
      part['year'] ?? 0,
      (part['month'] ?? 1) - 1,
      part['day'],
      part['hour'],
      part['minute'],
      part['second'],
    );
    at += wanted - shown;
  }
  return new Date(at);
}

export function createAskSources(database: Database): ReadAskSource {
  const workspaces = createWorkspaceService(database);
  const people = createPeopleService(database);

  type Scope = Parameters<ReadAskSource>[2];
  type Step<Source> = Extract<AskPlanStep, { source: Source }>;

  function wordsFor(timeZone: string) {
    const moment = new Intl.DateTimeFormat('en-US', {
      timeZone,
      dateStyle: 'full',
      timeStyle: 'short',
    });
    const date = new Intl.DateTimeFormat('en-US', {
      timeZone,
      dateStyle: 'full',
    });
    const calendarDay = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      dateStyle: 'full',
    });
    return {
      moment: (value: string | null) => value && moment.format(new Date(value)),
      date: (value: string | null) => value && date.format(new Date(value)),
      day: (value: string | null) =>
        value && calendarDay.format(new Date(value)),
    };
  }

  async function work(credential: string, scope: Scope): Promise<AskFound> {
    const { moment, day } = wordsFor(scope.timeZone);
    const page = await workspaces.workItems(credential, {
      today: scope.today,
      startsAt: dayStart(scope.today, scope.timeZone).toISOString(),
      endsAt: dayStart(nextDay(scope.today), scope.timeZone).toISOString(),
      limit: 99,
    });
    const counted = page.kinds.filter((item) => kindOf(workKinds, item.kind));
    const sum = (urgency: 'overdue' | 'today' | 'upcoming' | 'waiting') =>
      String(counted.reduce((total, item) => total + item[urgency], 0));
    return {
      facts: {
        Overdue: sum('overdue'),
        'Due today': sum('today'),
        'Due later': sum('upcoming'),
        'Waiting without a date': sum('waiting'),
      },
      factsConcernOthers: true,
      partial: page.nextCursor !== null,
      records: page.items.flatMap((item): AskFoundRecord[] => {
        const kind = kindOf(workKinds, item.kind);
        if (!kind) return [];
        return [
          {
            what: kind.what,
            reference: reference(
              'work',
              item.kind,
              item.title ?? item.personName ?? kind.what,
              {
                id: item.recordId,
                state: item.state,
                role: item.role,
                personId: item.personId,
                organizationId: item.organizationId,
                operationId: item.operationId,
                classId: item.classId,
                deploymentId: item.deploymentId,
                siteId: item.siteId,
                launchId: item.launchId,
              },
            ),
            details: given({
              about: item.context,
              person: item.personName,
              state: item.state && words(item.state),
              when: words(item.urgency),
              due: item.dueOn ? day(item.dueOn) : moment(item.dueAt),
              since: moment(item.since),
              count: item.count,
              outOf: item.total,
              organization: item.organizationName,
            }),
            personIds: item.personId ? [item.personId] : [],
            mayConcernOthers: kind.aboutOthers === true,
          },
        ];
      }),
    };
  }

  async function calendar(
    credential: string,
    step: Step<'calendar'>,
    scope: Scope,
  ): Promise<AskFound> {
    const { moment } = wordsFor(scope.timeZone);
    const range = {
      startsAt: dayStart(step.from, scope.timeZone).toISOString(),
      endsAt: dayStart(nextDay(step.to), scope.timeZone).toISOString(),
      limit: 99,
    };
    // Pages come in no order of time, so a range is read whole when it fits.
    const items = [];
    let cursor: string | null = null;
    for (let pages = 0; pages < 4; pages += 1) {
      const page: Awaited<ReturnType<typeof workspaces.personalCalendar>> =
        await workspaces.personalCalendar(credential, {
          ...range,
          ...(cursor ? { cursor } : {}),
        });
      items.push(...page.items);
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    items.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    return {
      facts: {},
      factsConcernOthers: false,
      partial: cursor !== null,
      records: items.flatMap((item): AskFoundRecord[] => {
        const kind = kindOf(calendarSources, item.source);
        if (!kind) return [];
        const lasts = Date.parse(item.endsAt) > Date.parse(item.startsAt);
        return [
          {
            what: kind.what,
            reference: reference('calendar', item.source, item.title, {
              id: item.id,
              state: item.state,
              startsAt: item.startsAt,
              sourceId: item.sourceId,
              participantId: item.participantId,
              organizationId: item.organizationId,
              operationId: item.operationId,
            }),
            details: given({
              [lasts ? 'starts' : 'at']: moment(item.startsAt),
              ends: lasts ? moment(item.endsAt) : null,
              state: item.state === 'scheduled' ? null : words(item.state),
              reply: item.responseState,
              online: item.onlineMeeting ? 'yes' : null,
              organization: item.organizationName,
            }),
            personIds: [],
            mayConcernOthers: kind.aboutOthers === true,
          },
        ];
      }),
    };
  }

  async function learning(credential: string, scope: Scope): Promise<AskFound> {
    const { moment, date } = wordsFor(scope.timeZone);
    const found = await readMyLearning(database, credential);
    const { totals } = found;
    const own = (
      what: string,
      record: AskReference,
      details: Record<string, string>,
    ): AskFoundRecord => ({
      what,
      reference: record,
      details,
      personIds: [],
      mayConcernOthers: false,
    });
    return {
      facts: {
        Classes: String(totals.classes),
        'Classes active now': String(totals.active),
        'Classes completed': String(totals.completed),
        'Work to hand in': String(totals.work),
        'Overdue work': String(totals.overdue),
        'Next sessions': String(totals.sessions),
        'Valid certificates and badges': String(totals.awards),
        'Confirmed learning time in minutes': String(totals.confirmedMinutes),
      },
      factsConcernOthers: false,
      partial:
        totals.classes > found.classes.length ||
        totals.work > found.work.length ||
        totals.sessions > found.sessions.length ||
        totals.awards > found.awards.length,
      records: [
        ...found.work.map((item) =>
          own(
            item.kind === 'assessment'
              ? 'Assessment to take'
              : 'Assignment to hand in',
            reference('learning', item.kind, item.title, {
              id: item.id,
              classId: item.classId,
              state: item.need,
            }),
            given({
              class: item.classTitle,
              state: words(item.need),
              overdue: item.overdue ? 'yes' : null,
              due: moment(item.dueAt),
              organization: item.organizationName,
            }),
          ),
        ),
        ...found.sessions.map((item) =>
          own(
            'Next session',
            reference('learning', 'session', item.title, {
              id: item.id,
              classId: item.classId,
              startsAt: item.startsAt,
            }),
            given({
              class: item.classTitle,
              starts: moment(item.startsAt),
              ends: moment(item.endsAt),
              taught: words(item.deliveryMode),
              organization: item.organizationName,
            }),
          ),
        ),
        ...found.classes.map((item) =>
          own(
            'Class the person learns in',
            reference('learning', 'class', item.title, {
              id: item.classId,
              classId: item.classId,
              organizationId: item.organizationId,
              state: item.state,
            }),
            given({
              program: item.programTitle,
              state: words(item.state),
              activitiesDone: item.completedActivityCount,
              activities: item.activityCount,
              confirmedMinutes: item.confirmedMinutes,
              nextActivity: item.nextActivity?.title,
              nextSession: moment(item.nextSession?.startsAt ?? null),
              starts: date(item.startsAt),
              ends: date(item.endsAt),
              organization: item.organizationName,
            }),
          ),
        ),
        ...found.awards.map((item) =>
          own(
            'Certificate or badge',
            reference('learning', 'award', item.title ?? 'Certificate', {
              id: item.issuanceId,
            }),
            given({
              kind: words(item.kind),
              from: item.issuerName,
              // The day it says at the school that gave it.
              issued: wordsFor(item.timeZone ?? scope.timeZone).date(
                item.issuedAt,
              ),
              ends: wordsFor(item.timeZone ?? scope.timeZone).date(
                item.expiresAt,
              ),
            }),
          ),
        ),
      ],
    };
  }

  async function records(
    credential: string,
    step: Step<'records'>,
    scope: Scope,
  ): Promise<AskFound> {
    const { items } = await people.searchMyRecords(
      credential,
      step.text,
      scope.organizationId ?? undefined,
    );
    return {
      facts: {},
      factsConcernOthers: false,
      // The search returns the nearest few of each kind.
      partial: Object.values(Object.groupBy(items, (item) => item.kind)).some(
        (group) => (group?.length ?? 0) >= 5,
      ),
      records: items.flatMap((item): AskFoundRecord[] => {
        const kind = kindOf(recordKinds, item.kind);
        if (!kind) return [];
        const personId = peopleKinds.has(item.kind) ? item.id : item.personId;
        return [
          {
            what: kind.what,
            reference: reference('records', item.kind, item.title, {
              id: item.id,
              organizationId: item.organizationId,
              classId: item.classId,
              deploymentId: item.deploymentId,
              personId: item.personId,
            }),
            details: given({ about: item.detail }),
            personIds: personId ? [personId] : [],
            mayConcernOthers:
              kind.aboutOthers === true ||
              (personalKinds.has(item.kind) && !personId),
          },
        ];
      }),
    };
  }

  return (credential, step, scope) => {
    switch (step.source) {
      case 'work':
        return work(credential, scope);
      case 'calendar':
        return calendar(credential, step, scope);
      case 'learning':
        return learning(credential, scope);
      case 'records':
        return records(credential, step, scope);
    }
  };
}
