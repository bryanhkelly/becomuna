import {
  Button,
  DirectoryPage,
  DirectoryTable,
  EmptyState,
  Inline,
  Notice,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { useEffect, useRef, useState } from 'react';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDate } from '../lib/format.js';
import {
  documentFile,
  documentGroupLabels,
  documentGroups,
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
import { useUrlChoice } from '../lib/url-state.js';
import { SavedViews } from '../components/saved-views.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type GroupChoice = DocumentGroup | '';
const longestSearch = 80;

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
  const choices = (['', ...documentGroups] as const).filter(
    (choice) =>
      choice !== 'organization' ||
      group === choice ||
      Boolean(session?.workspace.organizationId),
  );
  return (
    <DirectoryPage
      frameId="main-content"
      title="Documents"
      subtitle="Files you can open, from your classes, records, applications and purchases."
      query={query}
      onQueryChange={(value) => setQuery(value.slice(0, longestSearch))}
      searchLabel="Find a document"
      searchPlaceholder="Name, class or person"
      filters={
        <Stack>
          <Inline>
            {choices.map((choice) => (
              <Button
                key={choice || 'all'}
                type="button"
                variant={group === choice ? 'secondary' : 'outline'}
                aria-pressed={group === choice}
                onClick={() => setGroup(choice)}
              >
                {choice ? documentGroupLabels[choice] : 'All'}
              </Button>
            ))}
          </Inline>
          <SavedViews list="documents" />
        </Stack>
      }
    >
      <DocumentList key={`${group}:${search}`} group={group} search={search} />
    </DirectoryPage>
  );
}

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

function DocumentList({
  group,
  search,
}: {
  group: GroupChoice;
  search: string;
}) {
  const { client, headers, session, scopeKey } = useScopedSdk();
  const navigate = useGuardedNavigate();
  const epoch = useQueryEpoch();
  const [pages, setPages] = useState(1);
  const [opening, setOpening] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const documents = useSdkQuery(
    scopedResourceKey(scopeKey, 'my-documents', [group, search]),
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
            allowed: (item) => recordOf(item) !== null,
            onClick: (item) => {
              const path = recordOf(item);
              if (path) navigate(path);
            },
          },
        ]}
        empty={
          <EmptyState
            title={search ? 'No documents match' : 'No documents here yet'}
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
    </Stack>
  );
}
