import { Button, Drawer, Notice, QueryState, Stack } from '@becomuna/brentwood';
import {
  DocumentsPage as DocumentsView,
  type DocumentListItem,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import {
  DocumentUploadForm,
  mayUploadDocuments,
} from '../components/document-choice.js';
import { DocumentReading } from '../components/document-reading.js';
import { SavedViews } from '../components/saved-views.js';
import {
  useOpenUploadedDocument,
  useUploadedDocumentVersions,
} from '../components/uploaded-document.js';
import { fileName } from '../lib/file-label.js';
import { formatDate } from '../lib/format.js';
import {
  documentCanBeRead,
  documentFile,
  documentGroupLabels,
  documentGroups,
  documentIsSaved,
  documentSource,
  type DocumentGroup,
  type MyDocument,
} from '../lib/my-documents.js';
import { queryView } from '../lib/page-state.js';
import { refreshSdkResources } from '../lib/query.js';
import { useUrlChoice } from '../lib/url-state.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useDocuments } from '../lib/use-documents.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type GroupChoice = DocumentGroup | '';
const longestSearch = 80;

/** Only the person who uploaded a document has all its versions. */
const hasVersions = (item: MyDocument) =>
  item.source === 'uploaded-document' && item.versions !== null;

/**
 * /documents: every file the person may already open, wherever it lives. The
 * files stay with their records, whose own downloads open them.
 */
export function DocumentsPage() {
  const { session } = useScopedSdk();
  const [group, setGroup] = useUrlChoice<GroupChoice>(
    'group',
    ['', ...documentGroups],
    '',
  );
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const [uploading, setUploading] = useState(false);
  const [added, setAdded] = useState('');
  const [chosen, setChosen] = useState<MyDocument>();
  const [adding, setAdding] = useState(false);
  const [reading, setReading] = useState<MyDocument>();
  const documents = useDocuments({ group, search });
  const { rows, refetch, recordOf, opening, problem } = documents;
  const versions = useUploadedDocumentVersions(
    chosen && hasVersions(chosen) ? chosen.documentId : undefined,
  );
  const version = useOpenUploadedDocument();
  const organizationId = session?.workspace.organizationId;
  const mayUpload = Boolean(organizationId) && mayUploadDocuments(session);
  const newest = versions.data?.items[0];

  const choose = (item: MyDocument | undefined) => {
    setAdding(false);
    setChosen(item);
  };
  const listItem = (item: MyDocument): DocumentListItem => {
    const href = recordOf(item);
    return {
      id: item.key,
      title: item.title,
      ...(item.fileName ? { fileName: item.fileName } : {}),
      source: documentSource(item),
      ...(item.context || href
        ? {
            record: {
              label: item.context ?? 'Open the record',
              ...(href ? { href } : {}),
            },
          }
        : {}),
      ...(item.personName ? { personName: item.personName } : {}),
      file: documentFile(item),
      updated: formatDate(item.updatedAt),
      open: {
        label: documentIsSaved(item) ? 'Download' : 'Open file',
        onOpen: () => documents.open(item),
        pending: opening === item.key,
        disabled: opening !== undefined,
      },
      commands: documentCanBeRead(item)
        ? [
            {
              id: 'summarize',
              label: 'Summarize',
              onSelect: () => {
                choose(undefined);
                setReading(item);
              },
            },
          ]
        : [],
    };
  };
  const chosenItem = chosen && listItem(chosen);
  return (
    <DocumentsView
      frameId="main-content"
      query={query}
      onQueryChange={(value) => setQuery(value.slice(0, longestSearch))}
      groups={[
        { id: 'all', label: 'All documents' },
        ...documentGroups
          .filter(
            (id) =>
              id !== 'organization' || group === id || Boolean(organizationId),
          )
          .map((id) => ({ id, label: documentGroupLabels[id] })),
      ]}
      group={group || 'all'}
      onGroupChange={(id) =>
        setGroup(documentGroups.find((item) => item === id) ?? '')
      }
      savedViews={<SavedViews list="documents" />}
      {...(mayUpload
        ? {
            actions: (
              <Button type="button" onClick={() => setUploading(true)}>
                Upload a document
              </Button>
            ),
          }
        : {})}
      {...(problem
        ? { command: { kind: 'failed', detail: problem } }
        : added
          ? {
              command: {
                kind: 'accepted',
                detail: `${added} is in your documents.`,
              },
            }
          : {})}
      {...(rows.some((item) => item.source === 'released-record')
        ? {
            notice: 'A school can see when you open a copy it released to you.',
          }
        : {})}
      documents={rows.map(listItem)}
      state={queryView(documents.documents, 'Loading your documents.')}
      onRetry={() => void refetch().catch(() => undefined)}
      {...(documents.more
        ? {
            more: {
              onMore: documents.showMore,
              loading: documents.documents.loading,
            },
          }
        : {})}
      onSelect={(id) => choose(rows.find((item) => item.key === id))}
      {...(chosen && chosenItem
        ? {
            detail: {
              document: chosenItem,
              facts: [
                { label: 'From', value: chosenItem.source },
                ...(chosenItem.record?.label && chosen.context
                  ? [{ label: 'Belongs to', value: chosen.context }]
                  : []),
                ...(chosen.personName
                  ? [{ label: 'For', value: chosen.personName }]
                  : []),
                { label: 'File', value: chosenItem.file },
                { label: 'Updated', value: chosenItem.updated },
              ],
              ...(versions.data
                ? {
                    versions: versions.data.items.map((item, index) => ({
                      id: item.versionId,
                      label: `Version ${item.revision}`,
                      detail: `${fileName(item, 'File')}. Added ${formatDate(item.addedAt)}`,
                      current: index === 0,
                      open: {
                        label: 'Open',
                        onOpen: () => void version.open(item.versionId),
                      },
                    })),
                  }
                : {}),
              onClose: () => choose(undefined),
              children: (
                <Stack>
                  {problem || version.problem ? (
                    <Notice tone="danger" announcement="assertive">
                      {version.problem || problem}
                    </Notice>
                  ) : null}
                  {hasVersions(chosen) ? (
                    <QueryState
                      state={queryView(versions, 'Loading versions.')}
                      onRetry={() =>
                        void versions.refetch().catch(() => undefined)
                      }
                    >
                      <Stack>
                        {versions.data && !versions.data.complete ? (
                          <Notice tone="info">
                            Only the newest 100 versions are shown.
                          </Notice>
                        ) : null}
                        {versions.data?.canAddVersion &&
                        newest &&
                        chosen.organizationId ? (
                          adding ? (
                            <DocumentUploadForm
                              key={newest.versionId}
                              organizationId={chosen.organizationId}
                              relatedId={versions.data.operationId}
                              value={newest.versionId}
                              startAsVersion
                              submitLabel="Add this version"
                              onAdded={() => {
                                setAdding(false);
                                void versions.refetch().catch(() => undefined);
                                void refetch().catch(() => undefined);
                              }}
                            />
                          ) : (
                            <div>
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => setAdding(true)}
                              >
                                Add a new version
                              </Button>
                            </div>
                          )
                        ) : null}
                      </Stack>
                    </QueryState>
                  ) : null}
                </Stack>
              ),
            },
          }
        : {})}
      overlays={
        <>
          <Drawer
            title="Upload a document"
            description="It is kept with your organization’s documents. You can open it here and choose it wherever a form asks for a document."
            open={uploading}
            onClose={() => setUploading(false)}
          >
            {uploading && organizationId ? (
              <DocumentUploadForm
                organizationId={organizationId}
                relatedId={undefined}
                value=""
                submitLabel="Upload"
                onAdded={(record) => {
                  setAdded(record.label);
                  void refreshSdkResources('my-documents');
                  setUploading(false);
                }}
              />
            ) : null}
          </Drawer>
          <DocumentReading
            document={reading}
            onClose={() => setReading(undefined)}
          />
        </>
      }
    />
  );
}
