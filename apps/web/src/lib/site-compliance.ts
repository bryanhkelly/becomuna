import type {
  DocumentUploadProgress,
  TrackedDocument,
  TrackedDocumentDraft,
} from '@becomuna/brentwood';
import type { SiteDocumentsProps } from '@becomuna/brentwood/pages';
import type { paths } from '@becomuna/sdk';
import { useState } from 'react';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from './administration-form.js';
import { putToStorage, unwrap } from './api.js';
import { runDocumentUpload, uploadFailed } from './document-upload.js';
import { queryView } from './page-state.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useSdkMutation } from './use-sdk-mutation.js';

const listPath =
  '/api/v1/organizations/{organizationId}/sites/{siteId}/compliance-documents' as const;
const documentPath =
  '/api/v1/organizations/{organizationId}/sites/{siteId}/compliance-documents/{documentId}' as const;
const archivePath =
  '/api/v1/organizations/{organizationId}/sites/{siteId}/compliance-documents/{documentId}/archive' as const;
const uploadPath =
  '/api/v1/organizations/{organizationId}/sites/{siteId}/compliance-documents/uploads' as const;
const finishPath =
  '/api/v1/organizations/{organizationId}/sites/{siteId}/compliance-documents/uploads/{uploadId}/finish' as const;
const filePath =
  '/api/v1/organizations/{organizationId}/sites/{siteId}/compliance-documents/{documentId}/file' as const;

/** The copies the API keeps: a PDF or a photo, up to 25 MB. */
export const complianceFileTypes = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;
export const complianceFileMaxBytes = 26_214_400;
const complianceFileAccept = complianceFileTypes.join(',');

/** The catalogue's group keys as people read them. */
const groupLabels: Record<string, string> = {
  building: 'Building and safety',
  insurance: 'Insurance and legal',
  minors: 'Programs with minors',
  health: 'Food and health',
  other: 'Other',
};

type Register =
  paths[typeof listPath]['get']['responses'][200]['content']['application/json'];
type Stored = Register['documents'][number];

const emptyDraft: TrackedDocumentDraft = {
  documentType: '',
  title: '',
  issuer: '',
  referenceNumber: '',
  issuedOn: '',
  expiresOn: '',
  remindDays: '30',
  notes: '',
  file: null,
};

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

/** A calendar date as people read it, without a time zone shift. */
export function complianceDate(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(
    Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1),
  ).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** "Expires in 10 days", "Expires today", "Expired 3 days ago". */
export function complianceStatusDetail(
  days: number | null | undefined,
): string {
  if (days == null) return 'Does not expire';
  if (days === 0) return 'Expires today';
  if (days > 0) return `Expires in ${days} day${days === 1 ? '' : 's'}`;
  const ago = -days;
  return `Expired ${ago} day${ago === 1 ? '' : 's'} ago`;
}

function documentRow(
  document: Stored,
  label: (key: string) => string,
): TrackedDocument {
  return {
    id: document.id,
    title: document.title,
    typeLabel: label(document.documentType),
    ...(document.issuer ? { issuer: document.issuer } : {}),
    ...(document.referenceNumber
      ? { referenceNumber: document.referenceNumber }
      : {}),
    ...(document.issuedOn
      ? { issuedOn: complianceDate(document.issuedOn) }
      : {}),
    expiresOn: document.expiresOn
      ? complianceDate(document.expiresOn)
      : 'No expiry',
    status: document.status,
    statusDetail: complianceStatusDetail(document.daysUntilExpiry),
    ...(document.notes ? { notes: document.notes } : {}),
    ...(document.file ? { fileName: document.file.name } : {}),
  };
}

function draftOf(document: Stored): TrackedDocumentDraft {
  return {
    documentType: document.documentType,
    title: document.title,
    issuer: document.issuer ?? '',
    referenceNumber: document.referenceNumber ?? '',
    issuedOn: document.issuedOn ?? '',
    expiresOn: document.expiresOn ?? '',
    remindDays: String(document.remindDays),
    notes: document.notes ?? '',
    file: null,
  };
}

/** Validates the typed draft; the API enforces the same rules. */
export function complianceErrors(
  draft: TrackedDocumentDraft,
  types: readonly { value: string }[],
) {
  const remind = draft.remindDays.trim();
  const days = Number(remind);
  const dateError = (value: string) =>
    value && !datePattern.test(value) ? 'Enter a date.' : undefined;
  const file = draft.file;
  return formErrors<TrackedDocumentDraft>({
    documentType: choiceError(draft.documentType, types, true),
    title:
      requiredError(draft.title.trim()) ??
      (draft.title.trim().length > 120
        ? 'Use 120 characters or fewer.'
        : undefined),
    issuer:
      draft.issuer.trim().length > 200
        ? 'Use 200 characters or fewer.'
        : undefined,
    referenceNumber:
      draft.referenceNumber.trim().length > 120
        ? 'Use 120 characters or fewer.'
        : undefined,
    issuedOn: dateError(draft.issuedOn),
    expiresOn:
      dateError(draft.expiresOn) ??
      (draft.issuedOn && draft.expiresOn && draft.expiresOn < draft.issuedOn
        ? "The expiry date can't be before the issue date."
        : undefined),
    remindDays:
      remind !== '' && Number.isInteger(days) && days >= 0 && days <= 365
        ? undefined
        : 'Enter 0 to 365 days.',
    notes:
      draft.notes.trim().length > 2000
        ? 'Use 2000 characters or fewer.'
        : undefined,
    file: !file
      ? undefined
      : !(complianceFileTypes as readonly string[]).includes(file.type)
        ? 'Choose a PDF, PNG, JPEG or WebP file.'
        : file.size < 1 || file.size > complianceFileMaxBytes
          ? 'Choose a file of 25 MB or less.'
          : file.name.trim().length < 1 || file.name.length > 255
            ? 'Rename the file to 255 characters or fewer.'
            : undefined,
  });
}

/**
 * A site's compliance documents for site settings: the register, a form that
 * records a new document or updates one, and archiving.
 */
export function useSiteCompliance(
  organizationId: string,
  siteId: string,
  enabled: boolean,
  editable: boolean,
): SiteDocumentsProps | undefined {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId, siteId };
  const register = useSdkQuery(
    `${scopeKey}:site-compliance:${organizationId}:${siteId}:${enabled}`,
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET(listPath, { headers, signal, params: { path } }),
          )
        : null,
  );
  const data = register.data ?? undefined;
  const types = (data?.types ?? []).map((type) => ({
    value: type.key,
    label: type.label,
    group: groupLabels[type.group] ?? groupLabels['other'] ?? type.group,
  }));
  const label = (key: string) =>
    types.find((type) => type.value === key)?.label ?? key;
  // The form records a new document, starts from an advised type, or updates one.
  const [target, setTarget] = useState<{
    editing?: string;
    type?: string;
    round: number;
  }>({ round: 0 });
  const editing = target.editing
    ? data?.documents.find((document) => document.id === target.editing)
    : undefined;
  const initial = editing
    ? draftOf(editing)
    : target.type
      ? { ...emptyDraft, documentType: target.type, title: label(target.type) }
      : emptyDraft;
  const [progress, setProgress] = useState<DocumentUploadProgress>({
    kind: 'idle',
  });
  const form = useAdministrationForm<TrackedDocumentDraft, Stored>({
    initial,
    draftKey: `${organizationId}:${siteId}:compliance:${editing?.id ?? target.type ?? 'new'}:${editing?.revision ?? 0}:${target.round}`,
    accepted: 'Document saved.',
    validate: (draft) => complianceErrors(draft, types),
    submit: async (draft, idempotencyKey) => {
      // The copy is uploaded and checked first; the save then attaches it.
      let fileUploadId: string | null = null;
      if (draft.file) {
        const file = draft.file;
        try {
          fileUploadId = (
            await runDocumentUpload(
              file,
              {
                transfer: putToStorage,
                reserve: async (sha256) =>
                  unwrap(
                    await client.POST(uploadPath, {
                      headers,
                      params: { path },
                      body: {
                        idempotencyKey: `${idempotencyKey}:file`,
                        fileName: file.name.trim(),
                        contentType:
                          file.type as (typeof complianceFileTypes)[number],
                        size: file.size,
                        sha256,
                      },
                    }),
                  ),
                finish: async (reserved) =>
                  unwrap(
                    await client.POST(finishPath, {
                      headers,
                      params: {
                        path: { ...path, uploadId: reserved.uploadId },
                      },
                    }),
                  ),
              },
              setProgress,
            )
          ).uploadId;
        } catch (error) {
          setProgress(uploadFailed(error));
          throw error;
        }
      }
      return unwrap(
        await client.PUT(documentPath, {
          headers,
          params: {
            path: { ...path, documentId: editing?.id ?? idempotencyKey },
          },
          body: {
            expectedRevision: editing?.revision ?? 0,
            documentType: draft.documentType,
            title: draft.title.trim(),
            issuer: draft.issuer.trim() || null,
            referenceNumber: draft.referenceNumber.trim() || null,
            issuedOn: draft.issuedOn || null,
            expiresOn: draft.expiresOn || null,
            remindDays: Number(draft.remindDays.trim()),
            notes: draft.notes.trim() || null,
            fileUploadId,
          },
        }),
      );
    },
    onAccepted: () => {
      setProgress({ kind: 'idle' });
      setTarget((current) => ({ round: current.round + 1 }));
    },
    refresh: [register.refetch],
  });
  const archive = useSdkMutation<unknown>();
  const [archivingId, setArchivingId] = useState<string>();
  const [openingFileId, setOpeningFileId] = useState<string>();
  // The copy opens in a new tab through a link that lasts a minute. The tab
  // opens before the request so a popup blocker allows it.
  const openFile = (id: string) => {
    if (openingFileId) return;
    const opened = window.open('', '_blank');
    if (opened) opened.opener = null;
    setOpeningFileId(id);
    void client
      .GET(filePath, {
        headers,
        params: { path: { ...path, documentId: id } },
      })
      .then((response) => {
        const url = unwrap(response).url;
        if (opened) opened.location.href = url;
        else window.location.assign(url);
      })
      .catch(() => {
        // The new tab says what happened; the register stays as it was.
        if (opened) {
          opened.document.title = 'Copy unavailable';
          opened.document.body.textContent =
            'The copy could not be opened. Close this tab and try again.';
        }
      })
      .finally(() => setOpeningFileId(undefined));
  };
  if (!enabled) return undefined;
  return {
    state: queryView(register, "Reading the site's documents."),
    onRetry: () => void register.refetch(),
    ...(data ? { summary: data.summary } : {}),
    documents: (data?.documents ?? []).map((document) =>
      documentRow(document, label),
    ),
    missing: (data?.missing ?? []).map((key) => ({ key, label: label(key) })),
    ...(editable && data
      ? {
          form: {
            ...form,
            onDraftChange: (next: TrackedDocumentDraft) => {
              if (next.file !== form.draft.file) setProgress({ kind: 'idle' });
              form.onDraftChange(next);
            },
            types,
            progress,
            ...(editing ? { editing: editing.title } : {}),
            ...(editing?.file
              ? { currentFile: { name: editing.file.name } }
              : {}),
            onCancelEdit: () => {
              setProgress({ kind: 'idle' });
              setTarget((current) => ({ round: current.round + 1 }));
            },
          },
          accept: complianceFileAccept,
          fileDescription:
            'A PDF or photo (PNG, JPEG or WebP), up to 25 MB. It is checked for malware before it is kept.',
          onEdit: (id: string) =>
            setTarget((current) => ({ editing: id, round: current.round + 1 })),
          onRecordMissing: (key: string) =>
            setTarget((current) => ({ type: key, round: current.round + 1 })),
          onArchive: (id: string) => {
            const document = data.documents.find((item) => item.id === id);
            if (!document || archive.pending) return;
            setArchivingId(id);
            void archive.execute(
              async () =>
                unwrap(
                  await client.POST(archivePath, {
                    headers,
                    params: { path: { ...path, documentId: id } },
                    body: { expectedRevision: document.revision },
                  }),
                ),
              {
                onAccepted: () => setArchivingId(undefined),
                refresh: [register.refetch],
              },
            );
          },
          ...(archivingId && archive.pending ? { archivingId } : {}),
        }
      : {}),
    ...(data
      ? {
          onOpenFile: openFile,
          ...(openingFileId ? { openingFileId } : {}),
        }
      : {}),
  };
}
