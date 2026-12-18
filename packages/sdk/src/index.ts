import createClient, { type Middleware } from 'openapi-fetch';
import type { paths } from './generated/schema.js';

export type { paths } from './generated/schema.js';
export * from './calendar.js';
export * from './client-lifecycle.js';
export * from './session-scope.js';
export * from './workspace-experience.js';
export * from './external-meetings.js';
export * from './discovery.js';
export * from './questionnaire.js';
export * from './notifications.js';
export {
  compactResourceId,
  decodeUuidPathParam,
  encodeUuidForPath,
} from './url-identity.js';
export {
  buildNavigationLink,
  friendlySiteBase,
  validFriendlySlug,
  type FriendlySiteIdentity,
  type NavigationDestination,
  type NavigationLink,
  type SiteDestination,
} from './url-destinations.js';
export { buildShareLink, type ShareLink } from './url-sharing.js';

export interface BecomunaClientOptions {
  baseUrl: string;
  accessToken?: () => string | undefined;
  fetch?: typeof globalThis.fetch;
  /** Optional caller-owned scope identity for composite reads. */
  scopeKey?: () => string;
  /** Observes each completed response, for example to notice a session that ended. */
  onResponse?: (request: Request, response: Response) => void;
}

export function createBecomunaClient(
  baseUrlOrOptions: string | BecomunaClientOptions,
) {
  const options: BecomunaClientOptions =
    typeof baseUrlOrOptions === 'string'
      ? { baseUrl: baseUrlOrOptions }
      : baseUrlOrOptions;
  const client = createClient<paths>({
    baseUrl: options.baseUrl,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  const middleware: Middleware = {
    onRequest({ request }) {
      const value = options.accessToken?.();
      if (value) {
        request.headers.set('Authorization', `Bearer ${value}`);
      }
      // Correlate each transport attempt with the existing Fastify request ID.
      // Preserve explicit caller IDs; the server remains authoritative if unavailable.
      if (
        !request.headers.has('x-request-id') &&
        globalThis.crypto?.randomUUID
      ) {
        request.headers.set('x-request-id', globalThis.crypto.randomUUID());
      }
      return request;
    },
    onResponse({ request, response }) {
      options.onResponse?.(request, response);
      return response;
    },
  };
  client.use(middleware);
  return client;
}

export const becomunaErrorCodes = [
  'invalid_request',
  'unauthenticated',
  'forbidden',
  'confirmation_required',
  'context_required',
  'not_found',
  'conflict',
  'conflict_revision',
  'invalid_precondition',
  'unavailable',
  'rate_limited',
  'internal_error',
] as const;

export type BecomunaErrorCode = (typeof becomunaErrorCodes)[number];

export interface BecomunaErrorBody {
  code: BecomunaErrorCode;
  message: string;
  correlationId: string;
  details?: {
    fields?: Record<string, string[]>;
  };
}

export function becomunaError(error: unknown): BecomunaErrorBody | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const body = error as {
    code?: unknown;
    message?: unknown;
    correlationId?: unknown;
    details?: BecomunaErrorBody['details'];
  };
  if (
    typeof body.code !== 'string' ||
    !becomunaErrorCodes.includes(body.code as BecomunaErrorCode) ||
    typeof body.correlationId !== 'string'
  ) {
    return undefined;
  }
  return {
    code: body.code as BecomunaErrorCode,
    message: typeof body.message === 'string' ? body.message : '',
    correlationId: body.correlationId,
    ...(body.details ? { details: body.details } : {}),
  };
}

export interface CredentialStore {
  accessToken: () => string | undefined;
  replace: (credential: string) => void;
}

export function credentialStore(initial = ''): CredentialStore {
  let credential = initial;
  return {
    accessToken: () => credential || undefined,
    replace(next: string) {
      credential = next;
    },
  };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface CollectionResult<T> {
  items: T[];
  complete: boolean;
  nextCursor: string | null;
}

export async function iterateCollection<T>(
  load: (cursor: string | null) => Promise<Page<T>>,
  options: { maxPages?: number; signal?: AbortSignal } = {},
): Promise<CollectionResult<T>> {
  const maxPages = options.maxPages ?? 20;
  const items: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    if (options.signal?.aborted) {
      return { items, complete: false, nextCursor: cursor };
    }
    const result = await load(cursor);
    items.push(...result.items);
    if (!result.nextCursor) {
      return { items, complete: true, nextCursor: null };
    }
    cursor = result.nextCursor;
  }
  return { items, complete: false, nextCursor: cursor };
}

/** Composite reads use one credential and stop after identity changes. */
function createCredentialReadSession(
  options: BecomunaClientOptions,
  unavailable: string,
  changed: string,
) {
  const token = options.accessToken?.();
  if (!token) throw new Error(unavailable);
  const scope = options.scopeKey?.();
  const client = createBecomunaClient({ ...options, accessToken: () => token });
  function requireCurrentCredential() {
    if (options.accessToken?.() !== token || options.scopeKey?.() !== scope) {
      throw new Error(changed);
    }
  }
  async function read<T>(request: () => Promise<T>): Promise<T> {
    requireCurrentCredential();
    try {
      const result = await request();
      requireCurrentCredential();
      return result;
    } catch (error) {
      requireCurrentCredential();
      throw error;
    }
  }
  return { client, read, requireCurrentCredential };
}

/** Learner workspace over the canonical authenticated learning APIs. */
export async function loadMyLearning(
  options: BecomunaClientOptions,
  workspace: Readonly<{ organizationId: string; operationId?: string }>,
) {
  const { client, read, requireCurrentCredential } =
    createCredentialReadSession(
      options,
      'Learning workspace unavailable',
      'Learning workspace changed',
    );
  const header = {
    'x-becomuna-organization': workspace.organizationId,
    ...(workspace.operationId
      ? { 'x-becomuna-operation': workspace.operationId }
      : {}),
  };
  const classes = await iterateCollection(async (cursor) => {
    const result = await read(() =>
      client.GET('/api/v1/learning-classes', {
        params: { header, query: { limit: 50, ...(cursor ? { cursor } : {}) } },
      }),
    );
    if (!result.data) throw new Error('Learning workspace unavailable');
    return result.data;
  });
  const items = [];
  let complete = classes.complete;
  for (const entry of classes.items) {
    const path = { classId: entry.id };
    const progress = await read(() =>
      client.GET('/api/v1/classes/{classId}/learning-progress', {
        params: { header, path },
      }),
    );
    if (!progress.data) {
      complete = false;
      items.push({
        class: entry,
        progress: null,
        recentCompletions: [],
        resumeActivity: null,
        activitiesComplete: false,
      });
      continue;
    }
    const activities = await iterateCollection(async (cursor) => {
      const result = await read(() =>
        client.GET('/api/v1/classes/{classId}/curriculum/activities', {
          params: {
            header,
            path,
            query: { limit: 50, ...(cursor ? { cursor } : {}) },
          },
        }),
      );
      if (!result.data) throw new Error('Learning activities unavailable');
      return result.data;
    });
    const completed = activities.items
      .filter((activity) => activity.completedAt !== null)
      .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
    const ordered = [...activities.items].sort(
      (a, b) =>
        a.lessonPosition - b.lessonPosition ||
        a.activityPosition - b.activityPosition ||
        a.activityId.localeCompare(b.activityId),
    );
    const next = ordered.find((activity) => !activity.completedAt);
    const singleUnit = new Set(ordered.map((item) => item.unitId)).size <= 1;
    const canResume = activities.complete && singleUnit;
    complete = complete && activities.complete;
    items.push({
      class: entry,
      progress: progress.data,
      recentCompletions: completed.slice(0, 5),
      resumeActivity: canResume ? (next ?? null) : null,
      activitiesComplete: activities.complete,
    });
  }
  requireCurrentCredential();
  return { items, complete };
}

export type PersonalCalendarSource =
  'learning' | 'teaching' | 'conference' | 'supervision' | 'facilitation';

export interface PersonalCalendarEvent {
  id: string;
  title: string;
  state: string;
  startsAt: string;
  endsAt: string;
  source: PersonalCalendarSource;
  classId?: string;
  deliveryMode?: string;
}

export async function loadPersonalCalendar(
  options: BecomunaClientOptions,
  workspace: Readonly<{ organizationId: string; operationId?: string }>,
  sources: readonly PersonalCalendarSource[],
) {
  const { client, read, requireCurrentCredential } =
    createCredentialReadSession(
      options,
      'Calendar unavailable',
      'Calendar workspace changed',
    );
  const header = {
    'x-becomuna-organization': workspace.organizationId,
    ...(workspace.operationId
      ? { 'x-becomuna-operation': workspace.operationId }
      : {}),
  };
  const events = new Map<string, PersonalCalendarEvent>();
  const classIds = new Set<string>();
  let complete = true;
  function add(
    source: PersonalCalendarSource,
    row: {
      id: string;
      title: string | null;
      state: string;
      startsAt: string | null;
      endsAt: string | null;
      deliveryMode?: string | null;
    },
    classId?: string,
  ) {
    if (!row.title && !row.startsAt && !row.endsAt) return;
    if (
      !row.title ||
      !row.startsAt ||
      !row.endsAt ||
      !Number.isFinite(Date.parse(row.startsAt)) ||
      !Number.isFinite(Date.parse(row.endsAt)) ||
      Date.parse(row.endsAt) <= Date.parse(row.startsAt)
    ) {
      complete = false;
      return;
    }
    const key =
      source === 'conference' || source === 'supervision'
        ? source + ':' + row.id
        : 'class:' + row.id;
    if (events.has(key)) return;
    events.set(key, {
      id: row.id,
      title: row.title,
      state: row.state,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      source,
      ...(classId ? { classId } : {}),
      ...(row.deliveryMode ? { deliveryMode: row.deliveryMode } : {}),
    });
  }
  for (const source of new Set(sources)) {
    const collection = await iterateCollection(async (cursor) => {
      const params = {
        header,
        query: { limit: 50, ...(cursor ? { cursor } : {}) },
      };
      if (source === 'learning' || source === 'teaching') {
        const endpoint =
          source === 'learning'
            ? '/api/v1/learning-classes'
            : '/api/v1/teaching-classes';
        const result = await read(() => client.GET(endpoint, { params }));
        if (!result.data) throw new Error('Calendar unavailable');
        for (const row of result.data.items) classIds.add(row.id);
        return { items: [], nextCursor: result.data.nextCursor };
      }
      if (source === 'conference') {
        const response = await read(() =>
          client.GET('/api/v1/conference-bookings', {
            params,
          }),
        );
        if (!response.data) throw new Error('Calendar unavailable');
        for (const row of response.data.items) add(source, row);
        return { items: [], nextCursor: response.data.nextCursor };
      }
      if (source === 'supervision') {
        const result = await read(() =>
          client.GET('/api/v1/supervision-assignments', {
            params,
          }),
        );
        if (!result.data) throw new Error('Calendar unavailable');
        for (const row of result.data.items) {
          add(source, {
            ...row,
            title: row.spaceName,
            state: row.releasedAt ? 'released' : 'assigned',
          });
        }
        return { items: [], nextCursor: result.data.nextCursor };
      }
      const result = await read(() =>
        client.GET('/api/v1/facilitated-sessions', {
          params,
        }),
      );
      if (!result.data) throw new Error('Calendar unavailable');
      for (const row of result.data.items) add(source, row, row.classId);
      return { items: [], nextCursor: result.data.nextCursor };
    });
    complete = complete && collection.complete;
    if (source === 'learning' || source === 'teaching') {
      for (const classId of classIds) {
        const schedule = await iterateCollection(async (cursor) => {
          const endpoint = '/api/v1/classes/{classId}/schedule';
          const result = await read(() =>
            client.GET(endpoint, {
              params: {
                header,
                path: { classId },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          );
          if (!result.data) throw new Error('Calendar unavailable');
          return result.data;
        });
        complete = complete && schedule.complete;
        for (const row of schedule.items) {
          add(source, row, classId);
        }
      }
      classIds.clear();
    }
  }
  requireCurrentCredential();
  return {
    items: [...events.values()].sort(
      (a, b) =>
        Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
        a.id.localeCompare(b.id),
    ),
    complete,
  };
}

/** Assignment visibility and released grades, not inferred missing work. */
export async function loadLearnerClasswork(
  options: BecomunaClientOptions,
  input: Readonly<{ organizationId: string; classId: string }>,
) {
  const { client, read, requireCurrentCredential } =
    createCredentialReadSession(
      options,
      'Classwork unavailable',
      'Classwork workspace changed',
    );
  const header = { 'x-becomuna-organization': input.organizationId };
  const path = { classId: input.classId };
  const assignments = await iterateCollection(async (cursor) => {
    const result = await read(() =>
      client.GET('/api/v1/classes/{classId}/assignments', {
        params: {
          header,
          path,
          query: { limit: 50, ...(cursor ? { cursor } : {}) },
        },
      }),
    );
    if (!result.data) throw new Error('Assignments unavailable');
    return result.data;
  });
  const grades = await iterateCollection(async (cursor) => {
    const result = await read(() =>
      client.GET('/api/v1/classes/{classId}/gradebook', {
        params: {
          header,
          path,
          query: { limit: 50, ...(cursor ? { cursor } : {}) },
        },
      }),
    );
    if (!result.data) throw new Error('Grades unavailable');
    return result.data;
  });
  requireCurrentCredential();
  return {
    assignments: assignments.items,
    grades: grades.items,
    complete: assignments.complete && grades.complete,
  };
}

/** Teacher review queue from actual submissions, never guessed recipients. */
export async function loadTeacherReviewQueue(
  options: BecomunaClientOptions,
  input: Readonly<{ organizationId: string; classId: string }>,
) {
  const { client, read, requireCurrentCredential } =
    createCredentialReadSession(
      options,
      'Review queue unavailable',
      'Review workspace changed',
    );
  const header = { 'x-becomuna-organization': input.organizationId };
  const path = { classId: input.classId };
  const submissions = await iterateCollection(async (cursor) => {
    const result = await read(() =>
      client.GET('/api/v1/classes/{classId}/submissions', {
        params: {
          header,
          path,
          query: { limit: 50, ...(cursor ? { cursor } : {}) },
        },
      }),
    );
    if (!result.data) throw new Error('Submissions unavailable');
    return result.data;
  });
  requireCurrentCredential();
  return {
    ...submissions,
    awaitingGrade: submissions.items.filter(
      (item) => item.state === 'submitted' && item.points === null,
    ),
    awaitingRelease: submissions.items.filter(
      (item) => item.points !== null && item.releasedAt === null,
    ),
  };
}

/** Family overview using existing purpose-bound dependent and booking reads. */
export async function loadGuardianWorkspace(
  options: BecomunaClientOptions,
  organizationId: string,
) {
  const { client, read, requireCurrentCredential } =
    createCredentialReadSession(
      options,
      'Family workspace unavailable',
      'Family workspace changed',
    );
  const header = { 'x-becomuna-organization': organizationId };
  const dependents = await iterateCollection(async (cursor) => {
    const result = await read(() =>
      client.GET('/api/v1/dependents', {
        params: { header, query: { limit: 50, ...(cursor ? { cursor } : {}) } },
      }),
    );
    if (!result.data) throw new Error('Dependents unavailable');
    return result.data;
  });
  const bookings = await iterateCollection(async (cursor) => {
    const result = await read(() =>
      client.GET('/api/v1/conference-bookings', {
        params: { header, query: { limit: 50, ...(cursor ? { cursor } : {}) } },
      }),
    );
    if (!result.data) throw new Error('Conferences unavailable');
    return result.data;
  });
  requireCurrentCredential();
  return {
    items: dependents.items.map((dependent) => ({
      dependent,
      conferences: bookings.items.filter(
        (booking) => booking.learnerId === dependent.personId,
      ),
    })),
    complete: dependents.complete && bookings.complete,
  };
}

/** Released grades for a selected dependent and known Class. */
export async function loadDependentGrades(
  options: BecomunaClientOptions,
  input: Readonly<{
    organizationId: string;
    learnerId: string;
    classId: string;
  }>,
) {
  const { client, read, requireCurrentCredential } =
    createCredentialReadSession(
      options,
      'Dependent grades unavailable',
      'Family workspace changed',
    );
  const header = { 'x-becomuna-organization': input.organizationId };
  const path = { learnerId: input.learnerId, classId: input.classId };
  const grades = await iterateCollection(async (cursor) => {
    const result = await read(() =>
      client.GET('/api/v1/learners/{learnerId}/classes/{classId}/gradebook', {
        params: {
          header,
          path,
          query: { limit: 50, ...(cursor ? { cursor } : {}) },
        },
      }),
    );
    if (!result.data) throw new Error('Dependent grades unavailable');
    return result.data;
  });
  requireCurrentCredential();
  return grades;
}

/** Current instructional sessions for the authenticated facilitator. */
export async function loadClassroomConnect(
  options: BecomunaClientOptions,
  organizationId: string,
) {
  const { client, read, requireCurrentCredential } =
    createCredentialReadSession(
      options,
      'Classroom unavailable',
      'Classroom workspace changed',
    );
  const header = { 'x-becomuna-organization': organizationId };
  const sessions = await iterateCollection(async (cursor) => {
    const result = await read(() =>
      client.GET('/api/v1/facilitated-sessions', {
        params: { header, query: { limit: 50, ...(cursor ? { cursor } : {}) } },
      }),
    );
    if (!result.data) throw new Error('Sessions unavailable');
    return result.data;
  });
  requireCurrentCredential();
  return {
    ...sessions,
    active: sessions.items.filter(
      (session) => session.state === 'in_progress' && session.runId !== null,
    ),
    upcoming: sessions.items.filter((session) => session.state === 'scheduled'),
  };
}

type PairingOperation =
  paths['/api/v1/class-runs/{runId}/device-connections']['post'];
type PairingRequest =
  PairingOperation['requestBody']['content']['application/json'];

/** Connect a device through the existing authorized pairing command. */
export async function connectClassroomDevice(
  options: BecomunaClientOptions,
  organizationId: string,
  runId: string,
  body: PairingRequest,
) {
  const token = options.accessToken?.();
  if (!token) throw new Error('Classroom unavailable');
  const client = createBecomunaClient({ ...options, accessToken: () => token });
  const endpoint = '/api/v1/class-runs/{runId}/device-connections';
  const result = await client.POST(endpoint, {
    params: {
      header: { 'x-becomuna-organization': organizationId },
      path: { runId },
    },
    body,
  });
  if (!result.data) throw new Error('Device connection unavailable');
  if (options.accessToken?.() !== token) {
    throw new Error('Classroom workspace changed');
  }
  return result.data;
}
