import { useEffect, useRef, useState } from 'react';
import { unwrap } from './api.js';
import { localDaysRange } from './home-tasks.js';
import { isPersonalContext } from './personal-context.js';
import { scopedResourceKey, useSdkQuery } from './query.js';
import { localDateKey } from './school-operations.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { workItemsResource } from './work-items-resource.js';
import type { WorkItem, WorkKind, WorkPage } from './work-items.js';

export type WorkList = Pick<WorkPage, 'counts' | 'kinds'> & {
  items: WorkItem[];
  /** Whether more is waiting than was read. */
  more: boolean;
};

const none: WorkList = {
  items: [],
  counts: { overdue: 0, today: 0, upcoming: 0, waiting: 0 },
  kinds: [],
  more: false,
};

/**
 * What is waiting for the signed-in person here, of one kind when named. The
 * server decides what it is and who may act on it; Home, Site settings and
 * the Work queue share the same read.
 */
export function useWorkItems(kind?: WorkKind, enabled = true) {
  const { client, headers, session, scopeKey } = useScopedSdk();
  const ready = enabled && isPersonalContext(session);
  const [pages, setPages] = useState(1);
  const now = new Date();
  const range = localDaysRange(now, 0, 0);
  const today = localDateKey(now);
  const query = useSdkQuery<WorkList>(
    scopedResourceKey(scopeKey, workItemsResource, [
      today,
      kind ?? null,
      ...(ready ? [] : ['off']),
    ]),
    async (signal) => {
      if (!ready) return none;
      const items = new Map<string, WorkItem>();
      let read: WorkPage | undefined;
      for (let page = 0; page < pages; page += 1) {
        read = unwrap(
          await client.GET('/api/v1/me/work-items', {
            headers,
            signal,
            params: {
              query: {
                today,
                ...range,
                limit: 100,
                ...(kind ? { kind } : {}),
                ...(read?.nextCursor ? { cursor: read.nextCursor } : {}),
              },
            },
          }),
        );
        // Work can move between two pages while they are read.
        for (const item of read.items) items.set(item.key, item);
        if (!read.nextCursor) break;
      }
      return read
        ? {
            items: [...items.values()],
            counts: read.counts,
            kinds: read.kinds,
            more: read.nextCursor !== null,
          }
        : none;
    },
    { retainOnTransientError: true },
  );
  // The list already on screen stays while a longer one is read.
  const shown = useRef(pages);
  const { refetch } = query;
  useEffect(() => {
    if (shown.current === pages) return;
    shown.current = pages;
    void refetch().catch(() => undefined);
  }, [pages, refetch]);
  return {
    ...query,
    list: query.data ?? none,
    showMore: () => setPages((current) => current + 1),
  };
}
