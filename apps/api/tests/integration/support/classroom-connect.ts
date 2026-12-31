/** One blended class taught from one place into rooms at two sites. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  accountMailbox,
  allowGrading,
  appointTeacher,
  contextHeaders,
  createAccount,
  fileStore,
  giveSiteAddress,
  joinClass,
  offerProgram,
  publishCurriculum,
  recordAdult,
  scheduleSession,
} from './builders.js';
import { startDisposableApi, type DisposableApi } from './disposable-api.js';

const ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';
const OPERATION = 'f1000000-0000-4000-8000-000000000006';
const ADA = 'f1000000-0000-4000-8000-000000000020';
const NORTH_SITE = 'f1000000-0000-4000-8000-000000000004';
const CALENDAR = 'f1000000-0000-4000-8000-000000000040';
export const minutes = (count: number) =>
  new Date(Date.now() + count * 60_000).toISOString();

type Account = Awaited<ReturnType<typeof createAccount>>;

export interface TwoRoomClass {
  api: DisposableApi;
  client: DisposableApi['client'];
  headers: Record<string, string>;
  as: (person: { credential?: string | null }) => void;
  ok: <T>(
    step: string,
    answer: { response: Response; data?: T; error?: unknown },
  ) => T;
  staff: { organizationId: string; operationId: string };
  classId: string;
  /** At two sites, with one place each unless a test asks for more. */
  north: string;
  south: string;
  /** Schedules the class and teaches nothing. */
  coordinator: { credential?: string | null };
  teacher: Account;
  /** Teaches in the program, but not this class. */
  relief: Account;
  facilitator: Account;
  learners: Account[];
  enrollments: string[];
  session: (
    title: string,
    from: number,
    to: number,
    spaces?: string[],
  ) => Promise<{ occurrenceId: string; eventId: string }>;
  addAda: () => Promise<string>;
  recordAdaAsAdult: () => Promise<unknown>;
  person: (givenName: string) => Promise<Account>;
  /** A role at the program and a place on its staff; no access to a learner. */
  hire: (
    person: Account,
    roleCode: 'teacher' | 'room_facilitator',
  ) => Promise<void>;
  /** Lets the teacher grade one learner. */
  letTeacherGrade: (classEnrollmentId: string) => Promise<void>;
}

export async function openTwoRoomClass(
  database: string,
  {
    deliveryMode = 'blended',
    places = 1,
  }: { deliveryMode?: 'blended' | 'onsite'; places?: number } = {},
): Promise<TwoRoomClass> {
  const mailbox = accountMailbox();
  const files = fileStore();
  const api = await startDisposableApi({
    database,
    app: { ...mailbox.options, ...files.options },
  });
  try {
    const { client } = api;
    const headers = contextHeaders(ORGANIZATION, OPERATION);
    const as = (person: { credential?: string | null }) =>
      api.credentials.replace(person.credential ?? '');
    const ok = <T>(
      step: string,
      answer: { response: Response; data?: T; error?: unknown },
    ): T => {
      assert.ok(
        answer.response.ok,
        `${step}: ${answer.response.status} ${JSON.stringify(answer.error)}`,
      );
      return answer.data as T;
    };
    const person = (givenName: string) =>
      createAccount(api, mailbox, {
        email: `${givenName.toLowerCase()}@example.test`,
        purpose: 'personal',
        givenName,
        familyName: 'Rivers',
      });
    const teacher = await person('Tess');
    const relief = await person('Remy');
    const facilitator = await person('Faye');
    const learners = [await person('Ann'), await person('Bo')];

    const coordinator = await api.signIn('staff-a');
    const southSite = randomUUID();
    ok(
      'second site',
      await client.POST('/api/v1/organizations/{organizationId}/sites', {
        headers,
        params: { path: { organizationId: ORGANIZATION } },
        body: {
          id: southSite,
          operationId: OPERATION,
          name: 'South campus',
          kind: 'physical',
          timezone: 'America/Los_Angeles',
        },
      }),
    );
    const rooms: string[] = [];
    for (const [siteId, name, capacity] of [
      [NORTH_SITE, 'North room', places],
      [southSite, 'South room', places],
    ] as const) {
      await giveSiteAddress(api, { organizationId: ORGANIZATION, siteId });
      const spaceId = randomUUID();
      ok(
        `add ${name}`,
        await client.POST('/api/v1/organizations/{organizationId}/spaces', {
          headers,
          params: { path: { organizationId: ORGANIZATION } },
          body: { id: spaceId, siteId, name, kind: 'classroom', capacity },
        }),
      );
      rooms.push(spaceId);
    }
    const [north = '', south = ''] = rooms;
    const { deploymentId } = await offerProgram(api, {
      operationId: OPERATION,
      title: 'Community care',
      key: 'community-care',
      siteIds: [NORTH_SITE, southSite],
    });
    const { classId } = ok(
      'class',
      await client.POST('/api/v1/classes', {
        headers,
        body: {
          deploymentId,
          title: 'Listening well',
          deliveryMode,
          sessionCount: 1,
          startsAt: minutes(-300),
          endsAt: minutes(20 * 24 * 60),
          idempotencyKey: 'listening-class',
        },
      }),
    );
    ok(
      'registration',
      await client.POST('/api/v1/classes/{classId}/registration', {
        headers,
        params: { path: { classId } },
        body: {
          open: true,
          audience: 'open',
          idempotencyKey: 'listening-registration',
        },
      }),
    );
    const staff = { organizationId: ORGANIZATION, operationId: OPERATION };
    const roleAssignmentId = await appointTeacher(api, {
      ...staff,
      classId,
      administrator: { credential: coordinator.credential ?? '' },
      teacher: { ...teacher, credential: teacher.credential ?? '' },
    });
    /** A role at the program, accepted, and a place on its staff. */
    const hire = async (
      hired: Account,
      roleCode: 'teacher' | 'room_facilitator',
    ) => {
      const assignmentId = randomUUID();
      as(coordinator);
      ok(
        `grant ${roleCode}`,
        await client.POST(
          '/api/v1/organizations/{organizationId}/role-assignments',
          {
            headers,
            params: { path: { organizationId: ORGANIZATION } },
            body: {
              assignmentId,
              personId: hired.personId,
              roleCode,
              scopeKind: 'operation',
              scopeId: OPERATION,
            },
          },
        ),
      );
      as(hired);
      ok(
        `accept ${roleCode}`,
        await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          { headers, params: { path: { assignmentId } } },
        ),
      );
      as(coordinator);
      ok(
        `place ${roleCode}`,
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments',
          {
            headers,
            params: { path: staff },
            body: {
              assignmentId: randomUUID(),
              personId: hired.personId,
              role: 'facilitator',
              validFrom: minutes(-24 * 60),
            },
          },
        ),
      );
    };
    await hire(facilitator, 'room_facilitator');
    await hire(relief, 'teacher');
    await publishCurriculum(api, {
      ...staff,
      key: 'listening-course',
      draft: {
        title: 'Listening well',
        code: 'LISTEN',
        revision: 1,
        units: [
          {
            title: 'Unit one',
            lessons: [
              {
                title: 'Welcome',
                activities: [{ title: 'Introductions', kind: 'reading' }],
              },
            ],
          },
        ],
      },
      adoptForClassId: classId,
    });
    const enrollments: string[] = [];
    for (const learner of learners) {
      as(learner);
      const { classEnrollmentId } = await joinClass(api, {
        classId,
        personId: learner.personId,
        key: `listening-${learner.personId}`,
      });
      enrollments.push(classEnrollmentId);
    }
    as(coordinator);
    const session = async (
      title: string,
      from: number,
      to: number,
      spaces: string[] = [north, south],
    ) => {
      const occurrenceId = randomUUID();
      const eventId = randomUUID();
      await scheduleSession(api, {
        ...staff,
        classId,
        session: {
          occurrenceId,
          eventId,
          calendarId: CALENDAR,
          title,
          startsAt: minutes(from),
          endsAt: minutes(to),
        },
      });
      for (const spaceId of spaces)
        ok(
          'reserve a room',
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/room-reservations',
            {
              headers,
              params: { path: { occurrenceId } },
              body: { spaceId, reservationId: randomUUID() },
            },
          ),
        );
      return { occurrenceId, eventId };
    };
    const letTeacherGrade = async (classEnrollmentId: string) => {
      for (const permission of ['read_gradebook', 'write_gradebook'] as const)
        await allowGrading(api, files, {
          permission,
          ...staff,
          classEnrollmentId,
          administrator: { credential: coordinator.credential ?? '' },
          teacherId: teacher.personId,
          roleAssignmentId,
          key: `listening-${permission}`,
        });
    };
    /** Ada, of the foundation seed, whose age nobody has recorded. */
    const addAda = async () => {
      await api.signIn('learner-a');
      const joined = await joinClass(api, {
        classId,
        personId: ADA,
        key: 'listening-ada',
      });
      as(coordinator);
      return joined.classEnrollmentId;
    };
    const recordAdaAsAdult = () =>
      recordAdult(api, { ...staff, personId: ADA, displayName: 'Ada Learner' });
    return {
      api,
      client,
      headers,
      as,
      ok,
      staff,
      classId,
      north,
      south,
      coordinator,
      teacher,
      relief,
      facilitator,
      learners,
      enrollments,
      session,
      addAda,
      recordAdaAsAdult,
      person,
      hire,
      letTeacherGrade,
    };
  } catch (error) {
    await api.close();
    throw error;
  }
}
