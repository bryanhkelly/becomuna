import {
  Button,
  DocumentUploadField,
  Drawer,
  Field,
  Notice,
  Select,
  Stack,
  type DocumentUploadProgress,
} from '@becomuna/brentwood';
import type { AdministrationFormState } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { putToStorage, unwrap } from '../lib/api.js';
import {
  fileSha256,
  uploadDocument,
  uploadFailed,
} from '../lib/document-upload.js';
import type { OperationField } from '../lib/operation-draft.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import {
  choiceField,
  choicePicker,
  type AddChoiceProps,
  type RecordChoice,
} from './record-choice.js';
import { useScopeRecords } from './record-selectors.js';

const noDetails = {
  documentType: '',
  title: '',
  issuer: '',
  referenceNumber: '',
  issuedOn: '',
  expiresOn: '',
  remindDays: '',
  notes: '',
};

/** Who is offered an upload. The server decides again. */
export function mayUploadDocuments(
  session: ReturnType<typeof useScopedSdk>['session'],
) {
  const capabilities = session?.workspace.capabilities ?? [];
  return (
    capabilities.includes('write_catalog') ||
    capabilities.includes('manage_organization')
  );
}

/**
 * Upload a document without leaving the form that asks for one, then choose
 * it. The server decides who may add a document to a program; anyone else is
 * told who can.
 */
export function DocumentUploadAction(props: AddChoiceProps) {
  const { session } = useScopedSdk();
  const [open, setOpen] = useState(false);
  if (!mayUploadDocuments(session))
    return (
      <p>
        Not in the list? A registrar, an administrator or the site’s leader can
        upload it for you.
      </p>
    );
  return (
    // Typing or pressing Enter in the drawer must not reach the form behind it.
    <div
      onSubmit={(event) => event.stopPropagation()}
      onInput={(event) => event.stopPropagation()}
    >
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={props.disabled}
        onClick={() => setOpen(true)}
      >
        Upload a document
      </Button>
      <Drawer
        title="Upload a document"
        description="It is added to your organization’s documents and chosen in this form. What you have filled in stays."
        open={open}
        onClose={() => setOpen(false)}
      >
        {open ? (
          <DocumentUploadForm
            {...props}
            onAdded={(record) => {
              props.onAdded(record);
              setOpen(false);
            }}
          />
        ) : null}
      </Drawer>
    </div>
  );
}

/** A new document, or a newer version of `value` when the reader uploaded it. */
export function DocumentUploadForm({
  organizationId,
  relatedId,
  value,
  onAdded,
  startAsVersion = false,
  submitLabel = 'Upload and use it',
}: Omit<AddChoiceProps, 'disabled'> & {
  startAsVersion?: boolean;
  submitLabel?: string;
}) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const [chosenProgram, setProgram] = useState('');
  const [asVersion, setAsVersion] = useState(startAsVersion);
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File>();
  const [selection, setSelection] = useState(0);
  const [progress, setProgress] = useState<DocumentUploadProgress>({
    kind: 'idle',
  });
  const mutation = useSdkMutation<RecordChoice>();
  const scoped = { ...headers, 'x-becomuna-organization': organizationId };
  // A form that is not about one program lets the person say where it is kept.
  const records = useScopeRecords(organizationId, !relatedId, ['operation']);
  const programs = (records.data?.operation ?? []).filter((item) =>
    session?.workspace.operationIds.includes(item.value),
  );
  const operationId =
    relatedId ||
    chosenProgram ||
    (programs.length === 1 ? (programs[0]?.value ?? '') : '');
  // Only the person who first uploaded a document may add a version to it.
  // Everyone else gets "not found", which here means "upload a new one".
  const existing = useOptionalSdkQuery(
    Boolean(value && operationId),
    `${scopeKey}:own-document:${operationId}:${value}`,
    async (signal) => {
      const read = await client.GET(
        '/api/v1/operations/{operationId}/files/documents/versions/{versionId}',
        {
          headers: scoped,
          signal,
          params: { path: { operationId, versionId: value } },
        },
      );
      return read.response.status === 404 || read.response.status === 403
        ? null
        : unwrap(read);
    },
  );
  const document = asVersion ? existing.data : null;
  const name = document?.title ?? title.trim();

  // Never a new document where a version was asked for.
  const waiting = startAsVersion && !existing.data;

  async function upload() {
    if (!file || !operationId || !name || waiting) return;
    await mutation.execute(
      async (idempotencyKey) => {
        const uploaded = await uploadDocument(client, scoped, {
          operationId,
          file,
          idempotencyKey: `${idempotencyKey}-file`,
          purpose: {},
          scans: true,
          transfer: putToStorage,
          onProgress: setProgress,
        }).catch((cause: unknown) => {
          setProgress(uploadFailed(cause));
          throw cause;
        });
        const added = unwrap(
          await client.POST(
            '/api/v1/operations/{operationId}/files/documents/versions',
            {
              headers: scoped,
              params: { path: { operationId } },
              body: {
                uploadId: uploaded.uploadId,
                title: name,
                expectedRevision: document?.revision ?? 0,
                idempotencyKey,
                ...(document ? { documentId: document.documentId } : {}),
              },
            },
          ),
        );
        return {
          id: added.versionId,
          label: name,
          detail: `Version ${added.revision}`,
          state: null,
          relatedId: operationId,
          reference: await fileSha256(file),
          occursAt: null,
        };
      },
      {
        intent: JSON.stringify([
          operationId,
          document?.documentId ?? '',
          document?.revision ?? 0,
          name,
          selection,
        ]),
        onAccepted: onAdded,
      },
    );
  }

  return (
    <Stack>
      {!relatedId && programs.length > 1 ? (
        <Field label="Program that keeps it">
          <Select
            value={chosenProgram}
            onChange={(event) => {
              setProgram(event.target.value);
              setAsVersion(false);
            }}
            disabled={mutation.pending}
          >
            <option value="">Choose a program</option>
            {programs.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {!relatedId && !records.loading && !programs.length ? (
        <Notice tone="attention">
          No program you work in could be found to keep this document. Try
          again, or choose a different workspace.
        </Notice>
      ) : null}
      {existing.data && !startAsVersion ? (
        <Field label="What is this file?">
          <Select
            value={asVersion ? 'version' : 'new'}
            onChange={(event) => setAsVersion(event.target.value === 'version')}
            disabled={mutation.pending}
          >
            <option value="new">A new document</option>
            <option value="version">
              A newer version of {existing.data.title}
            </option>
          </Select>
        </Field>
      ) : null}
      <DocumentUploadField
        label="File"
        file={file ?? null}
        onFileChange={(next) => {
          setFile(next ?? undefined);
          setSelection((current) => current + 1);
          setProgress({ kind: 'idle' });
        }}
        fileRequired
        fileDescription="Up to 100 MB. It is checked for malware before it can be used."
        progress={progress}
        disabled={mutation.pending}
        {...(document
          ? {}
          : {
              details: {
                fields: ['title'] as const,
                draft: { ...noDetails, title },
                onChange: (draft: typeof noDetails) => setTitle(draft.title),
              },
            })}
      />
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
      <div>
        <Button
          type="button"
          onClick={() => void upload()}
          loading={mutation.pending}
          disabled={
            mutation.pending ||
            !file ||
            !operationId ||
            !name ||
            name.length > 200 ||
            waiting
          }
        >
          {submitLabel}
        </Button>
      </div>
    </Stack>
  );
}

/** An OperationForm field that offers documents, or takes a new one. */
export function documentField<TName extends string>(
  field: Omit<OperationField<TName>, 'renderControl' | 'type' | 'options'>,
  organizationId: string,
  options: Parameters<typeof choiceField>[3] = {},
): OperationField<TName> {
  return choiceField(field, organizationId, 'document_version', {
    ...options,
    add: DocumentUploadAction,
  });
}

/** The same for one field of a Brentwood page form's `controls`. */
export function documentPicker<D>(
  form: AdministrationFormState<D>,
  key: Parameters<typeof choicePicker<D>>[1],
  organizationId: string,
  options: Parameters<typeof choicePicker<D>>[4] = {},
) {
  return choicePicker(form, key, organizationId, 'document_version', {
    ...options,
    add: DocumentUploadAction,
  });
}
