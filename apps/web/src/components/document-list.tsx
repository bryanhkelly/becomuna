import {
  Button,
  DirectoryTable,
  Drawer,
  EmptyState,
  Notice,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { formatDate } from '../lib/format.js';
import {
  documentCanBeRead,
  documentFile,
  documentIsSaved,
  documentOrigin,
  type MyDocument,
} from '../lib/my-documents.js';
import { queryView } from '../lib/page-state.js';
import { useDocuments } from '../lib/use-documents.js';
import { DocumentReading } from './document-reading.js';
import { UploadedDocumentVersions } from './uploaded-document.js';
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

/**
 * The files of one person or class on that record, newest first. It is the
 * same read as Documents, so a record never lists a file its reader could not
 * find there.
 */
export function DocumentList({
  personId,
  classId,
}: {
  personId?: string;
  classId?: string;
}) {
  const navigate = useGuardedNavigate();
  const [versionsOf, setVersionsOf] = useState<MyDocument>();
  const [reading, setReading] = useState<MyDocument>();
  const {
    documents,
    rows,
    more,
    showMore,
    refetch,
    recordOf,
    open,
    opening,
    problem,
  } = useDocuments({ personId, classId });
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
            onClick: open,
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
            title="No documents you can open here"
            description="Files appear here once you can open them."
          />
        }
        pagination={
          more ? (
            <Button
              type="button"
              variant="secondary"
              disabled={documents.loading}
              onClick={showMore}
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
      <DocumentReading
        document={reading}
        onClose={() => setReading(undefined)}
      />
    </Stack>
  );
}
