import { usePersonPageOrganization } from '../lib/person-names.js';
import { useAddressName } from '../lib/use-address-name.js';
import { ClassAgePolicy } from '../components/class-age-policy.js';
import { ClassCompletionPanel } from '../components/class-completion-panel.js';
import { classConnections } from '../lib/class-connections.js';
import { ClassRegistrationLink } from '../components/class-registration-link.js';
import { formatDateTime } from '../lib/format.js';
import { Button } from '@becomuna/brentwood';
import { ClassAdministrationPage as ClassAdministrationView } from '@becomuna/brentwood/pages';
import {
  attachExternalMeetingToEvent,
  hasWorkspaceExperience,
  iterateCollection,
} from '@becomuna/sdk';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { personField } from '../components/record-selectors.js';
import {
  classOccurrenceLink,
  classRosterRecordLinks,
} from '../lib/person-record-links.js';
import { requireSupportedMeetingUrl } from '../lib/meeting-navigation.js';
import { MeetingLinkField } from '../components/meeting-link-field.js';
import { formText, OperationForm } from '../components/operation-form';
import { apiHeaders, requestId, unwrap, unwrapOptional } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useSession } from '../lib/session.js';
import { useSdkQuery } from '../lib/query';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { recordPath } from '../lib/record-routes.js';

export function ClassDetailPage() {
  const { classId = '' } = useParams();
  // A person record hands off here with the staff member already chosen.
  const [search] = useSearchParams();
  const staffPersonId = search.get('staffPersonId') ?? '';
  const { context, configured, client: api } = useApiContext();
  const { session, scopeKey } = useSession();
  const personPageOrganization = usePersonPageOrganization();
  const canManageOrganization =
    session?.workspace.capabilities.includes('manage_organization') ?? false;
  const teacher = hasWorkspaceExperience(session?.workspace, 'teacher');
  const instructional = hasWorkspaceExperience(
    session?.workspace,
    'instructional',
  );
  // The API checks authority again for this class.
  const canManageCompletion =
    session?.workspace.capabilities.some(
      (item) => item === 'write_enrollment' || item === 'manage_completion',
    ) ?? false;
  const [selectedTab, setSelectedTab] = useState('overview');
  const meetingScheduleRequests = useRef(
    new Map<string, { occurrenceId: string; eventId: string }>(),
  );
  const grantedMeetings = useSdkQuery(
    `${scopeKey}:class-meeting-grants:${canManageOrganization}`,
    async (signal) => {
      if (!canManageOrganization || !context.organizationId) {
        return { items: [], complete: true, nextCursor: null };
      }
      return iterateCollection(
        async (cursor) =>
          unwrap(
            await api.GET(
              '/api/v1/organizations/{organizationId}/external-resource-grants',
              {
                signal,
                headers: { 'x-becomuna-organization': context.organizationId },
                params: {
                  path: { organizationId: context.organizationId },
                  query: {
                    direction: 'received',
                    limit: 99,
                    ...(cursor ? { cursor } : {}),
                  },
                },
              },
            ),
          ),
        { maxPages: 10, signal },
      );
    },
  );
  const sharedMeetings = (grantedMeetings.data?.items ?? []).filter(
    (item) =>
      item.purpose === 'meeting' &&
      item.state === 'active' &&
      item.meetingId !== null,
  );
  const query = useSdkQuery(`${scopeKey}:class:${classId}`, async (signal) => {
    const common = {
      signal,
      params: { path: { classId } },
      headers: apiHeaders(context),
    };
    // Every page of a list, or null when the caller may not read it.
    const allPages = async <T,>(
      load: (cursor: string | null) => Promise<{
        data?: { items: T[]; nextCursor: string | null };
        error?: unknown;
        response: Response;
      }>,
    ) => {
      let restricted = false;
      const result = await iterateCollection<T>(
        async (cursor) => {
          const page = unwrapOptional(await load(cursor));
          if (page === null) restricted = true;
          return page ?? { items: [], nextCursor: null };
        },
        { maxPages: 20, signal },
      );
      return restricted ? null : result;
    };
    const page = (cursor: string | null) => ({
      ...common,
      params: {
        ...common.params,
        query: { limit: 50, ...(cursor ? { cursor } : {}) },
      },
    });
    const [registration, curriculum, roster, tracks, schedule] =
      await Promise.all([
        api.GET('/api/v1/classes/{classId}/registration', common),
        api.GET('/api/v1/classes/{classId}/curriculum', common),
        allPages((cursor) =>
          api.GET('/api/v1/classes/{classId}/roster', page(cursor)),
        ),
        api.GET('/api/v1/classes/{classId}/instructional-tracks', common),
        allPages((cursor) =>
          api.GET('/api/v1/classes/{classId}/schedule', page(cursor)),
        ),
      ]);
    return {
      registration: unwrap(registration),
      curriculum: unwrapOptional(curriculum),
      // Roster and schedule reads are narrower than the Class itself: a
      // Class manager without learner access still manages the Class.
      roster,
      tracks: unwrap(tracks),
      schedule,
    };
  });
  useAddressName(classId, query.data?.registration.title);
  useRecordRecentDestination(
    useRecentDestinationScope(),
    query.data?.registration.title
      ? {
          path: recordPath({ kind: 'class', classId: classId }),
          label: query.data.registration.title,
          kind: 'class',
        }
      : null,
  );
  useEffect(() => {
    if (!staffPersonId || !query.data) return;
    document.getElementById('assign-staff')?.scrollIntoView({ block: 'start' });
  }, [staffPersonId, query.data]);

  const data = query.data;
  const meetingNotices = [
    ...(canManageOrganization && grantedMeetings.error
      ? [
          'Shared meeting options could not be loaded. Refresh before selecting a national or partner meeting.',
        ]
      : []),
    ...(grantedMeetings.data?.complete === false
      ? [
          'Only part of the shared meeting catalog was loaded. Refresh or narrow the list before choosing a meeting.',
        ]
      : []),
  ];

  return (
    <ClassAdministrationView
      frameId="main-content"
      selectedTab={selectedTab}
      onTabChange={setSelectedTab}
      onRetry={() => void query.refetch()}
      actions={
        <>
          <Button asChild variant="outline">
            <Link to="/classes">Back to classes</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to={`/enrollments?classId=${encodeURIComponent(classId)}`}>
              Enroll learner
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to={`/classes/${classId}/credentials`}>Credentials</Link>
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void query.refetch()}
          >
            Refresh
          </Button>
        </>
      }
      connections={
        session?.workspace
          ? classConnections('record', classId, session.workspace)
          : []
      }
      {...(canManageOrganization &&
      context.organizationId &&
      data?.registration.title
        ? {
            registrationLink: (
              <ClassRegistrationLink
                key={JSON.stringify([scopeKey, classId])}
                classId={classId}
                title={data.registration.title}
              />
            ),
          }
        : {})}
      agePolicy={<ClassAgePolicy classId={classId} />}
      additionalTabs={
        canManageCompletion
          ? [
              {
                id: 'completion',
                label: 'Completion',
                content:
                  selectedTab === 'completion' ? (
                    <ClassCompletionPanel
                      key={`${scopeKey}:${classId}`}
                      classId={classId}
                      onChanged={query.refetch}
                    />
                  ) : null,
              },
            ]
          : []
      }
      management={{
        registrationWindow: {
          form: (
            <OperationForm
              compact
              fields={[
                {
                  name: 'open',
                  label: 'Registration open',
                  required: true,
                  type: 'checkbox',
                  initialValue: data?.registration.windowState === 'open',
                },
                {
                  name: 'audience',
                  label: 'Audience',
                  required: true,
                  type: 'select',
                  initialValue: data?.registration.audience || 'open',
                  options: [
                    { value: 'enrolled', label: 'Already enrolled' },
                    { value: 'invited', label: 'Invited' },
                    { value: 'open', label: 'Open' },
                  ],
                },
              ]}
              submitLabel="Set registration"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST('/api/v1/classes/{classId}/registration', {
                    params: { path: { classId } },
                    headers: apiHeaders(context),
                    body: {
                      open: Boolean(values['open']),
                      audience: String(values['audience']) as
                        'enrolled' | 'invited' | 'open',
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                )
              }
              refresh={[query.refetch]}
            />
          ),
        },
        staffAssignment: {
          form: (
            <OperationForm
              compact
              draftKey={`class-staff:${staffPersonId}`}
              fields={[
                personField(
                  {
                    name: 'personId',
                    label: 'Staff member',
                    required: true,
                    initialValue: staffPersonId,
                  },
                  session?.workspace.organizationId ?? '',
                ),
                {
                  name: 'role',
                  label: 'Class role',
                  required: true,
                  type: 'select',
                  initialValue: 'teacher',
                  options: [
                    { value: 'teacher', label: 'Teacher' },
                    { value: 'instructor', label: 'Instructor' },
                    { value: 'facilitator', label: 'Facilitator' },
                    { value: 'tutor', label: 'Tutor' },
                    { value: 'assistant', label: 'Assistant' },
                    { value: 'grader', label: 'Grader' },
                  ],
                },
                {
                  name: 'validFrom',
                  label: 'Valid from',
                  required: true,
                  type: 'datetime-local',
                },
                {
                  name: 'validTo',
                  label: 'Valid until',
                  type: 'datetime-local',
                },
              ]}
              submitLabel="Assign staff"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST(
                    '/api/v1/classes/{classId}/staff-assignments',
                    {
                      params: { path: { classId } },
                      headers: apiHeaders(context),
                      body: {
                        personId: String(values['personId']),
                        assignmentId: String(values['idempotencyKey']),
                        role: String(values['role']) as
                          | 'teacher'
                          | 'instructor'
                          | 'facilitator'
                          | 'tutor'
                          | 'assistant'
                          | 'grader',
                        validFrom: new Date(
                          formText(values['validFrom']),
                        ).toISOString(),
                        validTo: formText(values['validTo'])
                          ? new Date(formText(values['validTo'])).toISOString()
                          : null,
                      },
                    },
                  ),
                )
              }
            />
          ),
        },
        sessionScheduling: {
          notices: meetingNotices,
          form: (
            <OperationForm
              compact
              fields={[
                {
                  name: 'calendarId',
                  label: 'Calendar ID',
                  required: true,
                },
                { name: 'title', label: 'Session title', required: true },
                {
                  name: 'startsAt',
                  label: 'Starts at',
                  required: true,
                  type: 'datetime-local',
                },
                {
                  name: 'endsAt',
                  label: 'Ends at',
                  required: true,
                  type: 'datetime-local',
                },
                ...(canManageOrganization
                  ? [
                      {
                        name: 'meetingUrl',
                        label: 'Zoom, Teams, or Google Meet link (optional)',
                        description:
                          'Paste an existing meeting URL. Setup requires organization-wide management authority. If association fails, retry this unchanged form to finish the saved Session.',
                        placeholder: 'https://zoom.us/j/12345678901?pwd=…',
                        renderControl: ({
                          id,
                          value,
                          onChange,
                          disabled,
                        }: {
                          id: string;
                          value: unknown;
                          onChange: (next: unknown) => void;
                          disabled: boolean;
                        }) => (
                          <MeetingLinkField
                            id={id}
                            value={formText(value)}
                            onChange={onChange}
                            disabled={disabled}
                          />
                        ),
                      },
                      ...(sharedMeetings.length
                        ? [
                            {
                              name: 'sharedGrantId',
                              label: 'Or use a shared meeting',
                              description:
                                'Select a meeting provided to this organization by a national or partner organization. Do not also paste a meeting URL.',
                              type: 'select' as const,
                              options: sharedMeetings.map((grant) => ({
                                value: grant.grantId,
                                label: `${grant.provider.toUpperCase()} · ${grant.title || 'Partner meeting'} · ${grant.grantId.slice(0, 8)}`,
                              })),
                            },
                          ]
                        : []),
                    ]
                  : []),
              ]}
              submitLabel="Schedule occurrence"
              onSubmit={async (values) => {
                const key = formText(values['idempotencyKey']);
                const previous = meetingScheduleRequests.current.get(key);
                const ids = previous ?? {
                  occurrenceId: requestId(),
                  eventId: requestId(),
                };
                if (!previous) {
                  meetingScheduleRequests.current.set(key, ids);
                }
                const meetingUrl = formText(values['meetingUrl']).trim();
                if (meetingUrl && !canManageOrganization) {
                  throw new Error(
                    'Organization management authority is required to attach a meeting.',
                  );
                }
                if (meetingUrl) requireSupportedMeetingUrl(meetingUrl);
                const requestedGrantId = formText(values['sharedGrantId']);
                const grantedMeeting = requestedGrantId
                  ? sharedMeetings.find(
                      (grant) => grant.grantId === requestedGrantId,
                    )
                  : undefined;
                if (meetingUrl && requestedGrantId) {
                  throw new Error(
                    'Choose either a meeting link or a shared meeting, not both.',
                  );
                }
                if (requestedGrantId && !grantedMeeting?.meetingId) {
                  throw new Error(
                    'This shared meeting is no longer available. Refresh and choose another meeting.',
                  );
                }
                const session = unwrap(
                  await api.POST('/api/v1/classes/{classId}/sessions', {
                    params: { path: { classId } },
                    headers: apiHeaders(context),
                    body: {
                      occurrenceId: ids.occurrenceId,
                      eventId: ids.eventId,
                      calendarId: String(values['calendarId']),
                      title: String(values['title']),
                      startsAt: new Date(
                        String(values['startsAt']),
                      ).toISOString(),
                      endsAt: new Date(String(values['endsAt'])).toISOString(),
                    },
                  }),
                );
                if (meetingUrl) {
                  const organizationId = context.organizationId;
                  // The shared SDK uses canonical resource commands and
                  // preserves stage identifiers for replay after failures.
                  await attachExternalMeetingToEvent(api, {
                    organizationId,
                    eventId: ids.eventId,
                    url: meetingUrl,
                    idempotencyKey: key,
                  });
                }
                if (grantedMeeting?.meetingId) {
                  // The existing cross-organization grant command governs
                  // this reference. It never discloses the owner join URL.
                  unwrap(
                    await api.POST(
                      '/api/v1/organizations/{organizationId}/calendar-events/{eventId}/virtual-meetings',
                      {
                        headers: {
                          'x-becomuna-organization': context.organizationId,
                        },
                        params: {
                          path: {
                            organizationId: context.organizationId,
                            eventId: ids.eventId,
                          },
                        },
                        body: {
                          meetingId: grantedMeeting.meetingId,
                          versionId: grantedMeeting.versionId,
                          grantId: grantedMeeting.grantId,
                          idempotencyKey: key + ':grant-association',
                        },
                      },
                    ),
                  );
                }
                meetingScheduleRequests.current.delete(key);
                return {
                  ...session,
                  meetingAttached: Boolean(meetingUrl || grantedMeeting),
                };
              }}
              renderResult={(result) => (
                <p>
                  {(result as { meetingAttached?: boolean }).meetingAttached
                    ? 'Class Session scheduled and external meeting attached.'
                    : 'Class Session scheduled without an external meeting.'}
                </p>
              )}
              refresh={[query.refetch]}
            />
          ),
        },
        roomReservation: {
          form: (
            <OperationForm
              compact
              fields={[
                {
                  name: 'occurrenceId',
                  label: 'Occurrence ID',
                  required: true,
                },
                { name: 'spaceId', label: 'Space ID', required: true },
              ]}
              submitLabel="Reserve room"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST(
                    '/api/v1/class-sessions/{occurrenceId}/room-reservations',
                    {
                      params: {
                        path: {
                          occurrenceId: String(values['occurrenceId']),
                        },
                      },
                      headers: apiHeaders(context),
                      body: {
                        spaceId: String(values['spaceId']),
                        reservationId: requestId(),
                      },
                    },
                  ),
                )
              }
              refresh={[query.refetch]}
            />
          ),
        },
        reschedule: {
          form: (
            <OperationForm
              compact
              fields={[
                {
                  name: 'occurrenceId',
                  label: 'Occurrence ID',
                  required: true,
                },
                {
                  name: 'expectedStart',
                  label: 'Expected start',
                  required: true,
                  type: 'datetime-local',
                },
                {
                  name: 'expectedEnd',
                  label: 'Expected end',
                  required: true,
                  type: 'datetime-local',
                },
                {
                  name: 'startsAt',
                  label: 'New start',
                  required: true,
                  type: 'datetime-local',
                },
                {
                  name: 'endsAt',
                  label: 'New end',
                  required: true,
                  type: 'datetime-local',
                },
              ]}
              submitLabel="Reschedule"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST(
                    '/api/v1/class-sessions/{occurrenceId}/reschedule',
                    {
                      params: {
                        path: {
                          occurrenceId: String(values['occurrenceId']),
                        },
                      },
                      headers: apiHeaders(context),
                      body: {
                        expectedStart: new Date(
                          String(values['expectedStart']),
                        ).toISOString(),
                        expectedEnd: new Date(
                          String(values['expectedEnd']),
                        ).toISOString(),
                        startsAt: new Date(
                          String(values['startsAt']),
                        ).toISOString(),
                        endsAt: new Date(
                          String(values['endsAt']),
                        ).toISOString(),
                      },
                    },
                  ),
                )
              }
              refresh={[query.refetch]}
            />
          ),
        },
        cancellation: {
          form: (
            <OperationForm
              compact
              fields={[
                {
                  name: 'occurrenceId',
                  label: 'Occurrence ID',
                  required: true,
                },
                {
                  name: 'expectedStart',
                  label: 'Expected start',
                  required: true,
                  type: 'datetime-local',
                },
                {
                  name: 'expectedEnd',
                  label: 'Expected end',
                  required: true,
                  type: 'datetime-local',
                },
              ]}
              submitLabel="Cancel occurrence"
              submitTone="danger"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST(
                    '/api/v1/class-sessions/{occurrenceId}/cancel',
                    {
                      params: {
                        path: {
                          occurrenceId: String(values['occurrenceId']),
                        },
                      },
                      headers: apiHeaders(context),
                      body: {
                        expectedStart: new Date(
                          String(values['expectedStart']),
                        ).toISOString(),
                        expectedEnd: new Date(
                          String(values['expectedEnd']),
                        ).toISOString(),
                      },
                    },
                  ),
                )
              }
              refresh={[query.refetch]}
            />
          ),
        },
        consentPolicy: {
          form: (
            <OperationForm
              compact
              fields={[
                {
                  name: 'consentVersion',
                  label: 'Consent version',
                  required: true,
                },
                {
                  name: 'consentText',
                  label: 'Consent text',
                  required: true,
                  type: 'textarea',
                },
                { name: 'consentDigest', label: 'Digest', required: true },
              ]}
              submitLabel="Publish policy"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST(
                    '/api/v1/classes/{classId}/registration/consent-policy',
                    {
                      params: { path: { classId } },
                      headers: apiHeaders(context),
                      body: {
                        consentVersion: String(values['consentVersion']),
                        consentText: String(values['consentText']),
                        consentDigest: String(values['consentDigest']),
                        idempotencyKey: String(values['idempotencyKey']),
                      },
                    },
                  ),
                )
              }
            />
          ),
        },
        trackPublishing: {
          form: (
            <OperationForm
              compact
              fields={[
                { name: 'title', label: 'Track title', required: true },
                {
                  name: 'learnerChoiceEnabled',
                  label: 'Learner choice enabled',
                  type: 'checkbox',
                },
                {
                  name: 'switchingEnabled',
                  label: 'Track switching enabled',
                  type: 'checkbox',
                },
              ]}
              submitLabel="Publish track"
              onSubmit={async (values) =>
                unwrap(
                  await api.POST(
                    '/api/v1/classes/{classId}/instructional-tracks',
                    {
                      params: { path: { classId } },
                      headers: apiHeaders(context),
                      body: {
                        title: String(values['title']),
                        learnerChoiceEnabled: Boolean(
                          values['learnerChoiceEnabled'],
                        ),
                        switchingEnabled: Boolean(values['switchingEnabled']),
                        idempotencyKey: String(values['idempotencyKey']),
                      },
                    },
                  ),
                )
              }
              refresh={[query.refetch]}
            />
          ),
        },
      }}
      state={
        !configured
          ? {
              kind: 'restricted',
              message: 'Sign in to see this class.',
            }
          : data === undefined
            ? query.error != null
              ? { kind: 'error', message: requestErrorMessage(query.error) }
              : { kind: 'loading', message: 'Loading the class...' }
            : {
                kind: 'ready',
                record: {
                  name: data.registration.title || 'Class record',
                  subtitle:
                    'Curriculum, registration, roster and staffing for this class.',
                  status: {
                    label: data.registration.windowState || 'not open',
                    tone: 'neutral',
                  },
                  facts: [
                    {
                      label: 'Window state',
                      value: data.registration.windowState || 'Not configured',
                    },
                    {
                      label: 'Audience',
                      value: data.registration.audience || 'Not configured',
                    },
                    {
                      label: 'Delivery mode',
                      value: data.registration.deliveryMode || '-',
                    },
                    {
                      label: 'Capacity',
                      value: data.registration.capacity ?? 'Unbounded',
                    },
                    {
                      label: 'Occupied',
                      value: data.registration.occupied ?? '-',
                    },
                    { label: 'Held', value: data.registration.held ?? '-' },
                    {
                      label: 'Remaining',
                      value: data.registration.remaining ?? 'Not limited',
                    },
                    {
                      label: 'Sessions',
                      value: data.registration.sessionCount ?? '-',
                    },
                    {
                      label: 'Entitlement required',
                      value: data.registration.entitlementRequired
                        ? 'Yes'
                        : 'No',
                    },
                  ],
                  pinnedCurriculum: [
                    {
                      label: 'Course',
                      value: data.curriculum?.courseTitle || 'Not adopted',
                    },
                    {
                      label: 'Course version',
                      value: (
                        <code>{data.curriculum?.courseVersionId || '-'}</code>
                      ),
                    },
                    {
                      label: 'Adoption',
                      value: (
                        <code>
                          {data.curriculum?.classAdoptionId ||
                            data.curriculum?.adoptionId ||
                            '-'}
                        </code>
                      ),
                    },
                    {
                      label: 'State',
                      value: data.curriculum?.withdrawn
                        ? 'Withdrawn; existing pin preserved'
                        : data.curriculum?.pinned
                          ? 'Pinned'
                          : 'Not pinned',
                    },
                  ],
                  roster: {
                    description:
                      'Enrollment facts only. No inferred attendance, grade, completion, or academic award.',
                    caption:
                      data.roster?.complete === false
                        ? 'Only the first 1,000 people of the Class roster are shown.'
                        : 'People in this class now.',
                    ...(data.roster === null
                      ? {
                          restricted:
                            "Your access does not include this Class's learner roster.",
                        }
                      : {}),
                    empty: {
                      title: 'No placements',
                      description:
                        'Approved applications and seats are not enrollments; a completed enrollment will appear here.',
                    },
                    rows: (data.roster?.items ?? []).map((row) => ({
                      id: row.id,
                      name: `${row.givenName} ${row.familyName}`,
                      recordLinks: classRosterRecordLinks({
                        personId: row.personId,
                        classId,
                        teacher,
                        instructional,
                        organizationId: personPageOrganization(row.personId),
                      }),
                      person: row.personId,
                      status: { label: row.state, tone: 'neutral' as const },
                      mode: row.creditMode,
                    })),
                  },
                  schedule: {
                    description:
                      "Planned and actual Class-session records. Times are displayed in this browser's local timezone.",
                    caption:
                      data.schedule?.complete === false
                        ? 'Only the first 1,000 sessions of the Class are shown.'
                        : 'Authoritative occurrence state and timing for the current Class.',
                    ...(data.schedule === null
                      ? {
                          restricted:
                            "Your access does not include this Class's session schedule.",
                        }
                      : {}),
                    empty: { title: 'No scheduled occurrences' },
                    rows: (data.schedule?.items ?? []).map((row) => ({
                      id: row.id,
                      name: row.title || 'Class session',
                      ...(instructional
                        ? { href: classOccurrenceLink(row.id).href }
                        : {}),
                      status: { label: row.state, tone: 'neutral' as const },
                      planned: row.startsAt
                        ? `${formatDateTime(row.startsAt)} to ${row.endsAt ? formatDateTime(row.endsAt) : 'unspecified'}`
                        : 'Not scheduled',
                      actual: row.actualStart
                        ? `${formatDateTime(row.actualStart)}${row.actualEnd ? ` to ${formatDateTime(row.actualEnd)}` : ''}`
                        : 'Not started',
                      occurrence: row.id,
                    })),
                  },
                  tracks: {
                    description:
                      'Track choice does not replace enrollment, grade, or history.',
                    caption: 'Approved tracks this class uses.',
                    empty: {
                      title: 'No instructional tracks',
                      description:
                        'Publish an approved track for this Class when one is required.',
                    },
                    rows: data.tracks.items.map((row) => ({
                      id: row.trackAdoptionId,
                      name: row.title,
                      version: row.trackVersionId,
                      choice: row.learnerChoiceEnabled ? 'Enabled' : 'Assigned',
                      switching: row.switchingEnabled ? 'Enabled' : 'Locked',
                    })),
                  },
                },
              }
      }
    />
  );
}
