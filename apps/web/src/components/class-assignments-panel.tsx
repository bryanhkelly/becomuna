import {
  Button,
  EmptyState,
  QueryState,
  WorkspaceNotice,
  WorkspacePanel,
  StatusBadge,
  FileSelectionField,
  Textarea,
  Field,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import type { Assignment, Submission } from '../lib/learner-data.js';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSession } from '../lib/session.js';
import { useSdkQuery } from '../lib/query.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import { apiHeaders } from '../lib/api.js';
type Client = ReturnType<typeof createApi>;
type Headers = ReturnType<typeof apiHeaders>;

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function AssignmentFiles({
  classId,
  assignmentId,
}: {
  classId: string;
  assignmentId: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const files = useSdkQuery(
    `${scopeKey}:assignment-files:${classId}:${assignmentId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/classes/{classId}/assignments/{assignmentId}/files',
          {
            headers,
            signal,
            params: { path: { classId, assignmentId } },
          },
        ),
      ),
  );
  async function download(assetId: string) {
    const result = unwrap(
      await client.POST(
        '/api/v1/classes/{classId}/assignments/{assignmentId}/files/{assetId}/download',
        {
          headers,
          params: { path: { classId, assignmentId, assetId } },
        },
      ),
    );
    window.open(result.url, '_blank', 'noopener,noreferrer');
  }
  return (
    <QueryState
      loading={files.loading ? 'Loading assignment resources.' : undefined}
      error={files.error instanceof Error ? files.error.message : undefined}
      onRetry={() => void files.refetch()}
    >
      <div className="inline-actions">
        {files.data?.items.map((file) => (
          <Button
            key={file.assetId}
            type="button"
            variant="outline"
            onClick={() => void download(file.assetId)}
          >
            Open resource ({file.contentType})
          </Button>
        ))}
        {!files.data?.items.length ? (
          <span>No authorized assignment files.</span>
        ) : null}
      </div>
    </QueryState>
  );
}

async function uploadAttachment(
  client: Client,
  headers: Headers,
  operationId: string,
  assignmentRevisionId: string,
  file: File,
): Promise<string> {
  const digest = Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', await file.arrayBuffer()),
    ),
  )
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
  const begin = unwrap(
    await client.POST('/api/v1/files/uploads/batch', {
      headers,
      body: {
        operationId,
        files: [
          {
            contentType: file.type || 'application/octet-stream',
            size: file.size,
            sha256: digest,
            idempotencyKey: requestId(),
            assignmentRevisionId,
          },
        ],
      },
    }),
  );
  const upload = begin.items[0];
  if (!upload?.upload)
    throw new Error('No authorized upload target was returned.');
  const response = await fetch(upload.upload.url, {
    method: 'PUT',
    headers: upload.upload.headers,
    body: file,
  });
  if (!response.ok) throw new Error('The file upload was not accepted.');
  unwrap(
    await client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
      {
        headers,
        params: { path: { operationId, uploadId: upload.uploadId } },
      },
    ),
  );
  return upload.uploadId;
}

function AssignmentSubmission({
  classId,
  assignment,
  submissions,
  refresh,
}: {
  classId: string;
  assignment: Assignment;
  submissions: Submission[];
  refresh: () => Promise<void>;
}) {
  const { context } = useApiContext();
  const { headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [response, setResponse] = useState('');
  const [file, setFile] = useState<File>();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const own = submissions.filter(
    (item) => item.assignmentId === assignment.assignmentId,
  );

  async function submit() {
    setPending(true);
    setError(undefined);
    try {
      const uploadIds = file
        ? [
            await uploadAttachment(
              client,
              headers,
              context.operationId,
              assignment.revisionId,
              file,
            ),
          ]
        : [];
      const result = unwrap(
        await client.POST('/api/v1/assignments/{assignmentId}/submissions', {
          headers,
          params: { path: { assignmentId: assignment.assignmentId } },
          body: {
            response: { text: response },
            ...(uploadIds.length ? { uploadIds } : {}),
            idempotencyKey: requestId(),
          },
        }),
      );
      setResponse('');
      setFile(undefined);
      setNotice(`Submission ${result.submissionId} is ${result.state}.`);
      await refresh();
    } catch (cause) {
      setError(
        messageOf(
          cause,
          'The submission could not be created. Your draft is retained.',
        ),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <WorkspacePanel
      title={assignment.title}
      description={
        assignment.dueAt ? `Due ${dateTime(assignment.dueAt)}` : 'No due date'
      }
    >
      <p>{assignment.instructions}</p>
      <AssignmentFiles
        classId={classId}
        assignmentId={assignment.assignmentId}
      />
      {own.length ? (
        <div className="page-stack">
          {own.map((item) => (
            <p key={item.id}>
              Submission <code>{item.id}</code>:{' '}
              <StatusBadge>{item.state}</StatusBadge>
              {item.releasedAt ? `, released ${dateTime(item.releasedAt)}` : ''}
            </p>
          ))}
        </div>
      ) : (
        <p>No owned submission is currently returned.</p>
      )}
      {!context.operationId ? (
        <WorkspaceNotice tone="attention">
          A file attachment requires a selected operation. Text-only submission
          remains available through the server.
        </WorkspaceNotice>
      ) : null}
      <div className="form-stack">
        <Field label="Submission response">
          <Textarea
            value={response}
            onChange={(event) => setResponse(event.target.value)}
          />
        </Field>
        <FileSelectionField
          label="Attachment"
          file={file ?? null}
          onChange={(selected) => setFile(selected ?? undefined)}
          disabled={!context.operationId}
        />
        <div>
          <Button
            type="button"
            onClick={() => void submit()}
            loading={pending}
            disabled={!response.trim() && !file}
          >
            Submit assignment
          </Button>
        </div>
        {notice ? (
          <WorkspaceNotice tone="success">{notice}</WorkspaceNotice>
        ) : null}
        {error ? (
          <WorkspaceNotice tone="danger" announcement="assertive">
            {error}
          </WorkspaceNotice>
        ) : null}
      </div>
    </WorkspacePanel>
  );
}

export function AssignmentsPanel({ classId }: { classId: string }) {
  const { context } = useApiContext();
  const { session, headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const data = useSdkQuery(
    `${scopeKey}:assignments:${classId}`,
    async (signal) => {
      const [assignments, submissions] = await Promise.all([
        client.GET('/api/v1/classes/{classId}/assignments', {
          headers,
          signal,
          params: { path: { classId }, query: { limit: 99 } },
        }),
        client.GET('/api/v1/classes/{classId}/submissions', {
          headers,
          signal,
          params: { path: { classId }, query: { limit: 99 } },
        }),
      ]);
      return {
        assignments: unwrap(assignments).items,
        submissions: unwrap(submissions).items.filter(
          (item) =>
            item.learnerPersonId === session?.context.representedPersonId,
        ),
      };
    },
  );
  return (
    <QueryState
      loading={
        data.loading ? 'Loading assignments and your submissions.' : undefined
      }
      error={data.error instanceof Error ? data.error.message : undefined}
      onRetry={() => void data.refetch()}
      isEmpty={!data.loading && data.data?.assignments.length === 0}
      empty={<EmptyState title="No assignments published" />}
    >
      <div className="page-stack">
        {data.data?.assignments.map((assignment) => (
          <AssignmentSubmission
            key={assignment.assignmentId}
            classId={classId}
            assignment={assignment}
            submissions={data.data?.submissions || []}
            refresh={data.refetch}
          />
        ))}
      </div>
    </QueryState>
  );
}
