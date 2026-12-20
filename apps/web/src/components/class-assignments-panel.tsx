import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { iterateCollection } from '@becomuna/sdk';
import { CollectionState } from './collection-state.js';
import {
  Button,
  QueryState,
  Notice,
  Panel,
  StatusBadge,
  DocumentUploadField,
  Textarea,
  Field,
  type DocumentUploadProgress,
} from '@becomuna/brentwood';
import { uploadDocument, uploadFailed } from '../lib/document-upload.js';
import { useState } from 'react';
import { useUnsavedChangesRegistration } from '../lib/unsaved-changes.js';
import { Link } from 'react-router-dom';
import type { Assignment, Submission } from '../lib/learner-data.js';
import { createApi, unwrap } from '../lib/api.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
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
  const { client, headers, scopeKey } = useScopedSdk();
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
  const [downloadError, setDownloadError] = useState<string>();
  const [downloadLink, setDownloadLink] = useState<{
    assetId: string;
    url: string;
  }>();
  const [downloading, setDownloading] = useState(false);
  async function download(assetId: string) {
    setDownloading(true);
    setDownloadError(undefined);
    setDownloadLink(undefined);
    try {
      const result = unwrap(
        await client.POST(
          '/api/v1/classes/{classId}/assignments/{assignmentId}/files/{assetId}/download',
          {
            headers,
            params: { path: { classId, assignmentId, assetId } },
          },
        ),
      );
      setDownloadLink({ assetId, url: result.url });
    } catch (cause) {
      setDownloadError(
        messageOf(cause, 'The resource could not be opened. Try again.'),
      );
    } finally {
      setDownloading(false);
    }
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
            disabled={downloading}
          >
            Prepare resource ({file.contentType})
          </Button>
        ))}
        {!files.data?.items.length ? (
          <span>No authorized assignment files.</span>
        ) : null}
      </div>
      {downloadError ? <Notice tone="danger">{downloadError}</Notice> : null}
      {downloadLink &&
      files.data?.items.some(
        (file) => file.assetId === downloadLink.assetId,
      ) ? (
        <a href={downloadLink.url} target="_blank" rel="noopener noreferrer">
          Open prepared resource
        </a>
      ) : null}
    </QueryState>
  );
}

async function uploadAttachment(
  client: Client,
  headers: Headers,
  operationId: string,
  assignmentRevisionId: string,
  file: File,
  idempotencyKey: string,
  onProgress: (progress: DocumentUploadProgress) => void,
): Promise<string> {
  return uploadDocument(
    file,
    {
      scans: false,
      reserve: async (sha256) => {
        const begin = unwrap(
          await client.POST('/api/v1/files/uploads/batch', {
            headers,
            body: {
              operationId,
              files: [
                {
                  contentType: file.type || 'application/octet-stream',
                  size: file.size,
                  sha256,
                  idempotencyKey,
                  assignmentRevisionId,
                },
              ],
            },
          }),
        );
        const upload = begin.items[0];
        if (!upload)
          throw new Error('No authorized upload target was returned.');
        return upload;
      },
      finish: async (upload) => {
        if (upload.state !== 'verified') {
          unwrap(
            await client.POST(
              '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
              {
                headers,
                params: { path: { operationId, uploadId: upload.uploadId } },
              },
            ),
          );
        }
        return upload.uploadId;
      },
    },
    onProgress,
  );
}

function AssignmentSubmission({
  classId,
  assignment,
  submissions,
  submissionsComplete,
  refresh,
}: {
  classId: string;
  assignment: Assignment;
  submissions: Submission[];
  submissionsComplete: boolean;
  refresh: () => Promise<void>;
}) {
  const { client, context, headers } = useScopedSdk();
  const [response, setResponse] = useState('');
  const [file, setFile] = useState<File>();
  const [progress, setProgress] = useState<DocumentUploadProgress>({
    kind: 'idle',
  });
  const [owner] = useState(() => Symbol('assignment-response'));
  useUnsavedChangesRegistration(owner, Boolean(response.trim() || file));
  const mutation = useSdkMutation<unknown>();
  const [fileSelection, setFileSelection] = useState(0);
  const own = submissions.filter(
    (item) => item.assignmentId === assignment.assignmentId,
  );

  async function submit() {
    await mutation.execute(
      async (idempotencyKey) => {
        const uploadIds = file
          ? [
              await uploadAttachment(
                client,
                headers,
                context.operationId,
                assignment.revisionId,
                file,
                idempotencyKey,
                setProgress,
              ).catch((error: unknown) => {
                setProgress(uploadFailed(error));
                throw error;
              }),
            ]
          : [];
        return unwrap(
          await client.POST('/api/v1/assignments/{assignmentId}/submissions', {
            headers,
            params: { path: { assignmentId: assignment.assignmentId } },
            body: {
              response: { text: response },
              ...(uploadIds.length ? { uploadIds } : {}),
              idempotencyKey,
            },
          }),
        );
      },
      {
        intent: JSON.stringify([
          assignment.revisionId,
          response,
          fileSelection,
        ]),
        onAccepted: () => {
          setResponse('');
          setFile(undefined);
          setProgress({ kind: 'idle' });
        },
        refresh: [refresh],
      },
    );
  }

  return (
    <Panel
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
              Submission {item.revision}:{' '}
              <StatusBadge>{item.state}</StatusBadge>
              {item.submittedAt
                ? `, submitted ${dateTime(item.submittedAt)}`
                : ''}
            </p>
          ))}
        </div>
      ) : (
        <p>
          {submissionsComplete
            ? 'You have not submitted this assignment yet.'
            : 'Submission history is incomplete. Additional submissions may exist.'}
        </p>
      )}
      {!context.operationId ? (
        <Notice tone="attention">
          A file attachment requires a selected operation. Text-only submission
          remains available through the server.
        </Notice>
      ) : null}
      <div className="form-stack">
        <Field label="Submission response">
          <Textarea
            value={response}
            onChange={(event) => setResponse(event.target.value)}
            disabled={mutation.pending}
          />
        </Field>
        <DocumentUploadField
          label="Attachment"
          file={file ?? null}
          onFileChange={(selected) => {
            setFile(selected ?? undefined);
            setProgress({ kind: 'idle' });
            setFileSelection((current) => current + 1);
          }}
          progress={progress}
          fileDescription="Up to 100 MB."
          disabled={!context.operationId || mutation.pending}
        />
        <div>
          <Button
            type="button"
            onClick={() => void submit()}
            loading={mutation.pending}
            disabled={
              mutation.pending ||
              Boolean(mutation.refreshError) ||
              (!response.trim() && !file)
            }
          >
            Submit assignment
          </Button>
        </div>
        {mutation.accepted ? (
          <Notice tone="success">Assignment submitted.</Notice>
        ) : null}
        {mutation.error ? (
          <Notice tone="danger" announcement="assertive">
            {messageOf(
              mutation.error,
              'The submission could not be confirmed. Retry the unchanged draft.',
            )}
          </Notice>
        ) : null}
        {mutation.refreshError ? (
          <Notice tone="attention">
            The submission was accepted, but history could not refresh. Reload
            before submitting again.
          </Notice>
        ) : null}
      </div>
    </Panel>
  );
}

export function AssignmentsPanel({
  classId,
  requestedAssignmentId,
}: {
  classId: string;
  requestedAssignmentId?: string | null;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const data = useSdkQuery(
    `${scopeKey}:assignments:${classId}`,
    async (signal) => {
      const [assignments, submissions] = await Promise.all([
        iterateCollection<Assignment>(
          async (cursor) =>
            unwrap(
              await client.GET('/api/v1/classes/{classId}/assignments', {
                headers,
                signal,
                params: {
                  path: { classId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              }),
            ),
          { maxPages: 4, signal },
        ),
        iterateCollection<Submission>(
          async (cursor) =>
            unwrap(
              await client.GET('/api/v1/classes/{classId}/my-submissions', {
                headers,
                signal,
                params: {
                  path: { classId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              }),
            ),
          { maxPages: 4, signal },
        ),
      ]);
      return {
        assignments: assignments.items,
        complete: assignments.complete,
        submissionsComplete: submissions.complete,
        submissions: submissions.items,
      };
    },
  );
  const visible = data.data?.assignments.filter(
    (item) =>
      !requestedAssignmentId || item.assignmentId === requestedAssignmentId,
  );
  return (
    <CollectionState
      query={{ ...data, loading: data.loading && !data.data }}
      itemCount={data.data?.assignments.length ?? 0}
      loadingLabel="Loading assignments and your submissions."
      emptyLabel="No assignments published"
      incompleteLabel="Additional assignments may exist beyond this bounded read."
    >
      {data.data?.submissionsComplete === false ? (
        <Notice tone="attention">
          This submission history is incomplete. Additional submissions may
          exist.
        </Notice>
      ) : null}
      <div className="page-stack">
        {requestedAssignmentId ? (
          <Button asChild variant="secondary">
            <Link to={`/learning/classes/${classId}?view=assignments`}>
              All assignments
            </Link>
          </Button>
        ) : null}
        {requestedAssignmentId && visible?.length === 0 ? (
          <Notice tone="attention">
            This assignment was not found in the authorized results. Open all
            assignments to review available work.
          </Notice>
        ) : null}
        {visible?.map((assignment) => (
          <AssignmentSubmission
            key={`${scopeKey}:${assignment.assignmentId}:${assignment.revisionId}`}
            classId={classId}
            assignment={assignment}
            submissions={data.data?.submissions || []}
            submissionsComplete={data.data?.submissionsComplete === true}
            refresh={data.refetch}
          />
        ))}
      </div>
    </CollectionState>
  );
}
