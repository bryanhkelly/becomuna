import {
  Button,
  EmptyState,
  QueryState,
  RecordFacts,
  StatusBadge,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { apiHeaders, createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import {
  formText,
  OperationForm,
  type OperationField,
} from './operation-form.js';

type Settings =
  paths['/api/v1/classes/{classId}/study-groups/{groupId}/settings']['put']['requestBody']['content']['application/json'];
type MemberAction =
  paths['/api/v1/classes/{classId}/study-groups/{groupId}/membership-actions']['post']['requestBody']['content']['application/json']['action'];
type RosterItem = {
  id: string;
  givenName: string;
  familyName: string;
  state: string;
};
type Group =
  paths['/api/v1/classes/{classId}/study-groups']['get']['responses'][200]['content']['application/json']['items'][number];

const kinds = [
  { value: 'study_circle', label: 'Study circle' },
  { value: 'exam_preparation', label: 'Exam preparation' },
  { value: 'tutoring', label: 'Tutoring' },
  { value: 'project_team', label: 'Project team' },
  { value: 'peer_learning', label: 'Peer learning' },
] as const;

function settingsFields(initial?: {
  title: string;
  description: string;
  groupKind: string;
  capacity: number;
}): OperationField[] {
  return [
    {
      name: 'title',
      label: 'Group name',
      required: true,
      initialValue: initial?.title || '',
    },
    {
      name: 'description',
      label: 'Purpose',
      type: 'textarea',
      initialValue: initial?.description || '',
    },
    {
      name: 'groupKind',
      label: 'Group type',
      type: 'select',
      required: true,
      options: kinds,
      initialValue: initial?.groupKind || 'study_circle',
    },
    {
      name: 'capacity',
      label: 'Capacity (1–200)',
      type: 'number',
      required: true,
      initialValue: initial?.capacity || 20,
    },
  ];
}

function settingsBody(
  values: Record<string, unknown>,
): Omit<Settings, 'expectedRevision'> {
  const capacity = Number(values['capacity']);
  const groupKind = kinds.find(
    (item) => item.value === values['groupKind'],
  )?.value;
  if (
    !groupKind ||
    !Number.isInteger(capacity) ||
    capacity < 1 ||
    capacity > 200
  ) {
    throw new Error(
      'Choose a group type and a whole-number capacity from 1 to 200.',
    );
  }
  return {
    title: formText(values['title']),
    description: formText(values['description']),
    groupKind,
    capacity,
    idempotencyKey: formText(values['idempotencyKey']),
  };
}

function dateTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
function iso(value: unknown) {
  const date = new Date(formText(value));
  if (!Number.isFinite(date.getTime()))
    throw new Error('Choose a valid date and time.');
  return date.toISOString();
}
function errorOf(value: unknown) {
  return value instanceof Error ? value.message : undefined;
}

export function StudyGroupsPanel({
  classId,
  enrollmentId,
  staff = false,
  roster = [],
}: {
  classId: string;
  enrollmentId?: string;
  staff?: boolean;
  roster?: RosterItem[];
}) {
  const { scopeKey } = useSession();
  const { context } = useApiContext();
  const client = useMemo(() => createApi(context), [context]);
  const headers = apiHeaders(context);
  const [selected, setSelected] = useState('');
  const common = { headers, params: { path: { classId } } };
  const query = useSdkQuery(
    `${scopeKey}:study-groups:${classId}:${staff}`,
    async (signal) => {
      const [groups, invitations, requests] = await Promise.all([
        iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET('/api/v1/classes/{classId}/study-groups', {
                ...common,
                signal,
                params: {
                  ...common.params,
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              }),
            ),
          { signal },
        ),
        staff
          ? Promise.resolve({ items: [], complete: true })
          : iterateCollection(
              async (cursor) =>
                unwrap(
                  await client.GET(
                    '/api/v1/classes/{classId}/study-group-invitations',
                    {
                      ...common,
                      signal,
                      params: {
                        ...common.params,
                        query: { limit: 99, ...(cursor ? { cursor } : {}) },
                      },
                    },
                  ),
                ),
              { signal },
            ),
        iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET(
                '/api/v1/classes/{classId}/study-group-creation-requests',
                {
                  ...common,
                  signal,
                  params: {
                    ...common.params,
                    query: { limit: 99, ...(cursor ? { cursor } : {}) },
                  },
                },
              ),
            ),
          { signal },
        ),
      ]);
      return { groups, invitations, requests };
    },
  );
  const refresh = () => void query.refetch();
  const chosen = query.data?.groups.items.find(
    (group) => group.groupId === selected,
  );
  const nameOf = (id: string) => {
    const item = roster.find((row) => row.id === id);
    return item ? `${item.givenName} ${item.familyName}` : 'Class participant';
  };
  return (
    <QueryState
      loading={query.loading ? 'Loading authorized study groups.' : undefined}
      error={errorOf(query.error)}
      onRetry={refresh}
    >
      <div className="page-stack">
        <WorkspacePanel
          title="Study groups"
          description="Private, class-based collaboration. Participation is separate from academic credit and official attendance."
        >
          {query.data &&
          (!query.data.groups.complete ||
            !query.data.invitations.complete ||
            !query.data.requests.complete) ? (
            <WorkspaceNotice tone="info">
              Some results could not be loaded. Refresh before making decisions
              based on this list.
            </WorkspaceNotice>
          ) : null}
          {query.data?.groups.items.length === 0 ? (
            <EmptyState
              title="No study groups yet"
              description="Accepted memberships and groups you manage will appear here."
            />
          ) : null}
          {query.data?.groups.items.map((group) => (
            <WorkspacePanel
              key={group.groupId}
              title={group.title}
              description={group.canManage ? 'Managed group' : 'Your group'}
            >
              <StatusBadge>{group.state}</StatusBadge>
              <div className="action-row">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setSelected(group.groupId)}
                >
                  {chosen?.groupId === group.groupId
                    ? 'Selected group'
                    : 'Open group'}
                </Button>
              </div>
            </WorkspacePanel>
          ))}
        </WorkspacePanel>
        {!staff ? (
          <WorkspacePanel
            title="Invitations"
            description="An invitation does not grant access until you accept and all eligibility requirements are satisfied."
          >
            {query.data?.invitations.items.length === 0 ? (
              <p>No pending invitations.</p>
            ) : null}
            {query.data?.invitations.items.map((invite) => (
              <WorkspacePanel key={invite.memberId} title={invite.title}>
                <OperationForm
                  compact
                  fields={[
                    {
                      name: 'action',
                      label: 'Response',
                      type: 'select',
                      required: true,
                      options: [
                        { value: 'accept', label: 'Accept invitation' },
                        { value: 'decline', label: 'Decline invitation' },
                      ],
                    },
                  ]}
                  submitLabel="Respond"
                  onSubmit={async (values) =>
                    unwrap(
                      await client.POST(
                        '/api/v1/classes/{classId}/study-groups/{groupId}/membership-actions',
                        {
                          headers,
                          params: {
                            path: { classId, groupId: invite.groupId },
                          },
                          body: {
                            enrollmentId: invite.enrollmentId,
                            memberId: invite.memberId,
                            action:
                              values['action'] === 'accept' ? 'accept' : 'decline',
                            idempotencyKey: formText(values['idempotencyKey']),
                          },
                        },
                      ),
                    )
                  }
                  onSuccess={refresh}
                />
              </WorkspacePanel>
            ))}
          </WorkspacePanel>
        ) : null}
        {staff ? (
          <WorkspacePanel title="Create a group">
            <OperationForm
              fields={[{ name: 'title', label: 'Group name', required: true }]}
              submitLabel="Create group"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST('/api/v1/classes/{classId}/study-groups', {
                    ...common,
                    body: {
                      title: formText(values['title']),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  }),
                )
              }
              onSuccess={refresh}
            />
          </WorkspacePanel>
        ) : enrollmentId ? (
          <WorkspacePanel
            title="Propose a group"
            description="A teacher must approve your proposal before invitations are issued."
          >
            <OperationForm
              fields={settingsFields()}
              submitLabel="Submit proposal"
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/classes/{classId}/study-group-creation-requests',
                    {
                      ...common,
                      body: { ...settingsBody(values), enrollmentId },
                    },
                  ),
                )
              }
              onSuccess={refresh}
            />
          </WorkspacePanel>
        ) : null}
        <WorkspacePanel title={staff ? 'Group proposals' : 'Your proposals'}>
          {query.data?.requests.items.length === 0 ? (
            <p>No proposals.</p>
          ) : null}
          {query.data?.requests.items.map((item) => (
            <WorkspacePanel
              key={item.requestId}
              title={item.title}
              description={item.description}
            >
              <RecordFacts
                columns={2}
                items={[
                  {
                    label: 'Type',
                    value:
                      kinds.find((kind) => kind.value === item.groupKind)
                        ?.label || item.groupKind,
                  },
                  { label: 'Capacity', value: item.capacity },
                  { label: 'Status', value: item.state },
                  ...(staff
                    ? [{ label: 'Requester', value: nameOf(item.enrollmentId) }]
                    : []),
                ]}
              />
              {item.decisionReason ? <p>{item.decisionReason}</p> : null}
              {item.state === 'requested' ? (
                <OperationForm
                  compact
                  fields={[
                    {
                      name: 'action',
                      label: 'Decision',
                      type: 'select',
                      required: true,
                      options: staff
                        ? [
                            { value: 'approve', label: 'Approve' },
                            { value: 'reject', label: 'Reject' },
                          ]
                        : [{ value: 'withdraw', label: 'Withdraw' }],
                    },
                    {
                      name: 'reason',
                      label: 'Reason',
                      required: true,
                      type: 'textarea',
                    },
                  ]}
                  submitLabel="Record decision"
                  onSubmit={async (values) => {
                    const action = staff
                      ? values['action'] === 'approve'
                        ? 'approve'
                        : 'reject'
                      : 'withdraw';
                    return unwrap(
                      await client.POST(
                        '/api/v1/classes/{classId}/study-group-creation-requests/{requestId}/decision',
                        {
                          headers,
                          params: {
                            path: { classId, requestId: item.requestId },
                          },
                          body: {
                            action,
                            reason: formText(values['reason']),
                            idempotencyKey: formText(values['idempotencyKey']),
                          },
                        },
                      ),
                    );
                  }}
                  onSuccess={refresh}
                />
              ) : null}
            </WorkspacePanel>
          ))}
        </WorkspacePanel>
        {chosen ? (
          <GroupWorkspace
            key={`${scopeKey}:${classId}:${chosen.groupId}`}
            group={chosen}
            roster={roster}
            refreshDirectory={refresh}
          />
        ) : null}
      </div>
    </QueryState>
  );
}

function GroupWorkspace({
  group,
  roster,
  refreshDirectory,
}: {
  group: Group;
  roster: RosterItem[];
  refreshDirectory: () => void;
}) {
  const { classId, groupId } = group;
  const { scopeKey } = useSession();
  const { context } = useApiContext();
  const client = useMemo(() => createApi(context), [context]);
  const headers = apiHeaders(context);
  const common = { headers, params: { path: { classId, groupId } } };
  const query = useSdkQuery(
    `${scopeKey}:study-group-detail:${classId}:${groupId}`,
    async (signal) => {
      const [detail, members, sessions, posts, calendars] = await Promise.all([
        client
          .GET('/api/v1/classes/{classId}/study-groups/{groupId}', {
            ...common,
            signal,
          })
          .then(unwrap),
        iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET(
                '/api/v1/classes/{classId}/study-groups/{groupId}/memberships',
                {
                  ...common,
                  signal,
                  params: {
                    ...common.params,
                    query: { limit: 99, ...(cursor ? { cursor } : {}) },
                  },
                },
              ),
            ),
          { signal },
        ),
        iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET(
                '/api/v1/classes/{classId}/study-groups/{groupId}/sessions',
                {
                  ...common,
                  signal,
                  params: {
                    ...common.params,
                    query: { limit: 99, ...(cursor ? { cursor } : {}) },
                  },
                },
              ),
            ),
          { signal },
        ),
        iterateCollection(
          async (cursor) =>
            unwrap(
              await client.GET(
                '/api/v1/classes/{classId}/study-groups/{groupId}/posts',
                {
                  ...common,
                  signal,
                  params: {
                    ...common.params,
                    query: { limit: 99, ...(cursor ? { cursor } : {}) },
                  },
                },
              ),
            ),
          { signal },
        ),
        group.canManage
          ? iterateCollection(
              async (cursor) =>
                unwrap(
                  await client.GET(
                    '/api/v1/classes/{classId}/study-group-calendars',
                    {
                      headers,
                      signal,
                      params: {
                        path: { classId },
                        query: { limit: 99, ...(cursor ? { cursor } : {}) },
                      },
                    },
                  ),
                ),
              { signal },
            )
          : Promise.resolve({ items: [], complete: true }),
      ]);
      return { detail, members, sessions, posts, calendars };
    },
  );
  const data = query.data;
  const manage = Boolean(data?.detail.canManage);
  const active = data?.detail.state === 'active';
  const refresh = () => {
    void query.refetch();
    refreshDirectory();
  };
  const nameOf = (id: string) => {
    const item = roster.find((row) => row.id === id);
    return item ? `${item.givenName} ${item.familyName}` : 'Class participant';
  };
  async function memberAction(
    action: MemberAction,
    enrollmentId: string,
    memberId: string | undefined,
    values: Record<string, unknown>,
  ) {
    return unwrap(
      await client.POST(
        '/api/v1/classes/{classId}/study-groups/{groupId}/membership-actions',
        {
          ...common,
          body: {
            action,
            enrollmentId,
            ...(memberId ? { memberId } : {}),
            idempotencyKey: formText(values['idempotencyKey']),
          },
        },
      ),
    );
  }
  return (
    <QueryState
      loading={query.loading ? 'Loading selected study group.' : undefined}
      error={errorOf(query.error)}
      onRetry={refresh}
    >
      {data ? (
        <div className="page-stack">
          <WorkspacePanel
            title={data.detail.title}
            description={data.detail.description}
          >
            <RecordFacts
              columns={3}
              items={[
                { label: 'Status', value: data.detail.state },
                {
                  label: 'Group type',
                  value:
                    kinds.find((item) => item.value === data.detail.groupKind)
                      ?.label || data.detail.groupKind,
                },
                {
                  label: 'Memberships',
                  value: `${data.detail.activeMembers} / ${data.detail.capacity}`,
                },
              ]}
            />
            {manage && active ? (
              <OperationForm
                key={data.detail.settingsRevision}
                fields={settingsFields(data.detail)}
                submitLabel="Save group settings"
                onSubmit={async (values) =>
                  unwrap(
                    await client.PUT(
                      '/api/v1/classes/{classId}/study-groups/{groupId}/settings',
                      {
                        ...common,
                        body: {
                          ...settingsBody(values),
                          expectedRevision: data.detail.settingsRevision,
                        },
                      },
                    ),
                  )
                }
                onSuccess={refresh}
              />
            ) : null}
          </WorkspacePanel>
          <WorkspacePanel title={manage ? 'Memberships' : 'Your membership'}>
            {manage && active ? (
              <OperationForm
                compact
                fields={[
                  {
                    name: 'enrollment',
                    label: 'Invite active class learner',
                    type: 'select',
                    required: true,
                    options: roster
                      .filter(
                        (item) =>
                          item.state === 'active' &&
                          !data.members.items.some(
                            (member) =>
                              member.enrollmentId === item.id &&
                              ['active', 'invited'].includes(member.state),
                          ),
                      )
                      .map((item) => ({
                        value: item.id,
                        label: nameOf(item.id),
                      })),
                  },
                ]}
                submitLabel="Send invitation"
                onSubmit={(values) =>
                  memberAction(
                    'invite',
                    formText(values['enrollment']),
                    undefined,
                    values,
                  )
                }
                onSuccess={refresh}
              />
            ) : null}
            {data.members.items.map((member) => (
              <WorkspacePanel
                key={member.memberId}
                title={manage ? nameOf(member.enrollmentId) : 'Your membership'}
                description={member.state}
              >
                {active &&
                ((manage && ['active', 'invited'].includes(member.state)) ||
                  (!manage && member.state === 'active')) ? (
                  <OperationForm
                    compact
                    fields={[
                      {
                        name: 'confirm',
                        label: manage
                          ? 'Confirm revocation'
                          : 'Confirm departure',
                        type: 'checkbox',
                      },
                    ]}
                    submitLabel={manage ? 'Revoke membership' : 'Leave group'}
                    submitTone="danger"
                    onSubmit={(values) => {
                      if (!values['confirm'])
                        throw new Error('Confirm this membership change.');
                      return memberAction(
                        manage ? 'revoke' : 'leave',
                        member.enrollmentId,
                        member.memberId,
                        values,
                      );
                    }}
                    onSuccess={refresh}
                  />
                ) : null}
              </WorkspacePanel>
            ))}
          </WorkspacePanel>
          <WorkspacePanel
            title="Sessions"
            description="Times are shown in your local timezone. Scheduled sessions appear on authorized personal calendars."
          >
            {manage && active ? (
              <OperationForm
                fields={[
                  {
                    name: 'calendar',
                    label: 'Calendar',
                    type: 'select',
                    required: true,
                    options: data.calendars.items.map((item) => ({
                      value: item.calendarId,
                      label: `${item.name} (${item.timezone})`,
                    })),
                  },
                  { name: 'title', label: 'Session title', required: true },
                  { name: 'agenda', label: 'Agenda', type: 'textarea' },
                  {
                    name: 'start',
                    label: 'Start (local time)',
                    type: 'datetime-local',
                    required: true,
                  },
                  {
                    name: 'end',
                    label: 'End (local time)',
                    type: 'datetime-local',
                    required: true,
                  },
                ]}
                submitLabel="Schedule session"
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/classes/{classId}/study-groups/{groupId}/sessions',
                      {
                        ...common,
                        body: {
                          calendarId: formText(values['calendar']),
                          title: formText(values['title']),
                          agenda: formText(values['agenda']),
                          startsAt: iso(values['start']),
                          endsAt: iso(values['end']),
                          idempotencyKey: formText(values['idempotencyKey']),
                        },
                      },
                    ),
                  )
                }
                onSuccess={refresh}
              />
            ) : null}
            {data.sessions.items.length === 0 ? (
              <p>No sessions scheduled.</p>
            ) : null}
            {data.sessions.items.map((item) => (
              <WorkspacePanel
                key={item.occurrenceId}
                title={item.title}
                description={`${dateTime(item.startsAt)} – ${dateTime(item.endsAt)} · ${item.state}`}
              >
                {item.agenda ? <p>{item.agenda}</p> : null}
                {manage && item.state === 'scheduled' && item.headEventId ? (
                  <OperationForm
                    key={item.headEventId}
                    compact
                    fields={[
                      {
                        name: 'action',
                        label: 'Session change',
                        type: 'select',
                        required: true,
                        options: [
                          { value: 'reschedule', label: 'Reschedule' },
                          { value: 'cancel', label: 'Cancel' },
                          { value: 'complete', label: 'Complete' },
                        ],
                      },
                      {
                        name: 'start',
                        label: 'New start (reschedule only)',
                        type: 'datetime-local',
                      },
                      {
                        name: 'end',
                        label: 'New end (reschedule only)',
                        type: 'datetime-local',
                      },
                      { name: 'reason', label: 'Reason', required: true },
                    ]}
                    submitLabel="Apply session change"
                    onSubmit={async (values) => {
                      const action =
                        values['action'] === 'reschedule'
                          ? 'reschedule'
                          : values['action'] === 'complete'
                            ? 'complete'
                            : 'cancel';
                      if (!item.headEventId)
                        throw new Error(
                          'Refresh the session before making a change.',
                        );
                      return unwrap(
                        await client.POST(
                          '/api/v1/classes/{classId}/study-groups/{groupId}/sessions/{occurrenceId}/transitions',
                          {
                            headers,
                            params: {
                              path: {
                                classId,
                                groupId,
                                occurrenceId: item.occurrenceId,
                              },
                            },
                            body: {
                              action,
                              expectedHead: item.headEventId,
                              reason: formText(values['reason']),
                              idempotencyKey: formText(values['idempotencyKey']),
                              ...(action === 'reschedule'
                                ? {
                                    startsAt: iso(values['start']),
                                    endsAt: iso(values['end']),
                                  }
                                : {}),
                            },
                          },
                        ),
                      );
                    }}
                    onSuccess={refresh}
                  />
                ) : null}
                {item.state !== 'cancelled' ? (
                  <AttendancePanel
                    classId={classId}
                    groupId={groupId}
                    occurrenceId={item.occurrenceId}
                    manage={manage}
                    started={Date.parse(item.startsAt) <= Date.now()}
                    members={data.members.items
                      .filter((member) => member.state === 'active')
                      .map((member) => ({
                        id: member.memberId,
                        label: nameOf(member.enrollmentId),
                      }))}
                  />
                ) : null}
              </WorkspacePanel>
            ))}
          </WorkspacePanel>
          <WorkspacePanel
            title="Discussion"
            description="Messages are visible only to authorized group participants and staff."
          >
            {active ? (
              <OperationForm
                compact
                fields={[
                  {
                    name: 'body',
                    label: 'Message',
                    type: 'textarea',
                    required: true,
                  },
                ]}
                submitLabel="Post message"
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/classes/{classId}/study-groups/{groupId}/posts',
                      {
                        ...common,
                        body: {
                          body: formText(values['body']),
                          idempotencyKey: formText(values['idempotencyKey']),
                        },
                      },
                    ),
                  )
                }
                onSuccess={refresh}
              />
            ) : null}
            {!data.posts.complete ? (
              <WorkspaceNotice tone="info">
                Only part of the discussion could be loaded. Earlier or later
                messages may be missing.
              </WorkspaceNotice>
            ) : data.posts.items.length === 0 ? (
              <WorkspaceNotice tone="info">No messages yet.</WorkspaceNotice>
            ) : null}
            {[...data.posts.items]
              .sort(
                (a, b) =>
                  Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
                  a.postId.localeCompare(b.postId),
              )
              .map((post) => (
                <WorkspacePanel
                  key={post.postId}
                  title={post.isOwn ? 'You' : post.authorName}
                  description={`${dateTime(post.createdAt)}${post.hidden ? ' · Hidden by moderation' : ''}`}
                >
                  <p>{post.body}</p>
                  {manage && !post.hidden ? (
                    <OperationForm
                      compact
                      fields={[
                        {
                          name: 'reason',
                          label: 'Moderation reason',
                          required: true,
                        },
                      ]}
                      submitLabel="Hide message"
                      submitTone="danger"
                      onSubmit={async (values) =>
                        unwrap(
                          await client.POST(
                            '/api/v1/classes/{classId}/study-groups/{groupId}/posts/{postId}/moderation',
                            {
                              headers,
                              params: {
                                path: { classId, groupId, postId: post.postId },
                              },
                              body: {
                                reason: formText(values['reason']),
                                idempotencyKey: formText(values['idempotencyKey']),
                              },
                            },
                          ),
                        )
                      }
                      onSuccess={refresh}
                    />
                  ) : null}
                </WorkspacePanel>
              ))}
          </WorkspacePanel>
          {manage && active ? (
            <WorkspacePanel
              title="Close group"
              description="Scheduled sessions must be resolved first. Historical participation is retained."
            >
              <OperationForm
                compact
                fields={[
                  { name: 'reason', label: 'Closure reason', required: true },
                ]}
                submitLabel="Close study group"
                submitTone="danger"
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/classes/{classId}/study-groups/{groupId}/closure',
                      {
                        ...common,
                        body: {
                          reason: formText(values['reason']),
                          idempotencyKey: formText(values['idempotencyKey']),
                        },
                      },
                    ),
                  )
                }
                onSuccess={refresh}
              />
            </WorkspacePanel>
          ) : null}
        </div>
      ) : null}
    </QueryState>
  );
}

function AttendancePanel({
  classId,
  groupId,
  occurrenceId,
  manage,
  started,
  members,
}: {
  classId: string;
  groupId: string;
  occurrenceId: string;
  manage: boolean;
  started: boolean;
  members: { id: string; label: string }[];
}) {
  const { scopeKey } = useSession();
  const { context } = useApiContext();
  const client = useMemo(() => createApi(context), [context]);
  const common = {
    headers: apiHeaders(context),
    params: { path: { classId, groupId, occurrenceId } },
  };
  const query = useSdkQuery(
    `${scopeKey}:study-group-attendance:${groupId}:${occurrenceId}`,
    async (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/study-groups/{groupId}/sessions/{occurrenceId}/attendance',
              {
                ...common,
                signal,
                params: {
                  ...common.params,
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      ),
  );
  return (
    <QueryState
      loading={query.loading ? 'Loading observed attendance.' : undefined}
      error={errorOf(query.error)}
      onRetry={() => void query.refetch()}
    >
      {query.data?.items.map((item) => (
        <p key={item.attendanceId}>
          {manage
            ? members.find((member) => member.id === item.memberId)?.label ||
              'Former member'
            : 'Your attendance'}
          : {item.state} (revision {item.revision})
        </p>
      ))}
      {manage && started && query.data?.complete ? (
        <OperationForm
          compact
          fields={[
            {
              name: 'member',
              label: 'Participant',
              type: 'select',
              required: true,
              options: members.map((member) => ({
                value: member.id,
                label: member.label,
              })),
            },
            {
              name: 'state',
              label: 'Observed attendance',
              type: 'select',
              required: true,
              options: [
                { value: 'present', label: 'Present' },
                { value: 'absent', label: 'Absent' },
                { value: 'excused', label: 'Excused' },
              ],
            },
            {
              name: 'reason',
              label: 'Correction reason (required for changes)',
            },
          ]}
          submitLabel="Record attendance"
          onSubmit={async (values) => {
            const memberId = formText(values['member']);
            const previous = query.data?.items.find(
              (item) => item.memberId === memberId,
            );
            return unwrap(
              await client.POST(
                '/api/v1/classes/{classId}/study-groups/{groupId}/sessions/{occurrenceId}/attendance',
                {
                  ...common,
                  body: {
                    memberId,
                    ...(previous
                      ? { attendanceId: previous.attendanceId }
                      : {}),
                    expectedRevision: previous?.revision || 0,
                    state:
                      values['state'] === 'present'
                        ? 'present'
                        : values['state'] === 'excused'
                          ? 'excused'
                          : 'absent',
                    ...(formText(values['reason'])
                      ? { reason: formText(values['reason']) }
                      : {}),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                },
              ),
            );
          }}
          onSuccess={() => void query.refetch()}
        />
      ) : null}
    </QueryState>
  );
}
