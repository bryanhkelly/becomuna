import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Input,
  Select,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import {
  classroomEvidencePeriod,
  classroomEvidenceSessions,
  classroomRunEvidence,
} from '../lib/classroom-evidence.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { recordPath } from '../lib/record-routes.js';

type Session =
  paths['/api/v1/facilitated-sessions']['get']['responses'][200]['content']['application/json']['items'][number];

type EvidenceRow = {
  session: Session;
  counts: ReturnType<typeof classroomRunEvidence>;
  status: string;
};

const MAX_SESSIONS = 100;

export function ClassroomEvidenceReport({
  sessions,
  complete,
}: {
  sessions: Session[];
  complete: boolean;
}) {
  const fieldId = useId();
  const { scopeKey } = useSession();
  const [start, setStart] = useState('');
  const [site, setSite] = useState('');
  const [selection, setSelection] = useState<{
    start: string;
    site: string;
  }>();
  const siteIds = [
    ...new Set(sessions.flatMap((row) => (row.siteId ? [row.siteId] : []))),
  ].sort();
  const selected = selection
    ? classroomEvidenceSessions(
        sessions,
        complete,
        selection.start,
        selection.site,
      )
    : null;
  const period = selection && classroomEvidencePeriod(selection.start);
  return (
    <Panel
      title="Four-week Classroom Connect evidence"
      description="Assigned sessions, released activities and recorded participant responses in an authorized workspace."
    >
      <p>
        Choose a local start date. The period covers 28 calendar days, using
        scheduled session start. Responses are formative evidence, not
        attendance, completion, unique learners across sessions or grades.
      </p>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (complete && classroomEvidencePeriod(start)) {
            setSelection({ start, site });
          }
        }}
      >
        <Field label="Period start" required>
          <Input
            id={fieldId + '-start'}
            type="date"
            required
            value={start}
            onChange={(event) => {
              setStart(event.target.value);
              setSelection(undefined);
            }}
          />
        </Field>
        <Field label="Site">
          <Select
            id={fieldId + '-site'}
            value={site}
            onChange={(event) => {
              setSite(event.target.value);
              setSelection(undefined);
            }}
          >
            <option value="">
              All assigned sites and unassigned locations
            </option>
            {siteIds.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </Select>
        </Field>
        <div>
          <Button
            type="submit"
            disabled={!complete || !classroomEvidencePeriod(start)}
          >
            Load classroom evidence
          </Button>
        </div>
      </form>
      {!complete ? (
        <Notice tone="attention">
          The assigned session collection is incomplete. Evidence counts are
          withheld.
        </Notice>
      ) : selection && !selected ? (
        <Notice tone="attention">
          The selected period or session collection is inconsistent.
        </Notice>
      ) : selected && selected.length > MAX_SESSIONS ? (
        <Notice tone="attention">
          More than 100 sessions match. Select a specific site; no partial
          totals will be presented.
        </Notice>
      ) : selected && selection && period ? (
        <ClassroomEvidenceRows
          key={
            scopeKey +
            ':' +
            selection.start +
            ':' +
            selection.site +
            ':' +
            selected.map((row) => row.id + ':' + row.runId).join(',')
          }
          sessions={selected}
          startsAt={period.startsAt}
          endsAt={period.endsAt}
        />
      ) : null}
    </Panel>
  );
}

function ClassroomEvidenceRows({
  sessions,
  startsAt,
  endsAt,
}: {
  sessions: Session[];
  startsAt: string;
  endsAt: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const query = useSdkQuery(
    scopeKey + ':classroom-evidence:' + startsAt + ':' + endsAt,
    async (signal) => {
      const rows: EvidenceRow[] = [];
      for (let offset = 0; offset < sessions.length; offset += 4) {
        signal.throwIfAborted();
        const batch = await Promise.all(
          sessions.slice(offset, offset + 4).map(async (session) => {
            if (!session.runId) {
              return { session, counts: null, status: 'No recorded run' };
            }
            try {
              const state = unwrap(
                await client.GET('/api/v1/class-runs/{runId}/classroom', {
                  headers,
                  signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
                  params: { path: { runId: session.runId } },
                }),
              );
              const counts = classroomRunEvidence(session, state);
              return {
                session,
                counts,
                status: counts ? 'Source read' : 'Incomplete or unavailable',
              };
            } catch {
              signal.throwIfAborted();
              return { session, counts: null, status: 'Source unavailable' };
            }
          }),
        );
        rows.push(...batch);
      }
      return { rows, readAt: new Date().toISOString() };
    },
  );
  const data = query.loading || query.error ? undefined : query.data;
  return (
    <>
      <p>
        Period: {formatDate(startsAt)} to {formatDate(endsAt)} (exclusive).
      </p>
      {data && (
        <p>
          Read at {formatDateTime(data.readAt)}.{' '}
          {data.rows.filter((row) => row.counts !== null).length} of{' '}
          {data.rows.length} assigned occurrences have readable run evidence.
        </p>
      )}
      <Notice tone="info">
        The classroom source returns at most 50 releases per run. Counts are
        withheld at that limit or when source validation fails. Response counts
        include assisted and direct responses; historical device counts and
        unique learners are not available in this projection.
      </Notice>
      <DirectoryTable
        label="Classroom Connect session evidence"
        caption="One row per assigned session occurrence; no cross-session learner totals."
        rows={data?.rows ?? []}
        rowKey={(row) => row.session.id}
        columns={[
          {
            id: 'session',
            title: 'Session',
            render: (row) => (
              <Link
                to={recordPath({
                  kind: 'session',
                  occurrenceId: row.session.id,
                })}
              >
                {row.session.title}
              </Link>
            ),
          },
          {
            id: 'date',
            title: 'Scheduled start',
            render: (row) => formatDateTime(row.session.startsAt),
          },
          {
            id: 'releases',
            title: 'Released activities',
            render: (row) => row.counts?.releases ?? 'Unavailable',
          },
          {
            id: 'closed',
            title: 'Closed activities',
            render: (row) => row.counts?.closed ?? 'Unavailable',
          },
          {
            id: 'responses',
            title: 'Participant-activity responses',
            render: (row) =>
              row.counts?.participantActivityResponses ?? 'Unavailable',
          },
          {
            id: 'coverage',
            title: 'Coverage',
            render: (row) => row.status,
          },
        ]}
        loading={query.loading ? 'Loading authorized run evidence.' : false}
        {...(query.error ? { error: 'Classroom evidence unavailable.' } : {})}
        empty={<EmptyState title="No matching assigned sessions" />}
        onRetry={() => void query.refetch()}
      />
      <Button
        type="button"
        variant="outline"
        onClick={() => void query.refetch()}
      >
        Refresh classroom evidence
      </Button>
    </>
  );
}
