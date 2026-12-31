import { hasWorkspaceExperience } from '@becomuna/sdk';
import { useEffect, useRef, useState } from 'react';
import { requestErrorMessage } from './api-error.js';
import { unwrap } from './api.js';
import {
  documentRecordPath,
  openDocument,
  type DocumentGroup,
  type DocumentsPage as DocumentsRead,
  type MyDocument,
} from './my-documents.js';
import {
  isQueryEpochCurrent,
  scopedResourceKey,
  useQueryEpoch,
  useSdkQuery,
} from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/**
 * The files the reader may already open, newest first, with how to open one
 * and where its record is. Documents and record pages share this read.
 */
export function useDocuments({
  group = '',
  search = '',
  personId,
  classId,
}: {
  group?: DocumentGroup | '';
  search?: string;
  personId?: string | undefined;
  classId?: string | undefined;
}) {
  const { client, headers, session, scopeKey } = useScopedSdk();
  const epoch = useQueryEpoch();
  const key = scopedResourceKey(scopeKey, 'my-documents', [
    group,
    search,
    personId ?? '',
    classId ?? '',
  ]);
  // Another list starts from its first page.
  const [read, setRead] = useState({ key, pages: 1 });
  const pages = read.key === key ? read.pages : 1;
  const [opening, setOpening] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const documents = useSdkQuery(key, async (signal) => {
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
  });
  // The list already on screen stays while a longer one is read.
  const shown = useRef({ key, pages });
  const { refetch } = documents;
  useEffect(() => {
    const longer = shown.current.key === key && shown.current.pages !== pages;
    shown.current = { key, pages };
    if (longer) void refetch().catch(() => undefined);
  }, [key, pages, refetch]);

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
  return {
    documents,
    rows: documents.data?.items ?? [],
    more: documents.data?.more === true,
    showMore: () => setRead({ key, pages: pages + 1 }),
    refetch,
    recordOf,
    open: (item: MyDocument) => void open(item),
    /** The key of the document that is being opened. */
    opening,
    problem,
  };
}
