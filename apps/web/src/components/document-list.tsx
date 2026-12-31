import {
  Button,
  DirectoryTable,
  Drawer,
  EmptyState,
  Notice,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { useEffect, useRef, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDate } from '../lib/format.js';
import {
  documentCanBeRead,
  documentFile,
  documentIsSaved,
  documentOrigin,
  documentRecordPath,
  openDocument,
  type DocumentGroup,
  type DocumentsPage as DocumentsRead,
  type MyDocument,
} from '../lib/my-documents.js';
import { queryView } from '../lib/page-state.js';
import {
  isQueryEpochCurrent,
  scopedResourceKey,
  useQueryEpoch,
  useSdkQuery,
} from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { UploadedDocumentVersions } from './uploaded-document.js';
import { WritingHelp, type WritingChoice } from './writing-help.js';
import { useGuardedNavigate } from './unsaved-changes-guard.js';

const columns: DirectoryColumn<MyDocument>[] = [
  {
    id: 'title',
    title: 'Document',
    render: (item) => (
      <Stack gap="none">
        <span>{item.title}</span>
        {item.fileName ? <span>{item.fileName}</span> : null}
      </Stack>
    ),
  },
  { id: 'origin', title: 'From', render: documentOrigin },
  { id: 'file', title: 'File', render: documentFile },
  {
    id: 'updated',
    title: 'Updated',
    render: (item) => formatDate(item.updatedAt),
  },
];

const readingChoices: readonly WritingChoice[] = [
  { action: 'summary', label: 'Summarize it' },
  { action: 'key_points', label: 'List the key points' },
  { action: 'to_do', label: 'List what it asks someone to do' },
  { action: 'plain_language', label: 'Say it in plain language' },
];

/**
 * Files the reader may already open, newest first: all of them on Documents,
 * or those of one person or class on that record. Both are the same read, so a
 * record never lists a file its reader could not find in Documents.
 */
export function DocumentList({
  group = '',
  search = '',
  personId,
  classId,
}: {
  group?: DocumentGroup | '';
  search?: string;
  personId?: string;
  classId?: string;
}) {
  const { client, headers, session, scopeKey } = useScopedSdk();
  const navigate = useGuardedNavigate();
  const epoch = useQueryEpoch();
  const [pages, setPages] = useState(1);
  const [opening, setOpening] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [versionsOf, setVersionsOf] = useState<MyDocument>();
  const [reading, setReading] = useState<MyDocument>();
  const onRecord = Boolean(personId ?? classId);
  const documents = useSdkQuery(
    scopedResourceKey(scopeKey, 'my-documents', [
      group,
      search,
      personId ?? '',
      classId ?? '',
    ]),
    async (signal) => {
      const items = new Map<string, MyDocument>();
      let read: DocumentsRead | undefined;
      for (let page = 0; page < pages; page += 1) {
        read = unwrap(
          await client.GET('/api/v1/me/documents', {
            headers,
            signal,
            params: {
              query: {
                limit: 50,
                ...(group ? { group } : {}),
                ...(search ? { query: search } : {}),
                ...(personId ? { personId } : {}),
                ...(classId ? { classId } : {}),
                ...(read?.nextCursor ? { cursor: read.nextCursor } : {}),
              },
            },
          }),
        );
        for (const item of read.items) items.set(item.key, item);
        if (!read.nextCursor) break;
      }
      return { items: [...items.values()], more: Boolean(read?.nextCursor) };
    },
  );
  // The list already on screen stays while a longer one is read.
  const shown = useRef(pages);
  const { refetch } = documents;
  useEffect(() => {
    if (shown.current === pages) return;
    shown.current = pages;
    void refetch().catch(() => undefined);
  }, [pages, refetch]);

  const recordOf = (item: MyDocument) =>
    session
      ? documentRecordPath(item, {
          personId: session.context.representedPersonId,
          learner: hasWorkspaceExperience(session.workspace, 'learner'),
          family: hasWorkspaceExperience(session.workspace, 'family'),
        })
      : null;
  const open = async (item: MyDocument) => {
    if (opening) return;
    setOpening(item.key);
    setProblem(undefined);
    try {
      await openDocument(item, { client, headers }, () =>
        isQueryEpochCurrent(epoch),
      );
    } catch (error) {
      setProblem(
        requestErrorMessage(
          error,
          `${item.title} could not be opened. Try again.`,
        ),
      );
    } finally {
      setOpening(undefined);
    }
  };
  const rows = documents.data?.items ?? [];
  return (
    <Stack>
      {problem ? (
        <Notice tone="danger" announcement="assertive">
          {problem}
        </Notice>
      ) : null}
      {rows.some((item) => item.source === 'released-record') ? (
        <Notice tone="info">
          A school can see when you open a copy it released to you.
        </Notice>
      ) : null}
      <DirectoryTable
        label="Documents"
        caption="Documents you can open, newest first."
        rows={rows}
        columns={columns}
        rowKey={(item) => item.key}
        rowLabel={(item) => `${item.title}, ${documentOrigin(item)}`}
        state={queryView(documents, 'Loading your documents.')}
        onRetry={() => void refetch().catch(() => undefined)}
        rowActions={[
          {
            id: 'open',
            label: (item) => (documentIsSaved(item) ? 'Download' : 'Open file'),
            allowed: () => true,
            disabled: () => opening !== undefined,
            onClick: (item) => void open(item),
          },
          {
            id: 'record',
            label: 'Open the record',
            // On a person's or class's own page, only other records.
            allowed: (item) => {
              const path = recordOf(item);
              return (
                path !== null &&
                !(personId && path.endsWith(`/people/${personId}`))
              );
            },
            onClick: (item) => {
              const path = recordOf(item);
              if (path) navigate(path);
            },
          },
          {
            id: 'versions',
            label: 'Versions',
            // Only the person who uploaded a document has all its versions.
            allowed: (item) =>
              item.source === 'uploaded-document' && item.versions !== null,
            onClick: setVersionsOf,
          },
          {
            id: 'summarize',
            label: 'Summarize',
            allowed: documentCanBeRead,
            onClick: setReading,
          },
        ]}
        empty={
          <EmptyState
            title={
              search
                ? 'No documents match'
                : onRecord
                  ? 'No documents you can open here'
                  : 'No documents here yet'
            }
            description={
              search
                ? 'Try another word or choose All.'
                : 'Files appear here once you can open them.'
            }
          />
        }
        pagination={
          documents.data?.more ? (
            <Button
              type="button"
              variant="secondary"
              disabled={documents.loading}
              onClick={() => setPages((current) => current + 1)}
            >
              {documents.loading ? 'Loading more' : 'Show more'}
            </Button>
          ) : undefined
        }
      />
      <Drawer
        title={versionsOf?.title ?? 'Document'}
        description="Every version stays. Whoever used an earlier one keeps it."
        open={Boolean(versionsOf)}
        onClose={() => setVersionsOf(undefined)}
      >
        {versionsOf?.organizationId ? (
          <UploadedDocumentVersions
            key={versionsOf.documentId}
            versionId={versionsOf.documentId}
            organizationId={versionsOf.organizationId}
            onAdded={() => void refetch().catch(() => undefined)}
          />
        ) : null}
      </Drawer>
      <Drawer
        title={reading?.title ?? 'Document'}
        description="A summary, the key points, what to do, or plainer words."
        open={Boolean(reading)}
        size="wide"
        onClose={() => setReading(undefined)}
      >
        {reading?.organizationId ? (
          <WritingHelp
            key={reading.documentId}
            organizationId={reading.organizationId}
            target={{ kind: 'document', subjectId: reading.documentId }}
            title="Help me read this"
            startOpen
            choices={readingChoices}
            parts={[{ name: 'text', label: 'Result', text: '' }]}
          />
        ) : null}
      </Drawer>
    </Stack>
  );
}
