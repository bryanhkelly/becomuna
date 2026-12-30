import { iterateCollection } from '@becomuna/sdk';
import { navigationContext, workspaceRoles } from '../navigation-model.js';
import { useRegistrarAdmissionQueue } from './admission-queries.js';
import { unwrap } from './api.js';
import { localDayRange } from './daily-agenda.js';
import { localDaysRange } from './home-tasks.js';
import { inBatches } from './in-batches.js';
import { useMySites } from './my-sites.js';
import { isPersonalContext } from './personal-context.js';
import { useOptionalSdkQuery } from './query.js';
import { localDateKey } from './school-operations.js';
import type { OfficeStudent } from './school-office.js';
import {
  absenceCallTasks,
  absenceNoticeTasks,
  applicationReviewTasks,
  attendanceGapTasks,
  courseChangeTasks,
  endedSessions,
  excuseTasks,
  learningHoursTasks,
  roomDutyTasks,
  sessionAttendanceTasks,
  siteSetupTasks,
  submissionTasks,
  transferTasks,
  tutoringTasks,
  tutorSessionTasks,
  websiteTasks,
  type AbsenceNotice,
  type ClassSubmission,
  type Excuse,
  type FacilitatedSession,
  type HoursSession,
  type RoomDuty,
  type WorkGroup,
} from './staff-work.js';
import { useSessionsITutor, useTutoringToArrange } from './tutoring.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** Most classes, sessions and sites read one by one for the queue. */
const classLimit = 20;
const sessionLimit = 10;
const siteLimit = 10;
const batch = 5;

type Page<T> = { items: T[]; nextCursor: string | null };

/** The first pages of a list, and whether that is all of it. */
function pages<T>(
  signal: AbortSignal,
  read: (query: { limit: number; cursor?: string }) => Promise<Page<T>>,
) {
  return iterateCollection<T>(
    (cursor) => read({ limit: 50, ...(cursor ? { cursor } : {}) }),
    { maxPages: 4, signal },
  );
}

/** Submissions in the classes the person teaches. */
function useTeachingWork(enabled: boolean) {
  const { client, headers, scopeKey } = useScopedSdk();
  const read = useOptionalSdkQuery(
    enabled,
    `${scopeKey}:work:submissions`,
    async (signal) => {
      const classes = await pages(signal, async (query) =>
        unwrap(
          await client.GET('/api/v1/teaching-classes', {
            headers,
            signal,
            params: { query },
          }),
        ),
      );
      const checked = await inBatches(
        classes.items.slice(0, classLimit),
        batch,
        async (item) => ({
          id: item.id,
          title: item.title,
          submissions: await pages<ClassSubmission>(signal, async (query) =>
            unwrap(
              await client.GET('/api/v1/classes/{classId}/submissions', {
                headers,
                signal,
                params: { path: { classId: item.id }, query },
              }),
            ),
          ),
        }),
      );
      return {
        classes: checked.map((item) => ({
          ...item,
          submissions: item.submissions.items,
        })),
        complete:
          classes.complete &&
          classes.items.length <= classLimit &&
          checked.every((item) => item.submissions.complete),
      };
    },
  );
  const classes = read.data?.classes ?? [];
  const complete = read.data?.complete !== false;
  const groups: WorkGroup[] = [
    {
      id: 'grade',
      title: 'Work to grade',
      noun: ['submission to grade', 'submissions to grade'],
      items: submissionTasks(classes, 'grade'),
      complete,
    },
    {
      id: 'release',
      title: 'Grades to release',
      noun: ['grade to release', 'grades to release'],
      items: submissionTasks(classes, 'release'),
      complete,
    },
  ];
  return { read, groups };
}

/** Attendance missing from the person's own recent sessions, and duties. */
function useSessionWork(enabled: boolean) {
  const { client, headers, scopeKey } = useScopedSdk();
  const today = localDayRange(new Date());
  const attendance = useOptionalSdkQuery(
    enabled,
    `${scopeKey}:work:session-attendance`,
    async (signal) => {
      const sessions = await pages<FacilitatedSession>(signal, async (query) =>
        unwrap(
          await client.GET('/api/v1/facilitated-sessions', {
            headers,
            signal,
            params: { query },
          }),
        ),
      );
      const ended = endedSessions(sessions.items, Date.now());
      const checked = await inBatches(
        ended.slice(0, sessionLimit),
        batch,
        async (session) => {
          const path = { occurrenceId: session.id };
          const [participants, records, verification] = await Promise.all([
            pages(signal, async (query) =>
              unwrap(
                await client.GET(
                  '/api/v1/class-sessions/{occurrenceId}/participants',
                  { headers, signal, params: { path, query } },
                ),
              ),
            ),
            pages(signal, async (query) =>
              unwrap(
                await client.GET(
                  '/api/v1/class-sessions/{occurrenceId}/attendance',
                  { headers, signal, params: { path, query } },
                ),
              ),
            ),
            client
              .GET(
                '/api/v1/class-sessions/{occurrenceId}/attendance-verification',
                { headers, signal, params: { path } },
              )
              .then(unwrap),
          ]);
          return {
            session,
            participantIds: participants.items.map((item) => item.id),
            recordedIds: new Set(
              records.items
                .filter((item) => item.isCurrent)
                .map((item) => item.participantId),
            ),
            // An incomplete history cannot show that a record is missing.
            recordable:
              records.complete &&
              (!verification.requiresVerification ||
                verification.verificationOpen),
            complete: participants.complete && records.complete,
          };
        },
      );
      return {
        sessions: checked,
        complete:
          sessions.complete &&
          ended.length <= sessionLimit &&
          checked.every((item) => item.complete),
      };
    },
  );
  const duties = useOptionalSdkQuery(
    enabled,
    `${scopeKey}:work:room-duties`,
    (signal) =>
      pages<RoomDuty>(signal, async (query) =>
        unwrap(
          await client.GET('/api/v1/supervision-assignments', {
            headers,
            signal,
            params: { query },
          }),
        ),
      ),
  );
  const groups: WorkGroup[] = [
    {
      id: 'session-attendance',
      title: 'Attendance not recorded',
      noun: ['session without attendance', 'sessions without attendance'],
      items: sessionAttendanceTasks(
        attendance.data?.sessions ?? [],
        localDateKey(new Date()),
      ),
      complete: attendance.data?.complete !== false,
    },
    {
      id: 'room-duties',
      title: 'Room duties today',
      noun: ['room duty today', 'room duties today'],
      items: roomDutyTasks(duties.data?.items ?? [], Date.now(), today.endsAt),
      complete: duties.data?.complete !== false,
    },
  ];
  return { groups, reads: [attendance, duties] as const };
}

/** Requests waiting for the registrar of the selected operation. */
function useRegistrarWork(enabled: boolean) {
  const { client, headers, session, scopeKey, operationId } = useScopedSdk();
  const can = (capability: string) =>
    session?.workspace.capabilities.includes(capability) === true;
  const ready = enabled && Boolean(operationId);
  const enrolls =
    ready && !session?.workspace.siteScoped && can('write_enrollment');
  // Notices and excuses are decided in the operation-wide attendance page.
  const attends =
    ready && !session?.workspace.siteScoped && can('write_attendance');
  const transfers =
    ready && (can('write_academic_record') || can('write_enrollment'));
  const applications = useRegistrarAdmissionQueue(operationId, null, enrolls);
  // Today at the school, which the server decides.
  const calls = useOptionalSdkQuery(
    attends && can('read_attendance'),
    `${scopeKey}:work:absence-calls:${operationId}`,
    (signal) =>
      pages<OfficeStudent>(signal, async (query) =>
        unwrap(
          await client.GET('/api/v1/school-office/students', {
            headers,
            signal,
            params: { query: { operationId, view: 'follow_up', ...query } },
          }),
        ),
      ),
  );
  const notices = useOptionalSdkQuery(
    attends,
    `${scopeKey}:work:absence-notices:${operationId}`,
    (signal) =>
      pages<AbsenceNotice>(signal, async (query) =>
        unwrap(
          await client.GET('/api/v1/attendance-absence-notices', {
            headers,
            signal,
            params: { query: { operationId, ...query } },
          }),
        ),
      ),
  );
  const excuses = useOptionalSdkQuery(
    attends,
    `${scopeKey}:work:excuses:${operationId}`,
    (signal) =>
      pages<Excuse>(signal, async (query) =>
        unwrap(
          await client.GET('/api/v1/attendance-excuses', {
            headers,
            signal,
            params: { query: { operationId, ...query } },
          }),
        ),
      ),
  );
  const changes = useOptionalSdkQuery(
    enrolls,
    `${scopeKey}:work:course-changes:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/course-change-requests', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      ),
  );
  const records = useOptionalSdkQuery(
    transfers,
    `${scopeKey}:work:records-transfers:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/records-transfer-requests', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      ),
  );
  const tutoring = useTutoringToArrange(enrolls);
  const today = localDateKey(new Date());
  const groups: WorkGroup[] = [
    {
      id: 'applications',
      title: 'Applications to review',
      noun: ['application to review', 'applications to review'],
      items: applicationReviewTasks(applications.data?.items ?? []),
      complete: !applications.data?.nextCursor,
    },
    {
      id: 'absence-calls',
      title: 'Absence calls',
      noun: ['family to call', 'families to call'],
      items: absenceCallTasks(calls.data?.items ?? []),
      complete: calls.data?.complete !== false,
    },
    {
      id: 'absence-notices',
      title: 'Absence notices',
      noun: ['absence notice to acknowledge', 'absence notices to acknowledge'],
      items: absenceNoticeTasks(notices.data?.items ?? [], today),
      complete: notices.data?.complete !== false,
    },
    {
      id: 'excuses',
      title: 'Excuse requests',
      noun: ['excuse request to review', 'excuse requests to review'],
      items: excuseTasks(excuses.data?.items ?? []),
      complete: excuses.data?.complete !== false,
    },
    {
      id: 'course-changes',
      title: 'Class changes to decide',
      noun: ['class change to decide', 'class changes to decide'],
      items: courseChangeTasks(changes.data?.items ?? []),
      complete: !changes.data?.nextCursor,
    },
    {
      id: 'tutoring',
      title: 'Tutoring to arrange',
      noun: ['tutoring purchase to arrange', 'tutoring purchases to arrange'],
      items: tutoringTasks(tutoring.data?.items ?? [], Date.now()),
      complete: tutoring.data?.complete !== false,
    },
    {
      id: 'transfers',
      title: 'Records transfers',
      noun: ['records transfer to send', 'records transfers to send'],
      items: transferTasks(records.data?.items ?? [], today),
      complete: !records.data?.nextCursor,
    },
  ];
  return {
    groups,
    reads: [
      applications,
      calls,
      notices,
      excuses,
      changes,
      tutoring,
      records,
    ] as const,
  };
}

/** Setup, unpublished website changes and missing attendance. */
function useSiteWork(enabled: boolean) {
  const { client, headers, session, scopeKey, operationId } = useScopedSdk();
  const organizationId = session?.workspace.organizationId;
  const sites = useMySites(enabled);
  const own = (sites.data ?? []).filter(
    (site) => site.organizationId === organizationId && site.operationId,
  );
  const websites = useOptionalSdkQuery(
    enabled && own.length > 0,
    `${scopeKey}:work:websites:${own.map((site) => site.siteId).join(',')}`,
    (signal) =>
      inBatches(own.slice(0, siteLimit), batch, async (site) => ({
        site,
        websites: unwrap(
          await client.GET(
            '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
            {
              headers,
              signal,
              params: {
                path: {
                  organizationId: site.organizationId,
                  operationId: site.operationId ?? '',
                  siteId: site.siteId,
                },
              },
            },
          ),
        ).items,
      })),
  );
  const range = localDaysRange(new Date(), 6, 0);
  const from = localDateKey(new Date(range.startsAt));
  const to = localDateKey(new Date());
  const attendance = useOptionalSdkQuery(
    enabled &&
      Boolean(operationId) &&
      session?.workspace.capabilities.includes('read_attendance') === true,
    `${scopeKey}:work:attendance-gaps:${operationId}:${from}:${to}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/daily-attendance/period-summary', {
          headers,
          signal,
          params: { query: { operationId, from, to } },
        }),
      ),
  );
  const hours = useOptionalSdkQuery(
    enabled,
    `${scopeKey}:work:learning-hours:${operationId}`,
    (signal) =>
      pages<HoursSession>(signal, async (query) =>
        unwrap(
          await client.GET('/api/v1/learning-hours', {
            headers,
            signal,
            params: {
              query: {
                ...(operationId ? { operationId } : {}),
                state: 'waiting',
                ...query,
              },
            },
          }),
        ),
      ),
  );
  const groups: WorkGroup[] = [
    {
      id: 'site-setup',
      title: 'Unfinished setup',
      noun: ['site to finish setting up', 'sites to finish setting up'],
      items: enabled ? siteSetupTasks(sites.data ?? [], organizationId) : [],
      complete: true,
    },
    {
      id: 'websites',
      title: 'Unpublished website changes',
      noun: ['unpublished website change', 'unpublished website changes'],
      items: websiteTasks(websites.data ?? []),
      complete: own.length <= siteLimit,
    },
    {
      id: 'attendance-gaps',
      title: 'Attendance gaps, last 7 days',
      noun: ['day with missing attendance', 'days with missing attendance'],
      items: attendanceGapTasks(attendance.data?.items ?? [], to),
      complete: true,
    },
    {
      id: 'learning-hours',
      title: 'Learning hours to confirm',
      noun: ['session of hours to confirm', 'sessions of hours to confirm'],
      items: learningHoursTasks(hours.data?.items ?? []),
      complete: hours.data?.complete !== false,
    },
  ];
  return { groups, reads: [sites, websites, attendance, hours] as const };
}

/**
 * Everything waiting for the person in their staff roles. No single API holds
 * this list: each kind is read where it is acted on, only for roles that may
 * act on it, and a bounded read is reported as a lower bound.
 */
export function useStaffWork() {
  const { session } = useScopedSdk();
  const roles =
    session && isPersonalContext(session)
      ? workspaceRoles(navigationContext(session))
      : [];
  const context = session ? navigationContext(session) : undefined;
  const teaching = useTeachingWork(
    roles.includes('teacher') && context?.experience('teacher') === true,
  );
  const sessions = useSessionWork(
    roles.includes('teacher') || roles.includes('facilitator'),
  );
  // Anyone on staff can be a tutor.
  const tutored = useSessionsITutor(roles.length > 0);
  const tutoring: WorkGroup = {
    id: 'tutoring-sessions',
    title: 'Tutoring you gave',
    noun: ['tutoring session to mark', 'tutoring sessions to mark'],
    items: tutorSessionTasks(tutored.data?.items ?? [], Date.now()),
    complete: tutored.data?.complete !== false,
  };
  const registrar = useRegistrarWork(roles.includes('registrar'));
  const site = useSiteWork(roles.includes('site-leader'));
  return {
    groups: [
      ...teaching.groups,
      ...sessions.groups,
      tutoring,
      ...registrar.groups,
      ...site.groups,
    ],
    reads: [
      teaching.read,
      ...sessions.reads,
      tutored,
      ...registrar.reads,
      ...site.reads,
    ] as const,
  };
}
