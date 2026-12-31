import {
  Button,
  DashboardPanel,
  DashboardPreviewList,
  DashboardTaskQueue,
  Link,
  Notice,
} from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import { unwrap } from '../lib/api.js';
import type { HomeTask } from '../lib/home-tasks.js';
import { useSdkQuery } from '../lib/query.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { clearRecentDestinations } from '../lib/recent-destinations.js';
import type { RecordShortcut } from '../lib/record-shortcut.js';
import { useRecordShortcuts } from '../lib/record-shortcuts.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useGuardedNavigate } from './unsaved-changes-guard.js';

/** Shown wherever a list behind Home could not be read. */
export function HomeReadNotice({ failed }: { failed: boolean }) {
  return failed ? (
    <Notice tone="attention">
      Some of your lists could not be checked, so more may be waiting than Home
      shows. Reload the page to try again.
    </Notice>
  ) : null;
}

/** The first things that need the person, each opening where it is done. */
export function HomeTaskQueue({
  tasks,
  loading,
  failed,
  action,
}: {
  tasks: readonly HomeTask[];
  /** Where the full list opens. */
  action?: ReactNode;
  loading: boolean;
  failed: boolean;
}) {
  const navigate = useGuardedNavigate();
  return (
    <>
      <HomeReadNotice failed={failed} />
      <DashboardTaskQueue
        title="What needs you"
        items={tasks}
        {...(action ? { action } : {})}
        onOpen={(id) => {
          const task = tasks.find((item) => item.id === id);
          if (task) void navigate(task.href);
        }}
        {...(loading && !tasks.length
          ? { loading: 'Checking what needs you.' }
          : {})}
        emptyMessage={
          failed
            ? 'Nothing found in the lists that loaded.'
            : 'Nothing needs you right now.'
        }
      />
    </>
  );
}

/** Announcements and other highlights for this workspace, when there are any. */
export function HomeHighlights() {
  const { client, headers, scopeKey } = useScopedSdk();
  const highlights = useSdkQuery(
    `${scopeKey}:dashboard-highlights`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/dashboard-highlights', { headers, signal }),
      ),
  );
  const items = (highlights.data?.items ?? []).flatMap((item) =>
    item.link ? [{ id: item.id, title: item.title, href: item.link }] : [],
  );
  return items.length ? (
    <DashboardPanel title="Highlights">
      <DashboardPreviewList items={items} />
    </DashboardPanel>
  ) : null;
}

const shortcutItems = (items: readonly RecordShortcut[]) =>
  items.map((item) => ({
    id: item.href,
    title: item.title,
    description: [item.kindLabel, item.detail].filter(Boolean).join(' · '),
    href: item.href,
  }));

/** The person's favorites, and the records they opened recently on this
 * device, when there are any. Both show names as they are now. */
export function HomeShortcuts() {
  const scope = useRecentDestinationScope();
  const { favorites, recent } = useRecordShortcuts();
  return (
    <>
      {favorites.length ? (
        <DashboardPanel title="Favorites">
          <DashboardPreviewList items={shortcutItems(favorites.slice(0, 8))} />
        </DashboardPanel>
      ) : null}
      {recent.length ? (
        <DashboardPanel
          title="Recently opened"
          action={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => clearRecentDestinations(scope)}
            >
              Clear
            </Button>
          }
        >
          <DashboardPreviewList items={shortcutItems(recent)} />
        </DashboardPanel>
      ) : null}
    </>
  );
}

/** Opens every waiting item, where Home shows a line for each kind. */
export function OpenWorkQueue() {
  return <Link href="/work">Open Work queue</Link>;
}

export function ViewReporting() {
  return <Link href="/intelligence">View reporting</Link>;
}
