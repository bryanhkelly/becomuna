import { inStartOrder } from '../lib/calendar-span.js';
import { useClashCheck } from '../lib/use-clash-check.js';
import { timeZoneLabel, workspaceTimeZone } from '../lib/calendar-time.js';
import { usePersonPageOrganization } from '../lib/person-names.js';
import { useAddressName } from '../lib/use-address-name.js';
import { ClassAgePolicy } from '../components/class-age-policy.js';
import { StudyGroupParticipationPolicy } from '../components/study-group-participation-policy.js';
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
import { choiceField, type RecordChoice } from '../components/record-choice.js';
import { ClassDates } from '../components/class-dates.js';
import { placeText } from '../lib/class-dates.js';
import { ClassStaffAssignment } from '../components/class-staff-assignment.js';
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
import { FavoriteButton } from '../components/favorite-button.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { historyTab } from '../components/record-history.js';
import { RelatedRecords } from '../components/related-records.js';
import {
  deadlineText,
  openDateFields,
  opensLater,
  readOpenDates,
} from '../lib/registration-dates.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';

export function ClassDetailPage() {
  const { classId = '' } = useParams();
  // A person record hands off here with the staff member already chosen.
  const [search] = useSearchParams();
  const staffPersonId = search.get('staffPersonId') ?? '';
  const { context, configured, client: api } = useApiContext();
  const { session, scopeKey } = useSession();
  // A session is planned on the clock of the place it happens in.
  const placeZone = workspaceTimeZone(session?.workspace);
  const acceptClashes = useClashCheck(
    { client: api, context },
    classId,
    placeZone,
  );
  const personPageOrganization = usePersonPageOrganization();
  const canManageOrganization =
    session?.workspace.capabilities.includes('manage_organization') ?? false;
  const teacher = hasWorkspaceExperience(session?.workspace, 'teacher');
  const instructional = hasWorkspaceExperience(
    session?.workspace,
    'instructional',
  );
  const schedules =
    session?.workspace.capabilities.includes('write_catalog') ?? false;
  // The API checks authority again for this class.
  const canManageCompletion =
    session?.workspace.capabilities.some(
      (item) => item === 'write_enrollment' || item === 'manage_completion',
    ) ?? false;
  const canSchedule =
    session?.workspace.capabilities.includes('write_catalog') ?? false;
  const chosenSessions = useRef(new Map<string, RecordChoice>());
  const [selectedTab, setSelectedTab] = useState(
    search.get('tab') === 'dates' ? 'dates' : 'overview',
  );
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
  const shortcut = query.data?.registration.title
    ? { kind: 'class' as const, id: classId }
    : undefined;
  useRecordRecentDestination(useRecentDestinationScope(), shortcut);
  useEffect(() => {
    if (!staffPersonId || !query.data) return;
    document.getElementById('assign-staff')?.scrollIntoView({ block: 'start' });
  }, [staffPersonId, query.data]);

  const data = query.data;
  const registrationDates = data?.registration.dates;
  // Registration that opens later is open as far as staff are concerned.
  const registrationSet =
    data?.registration.windowState === 'open' ||
    data?.registration.windowState === 'scheduled';
  const scheduledSession = choiceField(
    { name: 'occurrenceId', label: 'Session', required: true },
    session?.workspace.organizationId ?? '',
    'class_session',
    {
      relatedId: classId,
      timeZone: placeZone,
      onRecord: (record) => {
        if (record) chosenSessions.current.set(record.id, record);
      },
    },
  );
  // A change names the times shown when the session was chosen, so a change
  // made meanwhile is refused rather than overwritten.
  const expectedTimes = (values: Record<string, unknown>) => {
    const chosen = chosenSessions.current.get(formText(values['occurrenceId']));
    if (!chosen?.occursAt || !chosen.reference)
      throw new Error('Choose the session again.');
    return {
      expectedStart: chosen.occursAt,
      expectedEnd: new Date(chosen.reference).toISOString(),
    };
  };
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
          <FavoriteButton record={shortcut} />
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
      agePolicy={
        <>
          <ClassAgePolicy classId={classId} />
          {canManageOrganization ? (
            <StudyGroupParticipationPolicy classId={classId} />
          ) : null}
        </>
      }
      rail={<RelatedRecords kind="class" recordId={classId} />}
      additionalTabs={[
        ...(canManageCompletion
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
          : []),
        ...(canSchedule &&
        data &&
        data.registration.deliveryMode !== 'self_paced'
          ? [
              {
                id: 'dates',
                label: 'Class dates',
                content:
                  selectedTab === 'dates' ? (
                    <ClassDates
                      key={`${scopeKey}:${classId}`}
                      classId={classId}
                      organizationId={session?.workspace.organizationId ?? ''}
                      operationId={session?.workspace.operationId ?? undefined}
                      timeZone={placeZone}
                      refresh={query.refetch}
                    />
                  ) : null,
              },
            ]
          : []),
        ...(data ? [historyTab('class', classId, selectedTab)] : []),
      ]}
      management={{
        registrationWindow: {
          form: (
            <OperationForm
              compact
              draftKey={JSON.stringify([
                registrationSet,
                data?.registration.audience,
                registrationDates,
              ])}
              fields={[
                {
                  name: 'open',
                  label: 'Registration open',
                  required: true,
                  type: 'checkbox',
                  initialValue: registrationSet,
                },
                {
                  name: 'audience',
                  label: 'Who can register',
                  description:
                    'For a program that takes applications, choose people with an accepted offer. Otherwise anyone can register without applying.',
                  required: true,
                  type: 'select',
                  initialValue: data?.registration.audience || 'open',
                  options: [
                    {
                      value: 'enrolled',
                      label: 'People already enrolled in the program',
                    },
                    {
                      value: 'invited',
                      label: 'People with an accepted offer',
                    },
                    { value: 'open', label: 'Anyone' },
                  ],
                },
                ...(registrationDates
                  ? openDateFields({
                      timeZone: registrationDates.timeZone,
                      // Registration that closed starts over without dates.
                      opensAt: registrationSet
                        ? registrationDates.opensAt
                        : null,
                      closesAt: registrationSet
                        ? registrationDates.closesAt
                        : null,
                    })
                  : []),
              ]}
              submitLabel="Set registration"
              onSubmit={async (values) => {
                const open = Boolean(values['open']);
                const read =
                  open && registrationDates
                    ? readOpenDates(values, registrationDates.timeZone)
                    : undefined;
                if (read && 'error' in read) throw new Error(read.error);
                return unwrap(
                  await api.POST('/api/v1/classes/{classId}/registration', {
                    params: { path: { classId } },
                    headers: apiHeaders(context),
                    body: {
                      open,
                      audience: String(values['audience']) as
                        'enrolled' | 'invited' | 'open',
                      ...(read ? { dates: read } : {}),
                      idempotencyKey: String(values['idempotencyKey']),
                    },
                  }),
                );
              }}
              refresh={[query.refetch]}
            />
          ),
        },
        staffAssignment: {
          form: (
            <ClassStaffAssignment
              classId={classId}
              handoffPersonId={staffPersonId}
              timeZone={placeZone}
              refresh={query.refetch}
            />
          ),
        },
        sessionScheduling: {
          notices: meetingNotices,
          form: (
            <OperationForm
              compact
              fields={[
                choiceField(
                  {
                    name: 'calendarId',
                    label: "Calendar (the school's own if left empty)",
                  },
                  session?.workspace.organizationId ?? '',
                  'class_calendar',
                  { relatedId: classId },
                ),
                { name: 'title', label: 'Session title', required: true },
                {
                  name: 'startsAt',
                  label: 'Starts at',
                  required: true,
                  type: 'datetime-local',
                  description: `In ${timeZoneLabel(placeZone)}.`,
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
              submitLabel="Schedule session"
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
                const time = {
                  startsAt: localDateTimeInstant(values['startsAt'], placeZone),
                  endsAt: localDateTimeInstant(values['endsAt'], placeZone),
                };
                const session = unwrap(
                  await api.POST('/api/v1/classes/{classId}/sessions', {
                    params: { path: { classId } },
                    headers: apiHeaders(context),
                    body: {
                      occurrenceId: ids.occurrenceId,
                      eventId: ids.eventId,
                      ...(formText(values['calendarId'])
                        ? { calendarId: formText(values['calendarId']) }
                        : {}),
                      title: String(values['title']),
                      ...time,
                      acceptedClashes: await acceptClashes(
                        'Schedule session',
                        time,
                      ),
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
                scheduledSession,
                choiceField(
                  { name: 'spaceId', label: 'Room', required: true },
                  session?.workspace.organizationId ?? '',
                  'class_room',
                  { relatedId: classId },
                ),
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
                scheduledSession,
                {
                  name: 'startsAt',
                  label: 'New start',
                  required: true,
                  type: 'datetime-local',
                  description: `In ${timeZoneLabel(placeZone)}.`,
                },
                {
                  name: 'endsAt',
                  label: 'New end',
                  required: true,
                  type: 'datetime-local',
                },
              ]}
              submitLabel="Reschedule"
              onSubmit={async (values) => {
                const occurrenceId = String(values['occurrenceId']);
                const time = {
                  startsAt: localDateTimeInstant(values['startsAt'], placeZone),
                  endsAt: localDateTimeInstant(values['endsAt'], placeZone),
                };
                return unwrap(
                  await api.POST(
                    '/api/v1/class-sessions/{occurrenceId}/reschedule',
                    {
                      params: { path: { occurrenceId } },
                      headers: apiHeaders(context),
                      body: {
                        ...expectedTimes(values),
                        ...time,
                        acceptedClashes: await acceptClashes('Reschedule', {
                          ...time,
                          occurrenceId,
                        }),
                      },
                    },
                  ),
                );
              }}
              refresh={[query.refetch]}
            />
          ),
        },
        cancellation: {
          form: (
            <OperationForm
              compact
              fields={[scheduledSession]}
              submitLabel="Cancel session"
              submitTone="danger"
              confirm={() => ({
                title: 'Cancel this session?',
                description:
                  'It leaves the calendar, gives its room back, and everyone in the class is told. A cancelled session cannot be brought back; you would plan a new one.',
              })}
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
                        ...expectedTimes(values),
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
                      label: 'Registration',
                      value:
                        data.registration.windowState === 'open'
                          ? 'Open'
                          : data.registration.windowState === 'scheduled'
                            ? 'Opens later'
                            : 'Not open',
                    },
                    ...(registrationDates?.opensAt &&
                    opensLater(registrationDates)
                      ? [
                          {
                            label: 'Registration opens',
                            value: deadlineText(
                              registrationDates.opensAt,
                              registrationDates.timeZone,
                            ),
                          },
                        ]
                      : []),
                    ...(registrationDates?.closesAt
                      ? [
                          {
                            label: registrationSet
                              ? 'Registration closes'
                              : 'Registration closed',
                            value: deadlineText(
                              registrationDates.closesAt,
                              registrationDates.timeZone,
                            ),
                          },
                        ]
                      : []),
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
                      label: 'State',
                      value: data.curriculum?.withdrawn
                        ? 'Withdrawn. This class keeps its version.'
                        : data.curriculum?.pinned
                          ? 'Kept at the version it chose'
                          : 'Not chosen yet. Find the course under Curriculum, or a licensed one in the Marketplace, then choose Use in a class.',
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
                            "Your access does not include this Class's learner roster. Who registered is listed under Enrollment.",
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
                    description: `Planned and actual sessions of this class. Times are in ${timeZoneLabel(placeZone)}.`,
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
                    rows: inStartOrder(data.schedule?.items ?? []).map(
                      (row) => ({
                        id: row.id,
                        name: row.title || 'Class session',
                        ...(instructional || schedules
                          ? { href: classOccurrenceLink(row.id).href }
                          : {}),
                        status: { label: row.state, tone: 'neutral' as const },
                        planned: row.startsAt
                          ? `${formatDateTime(row.startsAt, { timeZone: placeZone })} to ${row.endsAt ? formatDateTime(row.endsAt, { timeZone: placeZone }) : 'unspecified'}${row.place ? ` · ${placeText(row.place)}` : ''}`
                          : 'Not scheduled',
                        actual: row.actualStart
                          ? `${formatDateTime(row.actualStart, { timeZone: placeZone })}${row.actualEnd ? ` to ${formatDateTime(row.actualEnd, { timeZone: placeZone })}` : ''}`
                          : 'Not started',
                        occurrence: row.id,
                      }),
                    ),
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
