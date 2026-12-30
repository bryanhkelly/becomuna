import {
  Button,
  DirectoryPage,
  DirectoryTable,
  EmptyState,
  Inline,
  Input,
  Notice,
  Panel,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MutationNotice } from '../components/mutation-notice.js';
import { unwrap } from '../lib/api.js';
import { attendanceStateLabel } from '../lib/attendance-states.js';
import { formatDateTime } from '../lib/format.js';
import {
  hoursEntries,
  hoursProblem,
  startingMinutes,
  type HoursDraft,
  type HoursRow,
  type HoursSession,
} from '../lib/learning-hours.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useUrlChoice } from '../lib/url-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

/** /learning-hours: a site leader confirms the time learners spent in class. */
export function LearningHoursPage() {
  const { client, headers, scopeKey, operationId } = useScopedSdk();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useUrlChoice<'waiting' | 'confirmed'>(
    'state',
    ['waiting', 'confirmed'],
    'waiting',
  );
  const [query, setQuery] = useState('');
  const sessions = useSdkQuery(
    `${scopeKey}:learning-hours:${operationId}:${state}`,
    async (signal) => {
      return iterateCollection<HoursSession>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/learning-hours', {
              headers,
              signal,
              params: {
                query: {
                  ...(operationId ? { operationId } : {}),
                  state,
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { signal, maxPages: 10 },
      );
    },
  );
  const selected = params.get('session');
  const open = (occurrenceId: string | null) => {
    const next = new URLSearchParams(params);
    if (occurrenceId) next.set('session', occurrenceId);
    else next.delete('session');
    setParams(next, { replace: true });
  };
  const needle = query.trim().toLowerCase();
  const rows = (sessions.data?.items ?? []).filter((item) =>
    `${item.classTitle} ${item.siteName ?? ''}`.toLowerCase().includes(needle),
  );
  const columns: DirectoryColumn<HoursSession>[] = [
    { id: 'class', title: 'Class', render: (row) => row.classTitle },
    {
      id: 'when',
      title: 'Session',
      render: (row) => formatDateTime(row.startsAt),
    },
    { id: 'site', title: 'Site', render: (row) => row.siteName ?? 'No site' },
    {
      id: 'attended',
      title: 'Attended',
      align: 'end',
      render: (row) => row.attended,
    },
    state === 'waiting'
      ? {
          id: 'waiting',
          title: 'To confirm',
          align: 'end',
          render: (row) => row.waiting,
        }
      : {
          id: 'minutes',
          title: 'Minutes confirmed',
          align: 'end',
          render: (row) => row.confirmedMinutes,
        },
  ];
  return (
    <DirectoryPage
      frameId="main-content"
      title="Learning hours"
      subtitle="Confirm the time learners spent in class. Confirmed time counts toward completing a class and earning awards."
      query={query}
      onQueryChange={setQuery}
      searchLabel="Find a session"
      searchPlaceholder="Class or site"
      filters={
        <Inline>
          {(['waiting', 'confirmed'] as const).map((value) => (
            <Button
              key={value}
              type="button"
              variant={state === value ? 'secondary' : 'outline'}
              aria-pressed={state === value}
              onClick={() => setState(value)}
            >
              {value === 'waiting' ? 'To confirm' : 'Confirmed'}
            </Button>
          ))}
        </Inline>
      }
    >
      <Stack>
        {selected ? (
          <SessionHours
            key={`${scopeKey}:${selected}`}
            occurrenceId={selected}
            onClose={() => open(null)}
            onSaved={() => sessions.refetch()}
          />
        ) : null}
        <DirectoryTable
          label="Sessions"
          caption="Finished sessions you may confirm, newest first."
          rows={rows}
          columns={columns}
          rowKey={(row) => row.occurrenceId}
          rowLabel={(row) =>
            `${row.classTitle}, ${formatDateTime(row.startsAt)}`
          }
          state={queryView(sessions, 'Loading sessions.')}
          onRetry={() => void sessions.refetch()}
          {...(selected ? { currentKey: selected } : {})}
          rowActions={[
            {
              id: 'open',
              label: state === 'waiting' ? 'Review hours' : 'Open',
              allowed: () => true,
              onClick: (row) => open(row.occurrenceId),
            },
          ]}
          empty={
            <EmptyState
              title={
                state === 'waiting'
                  ? 'No sessions to confirm'
                  : 'No confirmed sessions yet'
              }
              description="Finished sessions appear here once their attendance is taken."
            />
          }
        />
        {sessions.data && !sessions.data.complete ? (
          <Notice tone="attention">There are older sessions to show.</Notice>
        ) : null}
      </Stack>
    </DirectoryPage>
  );
}

function SessionHours({
  occurrenceId,
  onClose,
  onSaved,
}: {
  occurrenceId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const path = '/api/v1/class-sessions/{occurrenceId}/learning-hours' as const;
  const roster = useSdkQuery(
    `${scopeKey}:learning-hours:session:${occurrenceId}`,
    async (signal) =>
      unwrap(
        await client.GET(path, {
          headers,
          signal,
          params: { path: { occurrenceId } },
        }),
      ),
  );
  const [draft, setDraft] = useState<HoursDraft>({});
  const [problem, setProblem] = useState<string>();
  const save = useSdkMutation<unknown>(`learning-hours:${occurrenceId}`);
  const rows = roster.data?.items ?? [];
  const own = rows.some((row) => !row.mayConfirm);
  const edit = (
    row: HoursRow,
    change: { minutes?: string; reason?: string },
  ) => {
    if (save.error || save.accepted) save.reset();
    setProblem(undefined);
    setDraft((current) => ({
      ...current,
      [row.participantId]: {
        minutes: startingMinutes(row),
        reason: '',
        ...current[row.participantId],
        ...change,
      },
    }));
  };
  const confirm = () => {
    const found = hoursProblem(rows, draft);
    setProblem(found);
    if (found) return;
    void save.execute(
      async () =>
        unwrap(
          await client.POST(path, {
            headers,
            params: { path: { occurrenceId } },
            body: { entries: hoursEntries(rows, draft) },
          }),
        ),
      { onAccepted: () => setDraft({}), refresh: [roster.refetch, onSaved] },
    );
  };
  const columns: DirectoryColumn<HoursRow>[] = [
    { id: 'learner', title: 'Learner', render: (row) => row.learnerName },
    {
      id: 'attendance',
      title: 'Attendance',
      render: (row) => attendanceStateLabel(row.attendanceState),
    },
    {
      id: 'minutes',
      title: 'Minutes',
      render: (row) =>
        row.mayConfirm ? (
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            max={1440}
            aria-label={`Minutes for ${row.learnerName}`}
            value={draft[row.participantId]?.minutes ?? startingMinutes(row)}
            disabled={save.pending}
            onChange={(event) => edit(row, { minutes: event.target.value })}
          />
        ) : (
          (row.minutes ?? 'Someone else must confirm yours')
        ),
    },
    {
      id: 'reason',
      title: 'Reason for a change',
      render: (row) =>
        row.mayConfirm ? (
          <Input
            aria-label={`Reason for ${row.learnerName}`}
            maxLength={500}
            value={draft[row.participantId]?.reason ?? ''}
            disabled={save.pending}
            onChange={(event) => edit(row, { reason: event.target.value })}
          />
        ) : null,
    },
    {
      id: 'confirmed',
      title: 'Confirmed',
      render: (row) =>
        row.waiting ? (
          row.timeId ? (
            'Attendance changed since'
          ) : (
            'Not yet'
          )
        ) : row.confirmedBy && row.confirmedAt ? (
          <Stack gap="none">
            <span>{`${row.confirmedBy}, ${formatDateTime(row.confirmedAt)}`}</span>
            {row.note ? <span>{row.note}</span> : null}
          </Stack>
        ) : (
          'Nothing to confirm'
        ),
    },
  ];
  return (
    <Panel
      title="Hours for this session"
      description="A learner who was present starts at the scheduled length. Enter the time for anyone late or there for part of it. Use 0 to remove time."
    >
      <Stack>
        <DirectoryTable
          label="Learners"
          caption="Attendance and minutes for each learner."
          rows={rows}
          columns={columns}
          rowKey={(row) => row.participantId}
          state={queryView(roster, 'Loading this session.')}
          onRetry={() => void roster.refetch()}
          empty={<EmptyState title="No attendance was taken" />}
        />
        <Notice tone="info">
          Time you confirm does not count toward an award you approved. Someone
          else needs to confirm it.
          {own ? ' You cannot confirm your own time.' : ''}
        </Notice>
        {problem ? (
          <Notice tone="attention" announcement="assertive">
            {problem}
          </Notice>
        ) : null}
        <MutationNotice
          error={save.error}
          refreshError={save.refreshError}
          accepted={save.accepted ? 'Hours confirmed.' : undefined}
        />
        <Inline>
          <Button
            type="button"
            disabled={save.pending || !rows.some((row) => row.mayConfirm)}
            onClick={confirm}
          >
            Confirm hours
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </Inline>
      </Stack>
    </Panel>
  );
}
