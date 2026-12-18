import { ClassAgePolicy } from '../components/class-age-policy.js';
import { ClassConnections } from '../components/class-connections.js';
import { ClassRegistrationLink } from '../components/class-registration-link.js';
import { formatDateTime } from '../lib/format.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  QueryState,
  RecordFacts,
  RecordHeader,
  RecordLayout,
  Panel,
  Notice,
  StatusBadge,
} from '@becomuna/brentwood';
import {
  attachExternalMeetingToEvent,
  hasWorkspaceExperience,
  iterateCollection,
} from '@becomuna/sdk';
import { useEffect, useRef } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { personField } from '../components/record-selectors.js';
import { RecordLinks } from '../components/person-record-links.js';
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
  const canManageOrganization =
    session?.workspace.capabilities.includes('manage_organization') ?? false;
  const teacher = hasWorkspaceExperience(session?.workspace, 'teacher');
  const instructional = hasWorkspaceExperience(
    session?.workspace,
    'instructional',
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
    const [registration, curriculum, roster, tracks, schedule] =
      await Promise.all([
        api.GET('/api/v1/classes/{classId}/registration', common),
        api.GET('/api/v1/classes/{classId}/curriculum', common),
        api.GET('/api/v1/classes/{classId}/roster', {
          ...common,
          params: { ...common.params, query: { limit: 99 } },
        }),
        api.GET('/api/v1/classes/{classId}/instructional-tracks', common),
        api.GET('/api/v1/classes/{classId}/schedule', {
          ...common,
          params: { ...common.params, query: { limit: 99 } },
        }),
      ]);
    return {
      registration: unwrap(registration),
      curriculum: unwrapOptional(curriculum),
      // Roster and schedule reads are narrower than the Class itself: a
      // Class manager without learner access still manages the Class.
      roster: unwrapOptional(roster),
      tracks: unwrap(tracks),
      schedule: unwrapOptional(schedule),
    };
  });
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

  if (!configured) {
    return (
      <div className="page-pad">
        <EmptyState
          title="Connect an authorized session"
          description="A Class detail requires a verified actor and operation context."
        />
      </div>
    );
  }

  return (
    <div className="page-pad">
      <QueryState
        loading={query.loading ? 'Loading the class...' : undefined}
        error={
          query.error == null ? undefined : requestErrorMessage(query.error)
        }
        onRetry={() => void query.refetch()}
      >
        <RecordLayout
          header={
            <RecordHeader
              eyebrow="Class"
              title={query.data?.registration.title || 'Class record'}
              subtitle={
                'Curriculum, registration, roster and staffing for this class.'
              }
              status={
                <StatusBadge>
                  {query.data?.registration.windowState || 'not open'}
                </StatusBadge>
              }
              actions={
                <>
                  <Button asChild variant="outline">
                    <Link to="/classes">Back to classes</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link
                      to={`/enrollments?classId=${encodeURIComponent(classId)}`}
                    >
                      Enroll learner
                    </Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link to={`/classes/${classId}/credentials`}>
                      Credentials
                    </Link>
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
            />
          }
          main={
            <div className="record-stack">
              <ClassConnections
                classId={classId}
                surface="record"
                workspace={session?.workspace}
              />
              <Panel title="Operational registration">
                <RecordFacts
                  columns={3}
                  items={[
                    {
                      label: 'Window state',
                      value:
                        query.data?.registration.windowState ||
                        'Not configured',
                    },
                    {
                      label: 'Audience',
                      value:
                        query.data?.registration.audience || 'Not configured',
                    },
                    {
                      label: 'Delivery mode',
                      value: query.data?.registration.deliveryMode || '-',
                    },
                    {
                      label: 'Capacity',
                      value: query.data?.registration.capacity ?? 'Unbounded',
                    },
                    {
                      label: 'Occupied',
                      value: query.data?.registration.occupied ?? '-',
                    },
                    {
                      label: 'Held',
                      value: query.data?.registration.held ?? '-',
                    },
                    {
                      label: 'Remaining',
                      value:
                        query.data?.registration.remaining ?? 'Not limited',
                    },
                    {
                      label: 'Sessions',
                      value: query.data?.registration.sessionCount ?? '-',
                    },
                    {
                      label: 'Entitlement required',
                      value: query.data?.registration.entitlementRequired
                        ? 'Yes'
                        : 'No',
                    },
                  ]}
                />
              </Panel>
              {canManageOrganization &&
              context.organizationId &&
              query.data?.registration.title ? (
                <ClassRegistrationLink
                  key={JSON.stringify([scopeKey, classId])}
                  classId={classId}
                  title={query.data.registration.title}
                />
              ) : null}

              <Panel
                title="Pinned curriculum"
                description="This version does not change silently when a newer curriculum is published."
              >
                <RecordFacts
                  columns={2}
                  items={[
                    {
                      label: 'Course',
                      value:
                        query.data?.curriculum?.courseTitle || 'Not adopted',
                    },
                    {
                      label: 'Course version',
                      value: (
                        <code>
                          {query.data?.curriculum?.courseVersionId || '-'}
                        </code>
                      ),
                    },
                    {
                      label: 'Adoption',
                      value: (
                        <code>
                          {query.data?.curriculum?.classAdoptionId ||
                            query.data?.curriculum?.adoptionId ||
                            '-'}
                        </code>
                      ),
                    },
                    {
                      label: 'State',
                      value: query.data?.curriculum?.withdrawn
                        ? 'Withdrawn; existing pin preserved'
                        : query.data?.curriculum?.pinned
                          ? 'Pinned'
                          : 'Not pinned',
                    },
                  ]}
                />
              </Panel>

              <Panel
                title="Roster"
                description="Enrollment facts only. No inferred attendance, grade, completion, or academic award."
              >
                {query.data?.roster === null ? (
                  <Notice tone="info">
                    Your access does not include this Class's learner roster.
                  </Notice>
                ) : (
                  <DirectoryTable
                    label="Authorized Class roster"
                    caption="People currently returned by the authoritative Class roster projection."
                    rows={query.data?.roster?.items ?? []}
                    rowKey={(row) => row.id}
                    columns={[
                      {
                        id: 'person',
                        title: 'Learner',
                        render: (row) => (
                          <div className="page-stack">
                            <strong>
                              {row.givenName} {row.familyName}
                            </strong>
                            <RecordLinks
                              links={classRosterRecordLinks({
                                personId: row.personId,
                                classId,
                                teacher,
                                instructional,
                              })}
                              label={`Records for ${row.givenName} ${row.familyName}`}
                            />
                          </div>
                        ),
                      },
                      {
                        id: 'personId',
                        title: 'Person ID',
                        render: (row) => <code>{row.personId}</code>,
                      },
                      {
                        id: 'state',
                        title: 'State',
                        render: (row) => <StatusBadge>{row.state}</StatusBadge>,
                      },
                      {
                        id: 'mode',
                        title: 'Mode',
                        render: (row) => row.creditMode,
                      },
                    ]}
                    empty={
                      <EmptyState
                        title="No placements"
                        description="Approved applications and seats are not enrollments; a completed enrollment will appear here."
                      />
                    }
                  />
                )}
              </Panel>

              <Panel
                title="Instructional schedule"
                description="Planned and actual Class-session records. Times are displayed in this browser's local timezone."
              >
                {query.data?.schedule === null ? (
                  <Notice tone="info">
                    Your access does not include this Class's session schedule.
                  </Notice>
                ) : (
                  <DirectoryTable
                    label="Authorized Class schedule"
                    caption="Authoritative occurrence state and timing for the current Class."
                    rows={query.data?.schedule?.items ?? []}
                    rowKey={(row) => row.id}
                    columns={[
                      {
                        id: 'session',
                        title: 'Session',
                        render: (row) => {
                          const title = row.title || 'Class session';
                          if (!instructional) return <strong>{title}</strong>;
                          const sessionLink = classOccurrenceLink(row.id);
                          return (
                            <Link to={sessionLink.href}>
                              <strong>{title}</strong>
                            </Link>
                          );
                        },
                      },
                      {
                        id: 'state',
                        title: 'State',
                        render: (row) => <StatusBadge>{row.state}</StatusBadge>,
                      },
                      {
                        id: 'planned',
                        title: 'Planned',
                        render: (row) =>
                          row.startsAt
                            ? `${formatDateTime(row.startsAt)} to ${row.endsAt ? formatDateTime(row.endsAt) : 'unspecified'}`
                            : 'Not scheduled',
                      },
                      {
                        id: 'actual',
                        title: 'Actual',
                        render: (row) =>
                          row.actualStart
                            ? `${formatDateTime(row.actualStart)}${row.actualEnd ? ` to ${formatDateTime(row.actualEnd)}` : ''}`
                            : 'Not started',
                      },
                      {
                        id: 'id',
                        title: 'Occurrence',
                        render: (row) => <code>{row.id}</code>,
                      },
                    ]}
                    empty={<EmptyState title="No scheduled occurrences" />}
                  />
                )}
              </Panel>

              <Panel
                title="Instructional tracks"
                description="Track choice does not replace enrollment, grade, or history."
              >
                <DirectoryTable
                  label="Class instructional tracks"
                  caption="Approved tracks this class uses."
                  rows={query.data?.tracks.items ?? []}
                  rowKey={(row) => row.trackAdoptionId}
                  columns={[
                    {
                      id: 'title',
                      title: 'Track',
                      render: (row) => <strong>{row.title}</strong>,
                    },
                    {
                      id: 'version',
                      title: 'Version',
                      render: (row) => <code>{row.trackVersionId}</code>,
                    },
                    {
                      id: 'choice',
                      title: 'Learner choice',
                      render: (row) =>
                        row.learnerChoiceEnabled ? 'Enabled' : 'Assigned',
                    },
                    {
                      id: 'switch',
                      title: 'Switching',
                      render: (row) =>
                        row.switchingEnabled ? 'Enabled' : 'Locked',
                    },
                  ]}
                  empty={
                    <EmptyState
                      title="No instructional tracks"
                      description="Publish an approved track for this Class when one is required."
                    />
                  }
                />
              </Panel>
            </div>
          }
          rail={
            <div className="rail-stack">
              <ClassAgePolicy classId={classId} />
              <Panel title="Registration window">
                <OperationForm
                  compact
                  fields={[
                    {
                      name: 'open',
                      label: 'Registration open',
                      required: true,
                      type: 'checkbox',
                      initialValue:
                        query.data?.registration.windowState === 'open',
                    },
                    {
                      name: 'audience',
                      label: 'Audience',
                      required: true,
                      type: 'select',
                      initialValue: query.data?.registration.audience || 'open',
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
              </Panel>
              <Panel
                id="assign-staff"
                title="Assign instructional staff"
                description="Choose a staff member who already has a program staff placement."
              >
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
                              ? new Date(
                                  formText(values['validTo']),
                                ).toISOString()
                              : null,
                          },
                        },
                      ),
                    )
                  }
                />
              </Panel>
              <Panel
                title="Schedule a Class occurrence"
                description="Schedule an authorized Class Session. Organization managers may optionally attach an existing Zoom, Teams, or Google Meet link without creating a separate Class or enrollment."
              >
                {canManageOrganization && grantedMeetings.error ? (
                  <Notice tone="attention">
                    Shared meeting options could not be loaded. Refresh before
                    selecting a national or partner meeting.
                  </Notice>
                ) : null}
                {grantedMeetings.data?.complete === false ? (
                  <Notice tone="attention">
                    Only part of the shared meeting catalog was loaded. Refresh
                    or narrow the list before choosing a meeting.
                  </Notice>
                ) : null}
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
                            label:
                              'Zoom, Teams, or Google Meet link (optional)',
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
                                  label: 'Or use an authorized shared meeting',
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
                        'This shared meeting is no longer available. Refresh and select an authorized meeting.',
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
                          endsAt: new Date(
                            String(values['endsAt']),
                          ).toISOString(),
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
              </Panel>
              <Panel
                title="Reserve instruction room"
                description="Use an exact accepted space ID. Reservation state does not prove actual staff or learner presence."
              >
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
              </Panel>
              <Panel
                title="Reschedule occurrence"
                description="Expected start and end provide conflict protection; the server applies the change."
              >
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
              </Panel>
              <Panel
                title="Cancel occurrence"
                description="Cancellation changes schedule state only. It does not invent attendance or grade outcomes."
              >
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
              </Panel>
              <Panel
                title="Versioned consent policy"
                description="Learners or authorized representatives accept consent through their own persona workflow."
              >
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
              </Panel>
              <Panel title="Publish instructional track">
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
                            switchingEnabled: Boolean(
                              values['switchingEnabled'],
                            ),
                            idempotencyKey: String(values['idempotencyKey']),
                          },
                        },
                      ),
                    )
                  }
                  refresh={[query.refetch]}
                />
              </Panel>
            </div>
          }
        />
      </QueryState>
    </div>
  );
}
