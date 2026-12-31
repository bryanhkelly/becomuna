import {
  Button,
  DirectoryTable,
  DocumentUploadField,
  EmptyState,
  Panel,
  Stack,
  StatusBadge,
  type DirectoryColumn,
  type DocumentUploadProgress,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { putToStorage, unwrap } from '../lib/api.js';
import {
  applicationFileError,
  documentKind,
  documentKindLabels,
  documentReviewLabels,
  documentType,
  documentTypes,
  type ApplicationDocument,
} from '../lib/application-record.js';
import { useApplicationDocuments } from '../lib/application-record-queries.js';
import { runDocumentUpload, uploadFailed } from '../lib/document-upload.js';
import { formatDateTime } from '../lib/format.js';
import { openInNewTab } from '../lib/open-in-new-tab.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { MutationNotice } from './mutation-notice.js';
import { OperationForm, formText } from './operation-form.js';

const documentPath =
  '/api/v1/applications/{applicationId}/documents/{documentId}' as const;
const tones = {
  pending: 'attention',
  accepted: 'success',
  rejected: 'danger',
} as const;

const columns: DirectoryColumn<ApplicationDocument>[] = [
  { id: 'name', title: 'File', render: (item) => item.name },
  {
    id: 'kind',
    title: 'What it shows',
    render: (item) => documentKindLabels[item.kind],
  },
  {
    id: 'state',
    title: 'Review',
    render: (item) => (
      <StatusBadge tone={tones[item.reviewState]}>
        {documentReviewLabels[item.reviewState]}
      </StatusBadge>
    ),
  },
  {
    id: 'note',
    title: 'Note from the school',
    render: (item) => item.reviewNote ?? '—',
  },
  {
    id: 'added',
    title: 'Added',
    render: (item) => formatDateTime(item.addedAt),
  },
];

/** The papers behind an application. The family adds them, and enrollment
 * staff accept each one or say what is wrong with it. */
export function ApplicationDocuments({
  applicationId,
  applicationState,
  staff,
}: {
  applicationId: string;
  applicationState: string;
  staff: boolean;
}) {
  const { client, headers } = useScopedSdk();
  const documents = useApplicationDocuments(applicationId);
  const command = useCommandConfirmation();
  const download = useSdkMutation<unknown>();
  const [rejecting, setRejecting] = useState<ApplicationDocument>();
  const target = (documentId: string) => ({
    headers,
    params: { path: { applicationId, documentId } },
  });
  const review = async (
    documentId: string,
    state: 'accepted' | 'rejected',
    note: string | null,
  ) =>
    unwrap(
      await client.PUT(`${documentPath}/review`, {
        ...target(documentId),
        body: { state, note },
      }),
    );
  return (
    <Panel
      title="Documents"
      description={
        staff
          ? 'Accept each document, or say what is wrong. The applicant reads your note.'
          : 'Add the papers the school asks for. Only you and the school’s enrollment staff can open them.'
      }
    >
      <Stack>
        <DirectoryTable
          label="Application documents"
          caption="Documents added to this application."
          rows={documents.error ? [] : (documents.data ?? [])}
          columns={columns}
          rowKey={(item) => item.documentId}
          rowLabel={(item) => item.name}
          loading={documents.loading ? 'Loading documents.' : false}
          {...(documents.error
            ? { error: 'Documents could not be loaded.' }
            : {})}
          onRetry={() => void documents.refetch()}
          rowActions={[
            {
              id: 'open',
              label: 'Open',
              allowed: () => true,
              onClick: (item) =>
                void download.execute(() =>
                  openInNewTab(
                    async () =>
                      unwrap(
                        await client.GET(
                          `${documentPath}/file`,
                          target(item.documentId),
                        ),
                      ).url,
                  ),
                ),
            },
            {
              id: 'accept',
              label: 'Accept',
              allowed: (item) => staff && item.reviewState !== 'accepted',
              onClick: (item) =>
                command.open({
                  title: `Accept ${item.name}?`,
                  description:
                    'The applicant sees that it was accepted and can no longer remove it.',
                  confirmLabel: 'Accept document',
                  accepted: 'Document accepted.',
                  run: () => review(item.documentId, 'accepted', null),
                  refresh: [documents.refetch],
                }),
            },
            {
              id: 'reject',
              label: 'Do not accept',
              allowed: () => staff,
              onClick: setRejecting,
            },
            {
              id: 'remove',
              label: 'Remove',
              destructive: true,
              allowed: (item) => item.removable,
              onClick: (item) =>
                command.open({
                  title: `Remove ${item.name}?`,
                  description: 'The school will no longer see this document.',
                  confirmLabel: 'Remove document',
                  destructive: true,
                  accepted: 'Document removed.',
                  run: async () =>
                    unwrap(
                      await client.POST(
                        `${documentPath}/removal`,
                        target(item.documentId),
                      ),
                    ),
                  refresh: [documents.refetch],
                }),
            },
          ]}
          empty={<EmptyState title="No documents added" kind="records" />}
        />
        <MutationNotice error={download.error} refreshError={null} />
        {command.element}
        {rejecting ? (
          <Stack>
            <OperationForm
              compact
              draftKey={rejecting.documentId}
              fields={[
                {
                  name: 'note',
                  label: `What is wrong with ${rejecting.name}`,
                  type: 'textarea',
                  required: true,
                  description: 'The applicant reads this.',
                },
              ]}
              submitLabel="Do not accept"
              successLabel="The applicant can see your note."
              refresh={[documents.refetch]}
              onSuccess={() => setRejecting(undefined)}
              onSubmit={(values) =>
                review(
                  rejecting.documentId,
                  'rejected',
                  formText(values.note).trim(),
                )
              }
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRejecting(undefined)}
            >
              Cancel
            </Button>
          </Stack>
        ) : null}
        {['draft', 'submitted', 'under_review'].includes(applicationState) ? (
          <AddDocument
            applicationId={applicationId}
            refresh={documents.refetch}
          />
        ) : null}
      </Stack>
    </Panel>
  );
}

function AddDocument({
  applicationId,
  refresh,
}: {
  applicationId: string;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const [progress, setProgress] = useState<DocumentUploadProgress>({
    kind: 'idle',
  });
  return (
    <OperationForm
      compact
      fields={[
        {
          name: 'kind',
          label: 'What the document shows',
          type: 'select',
          required: true,
          options: Object.entries(documentKindLabels).map(([value, label]) => ({
            value,
            label,
          })),
        },
        {
          name: 'file',
          label: 'Document',
          validate: applicationFileError,
          renderControl: ({ value, onChange, disabled }) => (
            <DocumentUploadField
              label="File"
              accept={documentTypes.join(',')}
              file={value instanceof File ? value : null}
              disabled={disabled}
              progress={progress}
              fileDescription="PDF, PNG, JPEG or WebP, up to 25 MB."
              onFileChange={(file) => {
                setProgress({ kind: 'idle' });
                onChange(file ?? '');
              }}
            />
          ),
        },
      ]}
      submitLabel="Add document"
      successLabel="Document added."
      renderResult={() => null}
      refresh={[refresh]}
      onSubmit={async (values) => {
        const file = values.file;
        const kind = documentKind(formText(values.kind));
        const contentType =
          file instanceof File ? documentType(file.type) : undefined;
        if (!(file instanceof File) || !kind || !contentType)
          throw new Error('Choose a file and what it shows.');
        try {
          return await runDocumentUpload(
            file,
            {
              transfer: putToStorage,
              reserve: async (sha256) =>
                unwrap(
                  await client.POST(
                    '/api/v1/applications/{applicationId}/documents/uploads',
                    {
                      headers,
                      params: { path: { applicationId } },
                      body: {
                        idempotencyKey: values.idempotencyKey,
                        kind,
                        fileName: file.name.trim(),
                        contentType,
                        size: file.size,
                        sha256,
                      },
                    },
                  ),
                ),
              finish: async (reserved) =>
                unwrap(
                  await client.POST(`${documentPath}/finish`, {
                    headers,
                    params: {
                      path: { applicationId, documentId: reserved.uploadId },
                    },
                  }),
                ),
            },
            setProgress,
          );
        } catch (error) {
          setProgress(uploadFailed(error));
          throw error;
        }
      }}
    />
  );
}
