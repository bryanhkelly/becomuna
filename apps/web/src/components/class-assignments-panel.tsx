import { AssignmentRubric } from './rubric.js';
import { useLearnerRubrics } from '../lib/use-rubrics.js';
import { useLearnerComments } from '../lib/submission-comments.js';
import { LearnerComments } from './learner-comments.js';
import { RecordMessageLink } from './messages/message-record.js';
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
import { useKeepDeviceDraft } from '../lib/device-draft.js';
import { useDeviceDraftKey } from '../lib/device-draft-key.js';
import { readDeviceDraft } from '../lib/device-draft-storage.js';
import { useUnsavedChangesRegistration } from '../lib/unsaved-changes.js';
import { RecoveredDraftNotice } from './recovered-draft-notice.js';
import { Link } from 'react-router-dom';
import type { Assignment, Submission } from '../lib/learner-data.js';
import { putToStorage, unwrap } from '../lib/api.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useSdkQuery } from '../lib/query.js';
import {
  useOpenedPosition,
  useRememberPosition,
} from '../lib/learning-position.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import { messageOf } from '../lib/error-message.js';
import { fileLabel } from '../lib/file-label.js';
import { openInNewTab } from '../lib/open-in-new-tab.js';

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
        {!files.data?.items.length ? <span>No files.</span> : null}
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
  const { client, headers, scopeKey, session } = useScopedSdk();
  const remember = useRememberPosition(classId, 'assignment');
  const rubrics = useLearnerRubrics(
    classId,
    session?.context.representedPersonId ?? '',
  );
  const comments = useLearnerComments(
    classId,
    session?.context.representedPersonId ?? '',
  );
  const draftKey = useDeviceDraftKey('assignment-answer')(
    assignment.revisionId,
  );
  const [recovered] = useState(() =>
    readDeviceDraft<{ response: string }>(draftKey, ''),
  );
  const [showRecovered, setShowRecovered] = useState(Boolean(recovered));
  const [response, setResponse] = useState(recovered?.response ?? '');
  const [file, setFile] = useState<File>();
  const [progress, setProgress] = useState<DocumentUploadProgress>({
    kind: 'idle',
  });
  const [owner] = useState(() => Symbol('assignment-response'));
  const mutation = useSdkMutation<unknown>();
  const [fileSelection, setFileSelection] = useState(0);
  const own = submissions.filter(
    (item) => item.assignmentId === assignment.assignmentId,
  );
  const pastDue =
    Boolean(assignment.dueAt) &&
    Date.parse(assignment.dueAt ?? '') < Date.now();
  const work = useSdkQuery(
    `${scopeKey}:my-work:${assignment.assignmentId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/assignments/{assignmentId}/my-work', {
          headers,
          signal,
          params: { path: { assignmentId: assignment.assignmentId } },
        }),
      ),
  );
  const [openError, setOpenError] = useState('');
  async function openSubmitted(operationId: string, uploadId: string) {
    setOpenError('');
    try {
      await openInNewTab(
        async () =>
          unwrap(
            await client.POST(
              '/api/v1/operations/{operationId}/files/uploads/{uploadId}/download',
              { headers, params: { path: { operationId, uploadId } } },
            ),
          ).url,
      );
    } catch (cause) {
      setOpenError(
        messageOf(cause, 'Your file could not be opened. Try again.'),
      );
    }
  }
  const reopening = work.data?.reopening;
  // The class says where its files are kept, so no workspace is needed.
  const operationId = work.data?.operationId;
  const closed = pastDue && Boolean(work.data) && !reopening?.open;
  // A closed assignment shows no answer box, so nothing there can be lost.
  useUnsavedChangesRegistration(
    owner,
    !closed && Boolean(response.trim() || file),
  );
  useKeepDeviceDraft(
    owner,
    draftKey,
    '',
    { response },
    !closed && response.trim() !== '',
  );

  async function submit() {
    if (file && !operationId) return;
    await mutation.execute(
      async (idempotencyKey) => {
        const uploadIds = file
          ? [
              (
                await uploadDocument(client, headers, {
                  operationId: operationId ?? '',
                  file,
                  idempotencyKey,
                  // The learner's assignment recipient owns the attachment.
                  purpose: { recipientId: assignment.id },
                  scans: true,
                  transfer: putToStorage,
                  onProgress: setProgress,
                }).catch((error: unknown) => {
                  setProgress(uploadFailed(error));
                  throw error;
                })
              ).uploadId,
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
          setShowRecovered(false);
          setResponse('');
          setFile(undefined);
          setProgress({ kind: 'idle' });
        },
        refresh: [refresh, work.refetch],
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
      <RecordMessageLink
        record={{ kind: 'assignment', id: assignment.assignmentId }}
        classId={classId}
      >
        Ask your teacher
      </RecordMessageLink>
      <AssignmentRubric
        assignmentId={assignment.assignmentId}
        title={assignment.title}
        rubrics={rubrics}
      />
      <AssignmentFiles
        classId={classId}
        assignmentId={assignment.assignmentId}
      />
      {work.error ? (
        <Notice tone="attention">
          Your earlier work could not be shown. Reload to try again.
        </Notice>
      ) : null}
      {work.data?.items.map((item) => (
        <section key={item.submissionId}>
          <h4>
            Submission {item.attempt}{' '}
            <StatusBadge>
              {item.state === 'returned' ? 'Returned to revise' : 'Submitted'}
            </StatusBadge>
          </h4>
          {item.submittedAt ? <p>Sent {dateTime(item.submittedAt)}</p> : null}
          {item.text ? <p className="prompt-block">{item.text}</p> : null}
          {item.files.length ? (
            <div className="inline-actions">
              {item.files.map((submitted) => (
                <Button
                  key={submitted.assetId}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void openSubmitted(submitted.operationId, submitted.assetId)
                  }
                >
                  Open the file you sent (
                  {fileLabel(submitted.contentType, submitted.size)})
                </Button>
              ))}
            </div>
          ) : null}
          {item.returnNote ? (
            <Notice tone="attention">
              Your teacher asked: {item.returnNote}
            </Notice>
          ) : null}
          <LearnerComments
            comments={comments}
            matches={(comment) => comment.submissionId === item.submissionId}
          />
        </section>
      ))}
      {openError ? <Notice tone="danger">{openError}</Notice> : null}
      {!own.length ? (
        <p>
          {submissionsComplete
            ? 'You have not submitted this assignment yet.'
            : 'Submission history is incomplete. Additional submissions may exist.'}
        </p>
      ) : null}
      {reopening?.open ? (
        <Notice tone="info">
          You can submit until {dateTime(reopening.submitBy)}.
          {own.length ? '' : ` ${reopening.note}`}
        </Notice>
      ) : null}
      {/* Handing in reopened work closes the form, so its outcome stays outside. */}
      {mutation.accepted ? (
        <Notice tone="success">Assignment submitted.</Notice>
      ) : null}
      {mutation.refreshError ? (
        <Notice tone="attention">
          The submission was accepted, but history could not refresh. Reload
          before submitting again.
        </Notice>
      ) : null}
      {closed ? (
        mutation.accepted ? null : (
          <Notice tone="info">
            This assignment is past its due time. Ask your teacher if you can
            still send it.
          </Notice>
        )
      ) : (
        <>
          <div className="form-stack">
            {showRecovered && response ? (
              <RecoveredDraftNotice
                onStartOver={() => {
                  setShowRecovered(false);
                  setResponse('');
                }}
              />
            ) : null}
            <Field label="Submission response">
              <Textarea
                value={response}
                onChange={(event) => setResponse(event.target.value)}
                onFocus={() => remember(assignment.assignmentId)}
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
              fileDescription="Optional, up to 100 MB. The file is checked for malware before it is submitted."
              disabled={!operationId || mutation.pending}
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
            {mutation.error ? (
              <Notice tone="danger" announcement="assertive">
                {messageOf(
                  mutation.error,
                  'The submission could not be confirmed. Retry the unchanged draft.',
                )}
              </Notice>
            ) : null}
          </div>
        </>
      )}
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
  useOpenedPosition(
    classId,
    'assignment',
    requestedAssignmentId ? visible?.at(0)?.assignmentId : undefined,
  );
  return (
    <CollectionState
      query={{ ...data, loading: data.loading && !data.data }}
      itemCount={data.data?.assignments.length ?? 0}
      loadingLabel="Loading assignments and your submissions."
      emptyLabel="No assignments published"
      incompleteLabel="Additional assignments may exist than are shown here."
    >
      {data.data?.submissionsComplete === false ? (
        <Notice tone="attention">
          This submission history is incomplete. Additional submissions may
          exist.
        </Notice>
      ) : null}
      <div className="page-stack">
        {requestedAssignmentId ? (
          <div className="action-row">
            <Button asChild variant="secondary">
              <Link to={`/learning/classes/${classId}?view=assignments`}>
                All assignments
              </Link>
            </Button>
          </div>
        ) : null}
        {requestedAssignmentId && visible?.length === 0 ? (
          <Notice tone="attention">
            This assignment was not found in this list. Open all assignments to
            review available work.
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
