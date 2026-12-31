import {
  Button,
  DocumentUploadField,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Stack,
  type DocumentUploadProgress,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useState } from 'react';
import { ApiRequestError } from '../lib/api-error.js';
import { putToStorage, unwrap } from '../lib/api.js';
import { uploadDocument, uploadFailed } from '../lib/document-upload.js';
import { messageOf } from '../lib/error-message.js';
import { fileLabel } from '../lib/file-label.js';
import { openInNewTab } from '../lib/open-in-new-tab.js';
import { useUnsavedChangesRegistration } from '../lib/unsaved-changes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

type StaffAssignment =
  paths['/api/v1/classes/{classId}/staff-assignments']['get']['responses'][200]['content']['application/json']['items'][number];

const maximumFiles = 20;

/**
 * The files learners get with a draft assignment. Publishing fixes them, so
 * this is offered only while the assignment is a draft.
 */
export function AssignmentFilesEditor({
  classId,
  assignment,
  reload,
}: {
  classId: string;
  assignment: StaffAssignment;
  reload: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const [file, setFile] = useState<File>();
  const [selection, setSelection] = useState(0);
  const [progress, setProgress] = useState<DocumentUploadProgress>({
    kind: 'idle',
  });
  // Uploads keep no file name, so a name is known only where it was chosen.
  const [names, setNames] = useState<Readonly<Record<string, string>>>({});
  const [openError, setOpenError] = useState('');
  const mutation = useSdkMutation<string>();
  const [owner] = useState(() => Symbol('assignment-files'));
  useUnsavedChangesRegistration(owner, Boolean(file));
  const current = assignment.files.map((item) => item.assetId);

  async function save(uploadIds: string[]) {
    try {
      unwrap(
        await client.PUT(
          '/api/v1/classes/{classId}/assignments/{assignmentId}/files',
          {
            headers,
            params: {
              path: { classId, assignmentId: assignment.assignmentId },
            },
            body: {
              revisionId: assignment.revisionId,
              expectedAssetIds: current,
              uploadIds,
            },
          },
        ),
      );
    } catch (cause) {
      if (
        !(cause instanceof ApiRequestError) ||
        cause.body?.code !== 'conflict_revision'
      )
        throw cause;
      await reload().catch(() => undefined);
      throw new Error(
        'These files changed since you opened them. The list is up to date now. Try again.',
        { cause },
      );
    }
  }

  async function attach() {
    if (!file) return;
    await mutation.execute(
      async (idempotencyKey) => {
        const { uploadId } = await uploadDocument(client, headers, {
          operationId: assignment.operationId,
          file,
          idempotencyKey,
          purpose: { assignmentRevisionId: assignment.revisionId },
          scans: true,
          transfer: putToStorage,
          onProgress: setProgress,
        }).catch((cause: unknown) => {
          setProgress(uploadFailed(cause));
          throw cause;
        });
        await save([...current, uploadId]);
        setNames((known) => ({ ...known, [uploadId]: file.name }));
        return `${file.name} is attached.`;
      },
      {
        intent: JSON.stringify([assignment.revisionId, selection]),
        onAccepted: () => {
          setFile(undefined);
          setProgress({ kind: 'idle' });
        },
        refresh: [reload],
      },
    );
  }

  async function remove(assetId: string) {
    await mutation.execute(
      async () => {
        await save(current.filter((id) => id !== assetId));
        return 'The file is removed.';
      },
      { intent: `remove:${assetId}`, refresh: [reload] },
    );
  }

  async function open(uploadId: string) {
    setOpenError('');
    try {
      await openInNewTab(
        async () =>
          unwrap(
            await client.POST(
              '/api/v1/operations/{operationId}/files/uploads/{uploadId}/download',
              {
                headers,
                params: {
                  path: { operationId: assignment.operationId, uploadId },
                },
              },
            ),
          ).url,
      );
    } catch (cause) {
      setOpenError(messageOf(cause, 'The file could not be opened.'));
    }
  }

  return (
    <Panel
      title="Files for learners"
      description="Learners get these with the assignment. You can change them until you publish it."
    >
      <Stack>
        <RecordList
          label="Files for learners"
          presentation="plain"
          empty={<p>No files yet.</p>}
        >
          {assignment.files.map((item, index) => {
            const label = `File ${index + 1}`;
            const known = names[item.assetId];
            return (
              <RecordRow
                key={item.assetId}
                title={known ?? label}
                detail={[
                  fileLabel(item.contentType, item.size),
                  ...(item.own ? [] : ['Added by another teacher']),
                ].join('. ')}
                actions={
                  <>
                    {item.own ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Open ${known ?? label}`}
                        onClick={() => void open(item.assetId)}
                      >
                        Open
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Remove ${known ?? label}`}
                      disabled={mutation.pending}
                      onClick={() => void remove(item.assetId)}
                    >
                      Remove
                    </Button>
                  </>
                }
              />
            );
          })}
        </RecordList>
        {openError ? <Notice tone="danger">{openError}</Notice> : null}
        {assignment.files.length < maximumFiles ? (
          <>
            <DocumentUploadField
              label="Add a file"
              file={file ?? null}
              onFileChange={(next) => {
                setFile(next ?? undefined);
                setSelection((count) => count + 1);
                setProgress({ kind: 'idle' });
              }}
              fileDescription="Up to 100 MB. It is checked for malware before it is attached."
              progress={progress}
              disabled={mutation.pending}
            />
            <div>
              <Button
                type="button"
                onClick={() => void attach()}
                loading={mutation.pending}
                disabled={!file || mutation.pending}
              >
                Attach file
              </Button>
            </div>
          </>
        ) : (
          <p>An assignment can have up to {maximumFiles} files.</p>
        )}
        <MutationNotice
          accepted={mutation.accepted ? mutation.result : undefined}
          error={mutation.error}
          refreshError={mutation.refreshError}
        />
      </Stack>
    </Panel>
  );
}
