import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Select,
  Stack,
  StatusBadge,
  Textarea,
  Notice,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import {
  gradePreviewKey,
  refreshClassGradebook,
} from '../lib/class-grade-queries.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';

import { useSdkQuery } from '../lib/query.js';

import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { Link } from 'react-router-dom';
import { ClassResultSetup } from './class-result-setup.js';
import { MutationNotice } from './mutation-notice.js';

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
  const { client, headers, scopeKey } = useScopedSdk();
  const path = { classId, checkpointId };
  const preview = useSdkQuery(
    gradePreviewKey(scopeKey, classId, checkpointId),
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
  type Finalization =
    paths['/api/v1/classes/{classId}/teacher-grade-checkpoints/{checkpointId}/finalization']['post']['responses'][200]['content']['application/json'];
  const mutation = useSdkMutation<Finalization>();
  const { pending, error, refreshError, result } = mutation;
  const notice = result
    ? `${result.finalized.length} ${result.finalized.length === 1 ? 'grade' : 'grades'} finalized.`
    : undefined;
  const items = preview.data?.items ?? [];
  const available = items.filter(
    (row) => row.state === 'ready' || row.state === 'correction_ready',
  );
  const rows = available.filter((row) => selected[row.id] === row.previewToken);
  const correction = rows.some((row) => row.state === 'correction_ready');
  const staleSelection = Object.keys(selected).length !== rows.length;
  function select(next: Record<string, string>) {
    setSelected(next);
    mutation.reset();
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
    await mutation.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.POST(
            '/api/v1/classes/{classId}/teacher-grade-checkpoints/{checkpointId}/finalization',
            {
              headers,
              params: { path },
              body: {
                idempotencyKey,
                rows: rows.map((row) => ({
                  enrollmentId: row.id,
                  previewToken: row.previewToken,
                  reason:
                    row.state === 'correction_ready' ? reason.trim() : null,
                })),
              },
            },
          ),
        ),
      {
        onAccepted: () => {
          setSelected({});
          setReason('');
        },
        refresh: [
          preview.refetch,
          () => refreshClassGradebook(scopeKey, classId),
        ],
      },
    );
  }

  return (
    <Panel
      title="Grade readiness and finalization"
      description="Grades are worked out from released work and the grading policy. Finalizing a grade does not add it to the official record."
    >
      <MutationNotice error={error} refreshError={refreshError} />
      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {staleSelection ? (
        <Notice tone="attention">
          Selected evidence changed. Clear selection and review again.
        </Notice>
      ) : null}
      {preview.data && !preview.data.complete ? (
        <Notice tone="attention">More learners may exist.</Notice>
      ) : null}
      <DirectoryTable
        label="Teacher period grade preview"
        caption="Learners, their work and whether a grade is ready"
        rows={items}
        columns={columns}
        rowKey={(row) => row.id}
        loading={preview.loading ? 'Reviewing evidence.' : false}
        {...(preview.error instanceof Error
          ? { error: preview.error.message }
          : {})}
        onRetry={() => void preview.refetch()}
        empty={<EmptyState title="No grades yet" />}
      />
      {correction ? (
        <Field label="Correction reason" required>
          <Textarea
            value={reason}
            disabled={pending}
            onChange={(event) => {
              setReason(event.target.value);
              mutation.reset();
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
    </Panel>
  );
}

export function TeacherPeriodGrades({ classId }: { classId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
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
    <Stack>
      <Link to={`/teaching/classes/${classId}?view=grades`}>
        Open the gradebook
      </Link>
      <ClassResultSetup classId={classId} onSaved={checkpoints.refetch} />
      <Panel
        title="Final grades"
        description="Choose the class result, or a grading period your institution set up."
      >
        {checkpoints.error instanceof Error ? (
          <Notice tone="danger">{checkpoints.error.message}</Notice>
        ) : null}
        {checkpoints.loading ? <p>Loading grades to finalize.</p> : null}
        <Field label="Grade to finalize">
          <Select
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Choose a grade</option>
            {items.map((row) => (
              <option key={row.id} value={row.id}>
                {row.periodTitle} · {row.title}
              </option>
            ))}
          </Select>
        </Field>
        {!checkpoints.loading && !items.length && !checkpoints.error ? (
          <EmptyState title="No grades to finalize yet" />
        ) : null}
        {checkpoints.data && !checkpoints.data.complete ? (
          <Notice tone="attention">More may exist.</Notice>
        ) : null}
      </Panel>
      {items.some((row) => row.id === selected) ? (
        <PeriodPreview
          key={selected}
          classId={classId}
          checkpointId={selected}
        />
      ) : null}
    </Stack>
  );
}
