import {
  Button,
  DirectoryPage,
  DirectoryTable,
  Drawer,
  EmptyState,
  Field,
  Inline,
  Input,
  Notice,
  QueryState,
  RecordList,
  RecordRow,
  Select,
  Stack,
  StatusBadge,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useOptionalSdkQuery, useSdkQuery } from '../lib/query.js';
import {
  contactMethods,
  contactOutcomes,
  options,
  type ContactMethod,
  type ContactOutcome,
} from '../lib/school-office.js';
import {
  incidentActions,
  incidentCategories,
  momentOf,
  type Incident,
  type IncidentEntry,
  type IncidentSummary,
} from '../lib/student-care-records.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CarePages } from './care-pages.js';
import { dateField } from './school-operations.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { OperationForm, formText } from './operation-form.js';

const PAGE = 50;
const nameOf = (item: { givenName: string; familyName: string }) =>
  `${item.givenName} ${item.familyName}`;

/** Behavior incidents, what was done and family contact. A view of Student
 * services for support staff. */
export function BehaviorIncidents() {
  const { session } = useScopedSdk();
  const [query, setQuery] = useState('');
  const operationId = session?.workspace.operationId || '';
  const capabilities = session?.workspace.capabilities ?? [];
  return (
    <DirectoryPage
      frameId="main-content"
      title="Behavior"
      subtitle="Student services"
      breadcrumbs={
        <nav aria-label="Breadcrumb">
          <Link to="/student-services">Student services</Link>
        </nav>
      }
      query={query}
      onQueryChange={setQuery}
      searchLabel="Search behavior incidents"
      searchPlaceholder="Student name"
    >
      {operationId && capabilities.includes('read_student_support') ? (
        <IncidentList
          key={query}
          operationId={operationId}
          query={query}
          canWrite={capabilities.includes('write_student_support')}
        />
      ) : (
        <Notice tone="info">
          Select a program where you are a support coordinator to work with
          behavior incidents.
        </Notice>
      )}
    </DirectoryPage>
  );
}

function IncidentList({
  operationId,
  query,
  canWrite,
}: {
  operationId: string;
  query: string;
  canWrite: boolean;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const search = useDebounced(query.trim());
  const [view, setView] = useState<'open' | 'all'>('open');
  const [offset, setOffset] = useState(0);
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<IncidentSummary>();
  const incidents = useSdkQuery(
    `${scopeKey}:behavior:${operationId}:${view}:${search}:${offset}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/behavior-incidents', {
          headers,
          signal,
          params: {
            query: {
              operationId,
              view,
              limit: PAGE,
              offset,
              ...(search ? { search } : {}),
            },
          },
        }),
      ),
  );
  const columns: DirectoryColumn<IncidentSummary>[] = [
    { id: 'student', title: 'Student', render: nameOf },
    {
      id: 'when',
      title: 'When',
      render: (row) => formatDateTime(row.occurredAt),
    },
    {
      id: 'what',
      title: 'What',
      render: (row) => incidentCategories[row.category],
    },
    {
      id: 'action',
      title: 'Action taken',
      render: (row) =>
        row.lastAction ? incidentActions[row.lastAction] : 'None yet',
    },
    {
      id: 'family',
      title: 'Family',
      render: (row) => (row.familyReached ? 'Reached' : 'Not reached'),
    },
    {
      id: 'state',
      title: 'Status',
      render: (row) => (
        <StatusBadge tone={row.state === 'open' ? 'attention' : 'success'}>
          {row.state === 'open' ? 'Open' : 'Finished'}
        </StatusBadge>
      ),
    },
  ];
  return (
    <Stack>
      <Notice tone="info">
        Only support staff see this. If a child may be at risk, make a safety
        report instead.
      </Notice>
      <div className="form-grid">
        <Field label="Incidents to show">
          <Select
            value={view}
            onChange={(event) => {
              setView(event.target.value as 'open' | 'all');
              setOffset(0);
            }}
          >
            <option value="open">Open</option>
            <option value="all">Open and finished</option>
          </Select>
        </Field>
      </div>
      {canWrite ? (
        <Inline>
          <Button type="button" onClick={() => setAdding(true)}>
            Record an incident
          </Button>
        </Inline>
      ) : null}
      <DirectoryTable
        label="Behavior incidents"
        caption="Newest first."
        rows={incidents.data?.items ?? []}
        columns={columns}
        rowKey={(row) => row.incidentId}
        rowLabel={nameOf}
        loading={
          incidents.loading && !incidents.data ? 'Loading incidents.' : false
        }
        {...(incidents.error instanceof Error
          ? { error: incidents.error.message }
          : {})}
        onRetry={() => void incidents.refetch()}
        rowActions={[
          {
            id: 'open',
            label: (row: IncidentSummary) => `Open ${nameOf(row)}`,
            allowed: () => true,
            onClick: setChosen,
          },
        ]}
        empty={
          <EmptyState
            title={search ? 'No incidents match' : 'No incidents here'}
            description={
              search
                ? 'Check the spelling, or show finished incidents too.'
                : 'Incidents staff record show here.'
            }
          />
        }
      />
      <CarePages
        offset={offset}
        size={PAGE}
        total={incidents.data?.total ?? 0}
        onChange={setOffset}
      />
      {adding ? (
        <NewIncident
          operationId={operationId}
          onDone={async () => {
            setAdding(false);
            await incidents.refetch();
          }}
          onClose={() => setAdding(false)}
        />
      ) : null}
      {chosen ? (
        <IncidentDrawer
          key={chosen.incidentId}
          summary={chosen}
          canWrite={canWrite}
          onChanged={incidents.refetch}
          onClose={() => setChosen(undefined)}
        />
      ) : null}
    </Stack>
  );
}

function NewIncident({
  operationId,
  onDone,
  onClose,
}: {
  operationId: string;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const students = useOptionalSdkQuery(
    search.length > 1,
    `${scopeKey}:behavior-students:${operationId}:${search}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/behavior-incidents/students', {
          headers,
          signal,
          params: { query: { operationId, search } },
        }),
      ),
  );
  const found = search.length > 1 ? (students.data?.items ?? []) : [];
  return (
    <Drawer
      title="Record an incident"
      description="One student at a time. Do not name other students."
      open
      onClose={onClose}
    >
      <Stack>
        <Field
          label="Find the student"
          description="Type at least two letters, then choose them below."
        >
          <Input
            type="search"
            value={text}
            maxLength={100}
            onChange={(event) => setText(event.target.value)}
          />
        </Field>
        <OperationForm
          compact
          fields={[
            {
              name: 'learnerId',
              label: 'Student',
              type: 'select',
              required: true,
              options: found.map((student) => ({
                value: student.learnerId,
                label: student.gradeLevel
                  ? `${nameOf(student)} (${student.gradeLevel})`
                  : nameOf(student),
              })),
            },
            {
              name: 'occurredAt',
              label: 'When it happened',
              type: 'datetime-local',
              required: true,
            },
            {
              name: 'category',
              label: 'What kind of incident',
              type: 'select',
              required: true,
              options: options(incidentCategories),
            },
            { name: 'place', label: 'Where' },
            {
              name: 'description',
              label: 'What happened',
              description: 'Write what was seen and heard, not opinions.',
              type: 'textarea',
              required: true,
            },
          ]}
          submitLabel="Record incident"
          successLabel="Incident recorded."
          onSuccess={onDone}
          onSubmit={async (values) => {
            const place = formText(values['place']).trim();
            return unwrap(
              await client.POST('/api/v1/behavior-incidents', {
                headers,
                body: {
                  operationId,
                  learnerId: formText(values['learnerId']),
                  occurredAt: momentOf(formText(values['occurredAt'])),
                  category: formText(
                    values['category'],
                  ) as Incident['category'],
                  ...(place ? { place } : {}),
                  description: formText(values['description']).trim(),
                  idempotencyKey: values.idempotencyKey,
                },
              }),
            );
          }}
        />
      </Stack>
    </Drawer>
  );
}

function entryDetail(entry: IncidentEntry): string {
  const days = entry.startsOn
    ? entry.endsOn && entry.endsOn !== entry.startsOn
      ? `${formatDate(entry.startsOn)} to ${formatDate(entry.endsOn)}`
      : formatDate(entry.startsOn)
    : '';
  return [days, entry.note].filter(Boolean).join('. ');
}

function IncidentDrawer({
  summary,
  canWrite,
  onChanged,
  onClose,
}: {
  summary: IncidentSummary;
  canWrite: boolean;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const confirmation = useCommandConfirmation();
  const [removing, setRemoving] = useState(false);
  const { incidentId } = summary;
  const params = { path: { incidentId } };
  const incident = useSdkQuery(
    `${scopeKey}:behavior-incident:${incidentId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/behavior-incidents/{incidentId}', {
          headers,
          signal,
          params,
        }),
      ),
  );
  const refresh = [incident.refetch, onChanged];
  const data = incident.data;
  const reached = data?.entries.some((entry) => entry.outcome === 'reached');
  const acts = data?.entries.some((entry) => entry.kind === 'action');
  return (
    <Drawer
      title={nameOf(summary)}
      description={`${incidentCategories[summary.category]} · ${formatDateTime(summary.occurredAt)}`}
      size="wide"
      open
      onClose={onClose}
    >
      <QueryState
        state={queryView(incident, 'Loading this incident.')}
        onRetry={() => void incident.refetch()}
      >
        {data ? (
          <Stack>
            <p>{data.description}</p>
            <p>
              {`${data.place ? `Where: ${data.place}. ` : ''}Recorded by ${summary.reportedByName}. ${data.earlier} earlier ${data.earlier === 1 ? 'incident' : 'incidents'}.`}
            </p>
            <RecordList
              label="Actions and family contact"
              headingLevel="h3"
              presentation="plain"
              empty="Nothing recorded yet."
            >
              {data.entries.map((entry) => (
                <RecordRow
                  key={entry.entryId}
                  title={
                    entry.action
                      ? incidentActions[entry.action]
                      : `${entry.contactName ?? ''}: ${entry.outcome ? contactOutcomes[entry.outcome] : ''}`
                  }
                  context={`${formatDateTime(entry.recordedAt)}, ${entry.recordedByName}`}
                  detail={entryDetail(entry)}
                />
              ))}
            </RecordList>
            {canWrite && data.state === 'open' ? (
              <>
                <OperationForm
                  compact
                  draftKey="action"
                  fields={[
                    {
                      name: 'action',
                      label: 'What the school did',
                      type: 'select',
                      required: true,
                      options: options(incidentActions),
                    },
                    {
                      ...dateField('startsOn', 'First day'),
                      description: 'For a detention or suspension.',
                    },
                    dateField('endsOn', 'Last day'),
                    { name: 'note', label: 'Action note', type: 'textarea' },
                  ]}
                  submitLabel="Add action"
                  successLabel="Action added."
                  refresh={refresh}
                  onSubmit={async (values) => {
                    const startsOn = formText(values['startsOn']);
                    const endsOn = formText(values['endsOn']);
                    const note = formText(values['note']).trim();
                    if (endsOn && !startsOn)
                      throw new Error('Enter the first day too.');
                    return unwrap(
                      await client.POST(
                        '/api/v1/behavior-incidents/{incidentId}/actions',
                        {
                          headers,
                          params,
                          body: {
                            action: formText(values['action']) as NonNullable<
                              IncidentEntry['action']
                            >,
                            ...(startsOn ? { startsOn } : {}),
                            ...(endsOn ? { endsOn } : {}),
                            ...(note ? { note } : {}),
                            idempotencyKey: values.idempotencyKey,
                          },
                        },
                      ),
                    );
                  }}
                />
                <RecordList
                  label="Guardians"
                  headingLevel="h3"
                  presentation="plain"
                  empty="No guardian is on record."
                >
                  {data.guardians.map((guardian) => (
                    <RecordRow
                      key={guardian.personId}
                      title={guardian.name}
                      detail={guardian.phone ?? 'No phone on record'}
                    />
                  ))}
                </RecordList>
                <OperationForm
                  compact
                  draftKey="contact"
                  fields={[
                    {
                      name: 'contactName',
                      label: 'Who you contacted',
                      required: true,
                      ...(data.guardians.length === 1
                        ? { initialValue: data.guardians[0]?.name ?? '' }
                        : {}),
                    },
                    {
                      name: 'method',
                      label: 'How',
                      type: 'select',
                      required: true,
                      initialValue: 'phone',
                      options: options(contactMethods),
                    },
                    {
                      name: 'outcome',
                      label: 'Result',
                      type: 'select',
                      required: true,
                      options: options(contactOutcomes),
                    },
                    { name: 'note', label: 'What was said', type: 'textarea' },
                  ]}
                  submitLabel="Add family contact"
                  successLabel="Family contact added."
                  refresh={refresh}
                  onSubmit={async (values) => {
                    const note = formText(values['note']).trim();
                    return unwrap(
                      await client.POST(
                        '/api/v1/behavior-incidents/{incidentId}/contacts',
                        {
                          headers,
                          params,
                          body: {
                            contactName: formText(values['contactName']).trim(),
                            method: formText(values['method']) as ContactMethod,
                            outcome: formText(
                              values['outcome'],
                            ) as ContactOutcome,
                            ...(note ? { note } : {}),
                            idempotencyKey: values.idempotencyKey,
                          },
                        },
                      ),
                    );
                  }}
                />
              </>
            ) : null}
            {canWrite ? (
              <Inline>
                {data.state === 'open' ? (
                  <Button
                    type="button"
                    disabled={!acts}
                    onClick={() =>
                      confirmation.open({
                        title: 'Finish this incident?',
                        description: reached
                          ? 'Nothing more can be added after this.'
                          : 'Nothing more can be added after this. Check that the family was told.',
                        confirmLabel: 'Finish',
                        accepted: 'The incident is finished.',
                        refresh,
                        run: async () =>
                          unwrap(
                            await client.POST(
                              '/api/v1/behavior-incidents/{incidentId}/resolve',
                              { headers, params },
                            ),
                          ),
                      })
                    }
                  >
                    Finish incident
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRemoving(!removing)}
                >
                  Recorded by mistake
                </Button>
              </Inline>
            ) : null}
            {canWrite && data.state === 'open' && !acts ? (
              <p>Add what the school did before you finish.</p>
            ) : null}
            {confirmation.element}
            {removing ? (
              <OperationForm
                compact
                draftKey="remove"
                fields={[
                  {
                    name: 'reason',
                    label: 'Why it was a mistake',
                    type: 'textarea',
                    required: true,
                  },
                ]}
                submitLabel="Take off the record"
                submitTone="danger"
                onSuccess={async () => {
                  await onChanged();
                  onClose();
                }}
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/behavior-incidents/{incidentId}/remove',
                      {
                        headers,
                        params,
                        body: { reason: formText(values['reason']).trim() },
                      },
                    ),
                  )
                }
              />
            ) : null}
          </Stack>
        ) : null}
      </QueryState>
    </Drawer>
  );
}
