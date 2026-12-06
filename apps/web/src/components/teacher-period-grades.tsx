import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Select,
  StatusBadge,
  Textarea,
  WorkspaceNotice,
  WorkspacePanel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Checkpoint =
  paths['/api/v1/classes/{classId}/teacher-grade-checkpoints']['get']['responses'][200]['content']['application/json']['items'][number];
type Grade =
  paths['/api/v1/classes/{classId}/teacher-grade-checkpoints/{checkpointId}/preview']['get']['responses'][200]['content']['application/json']['items'][number];

function PeriodPreview({
  classId,
  checkpointId,
}: {
  classId: string;
  checkpointId: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const path = { classId, checkpointId };
  const preview = useSdkQuery(
    `${scopeKey}:teacher-period:${classId}:${checkpointId}`,
    (signal) =>
      iterateCollection<Grade>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/teacher-grade-checkpoints/{checkpointId}/preview',
              {
                headers,
                signal,
                params: {
                  path,
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const items = preview.data?.items ?? [];
  const available = items.filter(
    (row) => row.state === 'ready' || row.state === 'correction_ready',
  );
  const rows = available.filter((row) => selected[row.id] === row.previewToken);
  const correction = rows.some((row) => row.state === 'correction_ready');
  const staleSelection = Object.keys(selected).length !== rows.length;
  function select(next: Record<string, string>) {
    setSelected(next);
    setRequestKey(crypto.randomUUID());
    setNotice(undefined);
    setError(undefined);
  }
  const columns: DirectoryColumn<Grade>[] = [
    { id: 'learner', title: 'Learner', render: (row) => row.learnerName },
    {
      id: 'grade',
      title: 'Calculated grade',
      render: (row) => {
        const grade = row.result?.['grade'];
        const percent = row.result?.['percentage'];
        return typeof grade === 'string' && typeof percent === 'number'
          ? `${grade} (${percent}%)`
          : 'Unavailable';
      },
    },
    {
      id: 'status',
      title: 'Status',
      render: (row) => (
        <StatusBadge>{row.state.replaceAll('_', ' ')}</StatusBadge>
      ),
    },
    {
      id: 'blockers',
      title: 'Evidence to resolve',
      render: (row) =>
        row.blockers.length ? (
          <ul>
            {row.blockers.map((blocker, i) => (
              <li key={`${blocker.itemId ?? 'policy'}:${i}`}>
                {blocker.title ? `${blocker.title}: ` : ''}
                {blocker.reason.replaceAll('_', ' ')}
              </li>
            ))}
          </ul>
        ) : (
          'None'
        ),
    },
    {
      id: 'select',
      title: 'Selection',
      render: (row) =>
        row.state === 'ready' || row.state === 'correction_ready' ? (
          <Button
            size="sm"
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => {
              const next = { ...selected };
              if (next[row.id]) delete next[row.id];
              else next[row.id] = row.previewToken;
              select(next);
            }}
          >
            {selected[row.id] ? 'Remove' : 'Select'}
          </Button>
        ) : (
          'Unavailable'
        ),
    },
  ];
  async function finalize() {
    if (
      pending ||
      staleSelection ||
      !rows.length ||
      rows.length > 100 ||
      (correction && !reason.trim())
    )
      return;
    setPending(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const result = unwrap(
        await client.POST(
          '/api/v1/classes/{classId}/teacher-grade-checkpoints/{checkpointId}/finalization',
          {
            headers,
            params: { path },
            body: {
              idempotencyKey: requestKey,
              rows: rows.map((row) => ({
                enrollmentId: row.id,
                previewToken: row.previewToken,
                reason: row.state === 'correction_ready' ? reason.trim() : null,
              })),
            },
          },
        ),
      );
      setSelected({});
      setRequestKey(crypto.randomUUID());
      setReason('');
      setNotice(
        `${result.finalized.length} Class grades finalized for registrar review.`,
      );
      await preview.refetch();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Finalization failed. No partial batch is accepted.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <WorkspacePanel
      title="Grade readiness and finalization"
      description="The server calculates the grade from the approved policy and released, current evidence. Finalization does not issue an official academic record."
    >
      {error ? <WorkspaceNotice tone="danger">{error}</WorkspaceNotice> : null}
      {notice ? (
        <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
      ) : null}
      {staleSelection ? (
        <WorkspaceNotice tone="attention">
          Selected evidence changed. Clear selection and review again.
        </WorkspaceNotice>
      ) : null}
      {preview.data && !preview.data.complete ? (
        <WorkspaceNotice tone="attention">
          Additional authorized learners may exist.
        </WorkspaceNotice>
      ) : null}
      <DirectoryTable
        label="Teacher period grade preview"
        caption="Authorized learner evidence and grade readiness"
        rows={items}
        columns={columns}
        rowKey={(row) => row.id}
        loading={preview.loading ? 'Reviewing evidence.' : false}
        {...(preview.error instanceof Error
          ? { error: preview.error.message }
          : {})}
        onRetry={() => void preview.refetch()}
        empty={<EmptyState title="No authorized academic grade rows" />}
      />
      {correction ? (
        <Field label="Correction reason" required>
          <Textarea
            value={reason}
            disabled={pending}
            onChange={(event) => {
              setReason(event.target.value);
              setRequestKey(crypto.randomUUID());
            }}
          />
        </Field>
      ) : null}
      <div className="action-row">
        <Button
          variant="outline"
          type="button"
          disabled={pending || available.length === 0}
          onClick={() =>
            select(
              Object.fromEntries(
                available
                  .filter((row) => row.state === 'ready')
                  .slice(0, 100)
                  .map((row) => [row.id, row.previewToken]),
              ),
            )
          }
        >
          Select ready grades (up to 100)
        </Button>
        <Button
          variant="outline"
          type="button"
          disabled={pending}
          onClick={() => select({})}
        >
          Clear
        </Button>
        <Button
          variant="outline"
          type="button"
          disabled={pending}
          onClick={() => {
            select({});
            void preview.refetch();
          }}
        >
          Refresh evidence
        </Button>
        <Button
          type="button"
          loading={pending}
          disabled={
            pending ||
            staleSelection ||
            preview.loading ||
            Boolean(preview.error) ||
            !rows.length ||
            rows.length > 100 ||
            (correction && !reason.trim())
          }
          onClick={() => void finalize()}
        >
          Finalize selected ({rows.length})
        </Button>
      </div>
    </WorkspacePanel>
  );
}

export function TeacherPeriodGrades({ classId }: { classId: string }) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [selected, setSelected] = useState('');
  const checkpoints = useSdkQuery(
    `${scopeKey}:teacher-period-checkpoints:${classId}`,
    (signal) =>
      iterateCollection<Checkpoint>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/teacher-grade-checkpoints',
              {
                headers,
                signal,
                params: {
                  path: { classId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
  const items = checkpoints.data?.items ?? [];
  return (
    <div className="page-stack">
      <WorkspacePanel
        title="Period grades"
        description="Select an academic checkpoint configured by your institution."
      >
        {checkpoints.error instanceof Error ? (
          <WorkspaceNotice tone="danger">
            {checkpoints.error.message}
          </WorkspaceNotice>
        ) : null}
        {checkpoints.loading ? <p>Loading academic checkpoints.</p> : null}
        <Field label="Grading checkpoint">
          <Select
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Choose checkpoint</option>
            {items.map((row) => (
              <option key={row.id} value={row.id}>
                {row.periodTitle} · {row.title}
              </option>
            ))}
          </Select>
        </Field>
        {!checkpoints.loading && !items.length && !checkpoints.error ? (
          <EmptyState title="No configured academic checkpoints" />
        ) : null}
        {checkpoints.data && !checkpoints.data.complete ? (
          <WorkspaceNotice tone="attention">
            Additional checkpoints may exist.
          </WorkspaceNotice>
        ) : null}
      </WorkspacePanel>
      {items.some((row) => row.id === selected) ? (
        <PeriodPreview
          key={selected}
          classId={classId}
          checkpointId={selected}
        />
      ) : null}
    </div>
  );
}
