import {
  PersonalActivityPage as PersonalActivityView,
  PersonalEventHistory,
  type PersonalClassHistory,
  type PersonalEventHistoryProps,
  type PersonalSessionActivity,
} from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import { recordedActivityLabel } from '../lib/activity-labels.js';
import { downloadActivityExport } from '../lib/activity-export.js';
import { unwrap } from '../lib/api.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { commandState, queryView } from '../lib/page-state.js';
import {
  classRecordLink,
  organizationRecordLink,
} from '../lib/person-record-links.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useIdentityConfirmation } from '../components/identity-confirmation.js';

const page = {
  title: 'My Activity',
  subtitle: 'Your participation history, independent of institutional roles.',
};

export function PersonalActivityPage() {
  const { session } = useSession();
  return isPersonalContext(session) ? (
    <PersonalActivity />
  ) : (
    <PersonalActivityView
      frameId="main-content"
      {...page}
      restriction="Switch to your own account context to see your personal history."
    />
  );
}

function PersonalActivity() {
  const classHistory = useClassHistory();
  const events = useEventHistory();
  const { sessionActivity, identityDialog } = useSessionActivity();
  return (
    <PersonalActivityView
      frameId="main-content"
      {...page}
      classHistory={classHistory}
      eventHistory={<PersonalEventHistory {...events} />}
      sessionActivity={{
        ...sessionActivity,
        identityConfirmation: identityDialog,
      }}
    />
  );
}

/** Class placements across organizations, from `/api/v1/me/participation`. */
function useClassHistory(): PersonalClassHistory {
  const { client, session, scopeKey } = useScopedSdk();
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors[cursors.length - 1];
  const history = useSdkQuery(
    `${scopeKey}:personal-class-history:${cursor ?? 'first'}`,
    async (signal) => {
      if (!isPersonalContext(session)) {
        throw new Error('Restore your own account context.');
      }
      // Personal participation is authorized by the server's self context.
      // Do not infer institutional authority from the returned records.
      return unwrap(
        await client.GET('/api/v1/me/participation', {
          signal,
          params: {
            query: { limit: 50, ...(cursor ? { cursor } : {}) },
          },
        }),
      );
    },
  );
  const items = history.data?.items ?? [];
  const view = queryView(history, 'Loading your Class history.');
  return {
    state:
      view.kind === 'ready' ? { kind: 'ready', isEmpty: !items.length } : view,
    items: items.map((item) => ({
      id: item.id,
      title: item.title,
      href: classRecordLink(item.classId).href,
      stateLabel: item.state,
      modeLabel: `${item.creditMode} · ${item.deliveryMode}`,
      ...(item.startsAt
        ? {
            startsAt: {
              dateTime: item.startsAt,
              label: formatDate(item.startsAt),
            },
          }
        : {}),
      ...(item.endsAt
        ? { endsAt: { dateTime: item.endsAt, label: formatDate(item.endsAt) } }
        : {}),
    })),
    onRetry: () => void history.refetch(),
    supportHref: '/learning/support',
    paging: {
      hasPrevious: cursors.length > 1,
      hasNext: Boolean(history.data?.nextCursor),
      busy: history.loading,
      pageLabel: `Page ${cursors.length}`,
      onPrevious: () => setCursors((current) => current.slice(0, -1)),
      onNext: () => {
        const next = history.data?.nextCursor;
        if (next && !cursors.includes(next)) {
          setCursors((current) => [...current, next]);
        }
      },
    },
  };
}

/** Linked community event registrations, from `/api/v1/me/events`. */
function useEventHistory(): PersonalEventHistoryProps {
  const { client, session, scopeKey } = useScopedSdk();
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors[cursors.length - 1];
  const events = useSdkQuery(
    `${scopeKey}:personal-event-history:${cursor ?? 'first'}`,
    async (signal) => {
      if (!isPersonalContext(session)) {
        throw new Error('Restore your own account context.');
      }
      return unwrap(
        await client.GET('/api/v1/me/events', {
          signal,
          params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
        }),
      );
    },
  );
  const nextCursor = events.data?.nextCursor;
  return {
    history: queryView(events, 'Loading your event history.'),
    items: (events.data?.items ?? []).map((item) => ({
      id: item.id,
      title: item.title,
      organizationName: item.organizationName,
      organizationHref: organizationRecordLink(item.organizationId).href,
      registrationLabel: item.registrationState.replaceAll('_', ' '),
      eventLabel: item.eventState.replaceAll('_', ' '),
      startsAt: item.startsAt,
      startsLabel: formatDateTime(item.startsAt, { timeZone: item.timezone }),
      endsAt: item.endsAt,
      endsLabel: formatDateTime(item.endsAt, { timeZone: item.timezone }),
      timezone: item.timezone,
    })),
    onRetry: () => void events.refetch(),
    page: cursors.length,
    canGoPrevious: !events.loading && cursors.length > 1,
    canGoNext: !events.loading && Boolean(nextCursor),
    onPrevious: () => setCursors((current) => current.slice(0, -1)),
    onNext: () => {
      if (nextCursor && !cursors.includes(nextCursor)) {
        setCursors((current) => [...current, nextCursor]);
      }
    },
  };
}

/** Pages and actions recorded in the personal area, with download and clearing. */
function useSessionActivity(): {
  sessionActivity: Omit<PersonalSessionActivity, 'identityConfirmation'>;
  identityDialog: ReactNode;
} {
  const { client, session, scopeKey } = useScopedSdk();
  const recorded = useSdkQuery(
    `${scopeKey}:personal-recorded-activity`,
    async (signal) => {
      if (!isPersonalContext(session)) {
        throw new Error('Restore your own account context.');
      }
      return unwrap(
        await client.GET('/api/v1/me/activity-events', {
          signal,
          params: { query: { limit: 25 } },
        }),
      );
    },
  );
  const erase = useSdkMutation<{ erasedCount: number }>();
  const [confirming, setConfirming] = useState(false);
  const identity = useIdentityConfirmation();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string>();
  async function exportActivity() {
    setExporting(true);
    setExportError(undefined);
    try {
      downloadActivityExport(
        unwrap(await client.GET('/api/v1/me/activity-events/export', {})),
      );
    } catch (cause) {
      setExportError(
        cause instanceof Error && cause.message
          ? cause.message
          : 'Your activity could not be downloaded. Try again.',
      );
    } finally {
      setExporting(false);
    }
  }
  async function eraseActivity() {
    const accepted = await erase.execute(
      async () => unwrap(await client.DELETE('/api/v1/me/activity-events', {})),
      { intent: 'erase-activity', refresh: [() => recorded.refetch()] },
    );
    if (accepted) setConfirming(false);
  }
  // Clearing is permanent, so the server asks for a recent confirmation.
  async function clearActivity() {
    setConfirming(false);
    await identity.confirmThen(eraseActivity);
  }
  const erased = erase.result?.erasedCount ?? 0;
  const items = recorded.data?.items ?? [];
  const view = queryView(recorded, 'Loading recorded activity.');
  return {
    identityDialog: identity.dialog,
    sessionActivity: {
      state:
        view.kind === 'ready'
          ? { kind: 'ready', isEmpty: !items.length }
          : view,
      items: items.map((item) => ({
        id: item.id,
        label: recordedActivityLabel(item.pageId, item.actionId),
        recordedAt: {
          dateTime: item.receivedAt,
          label: formatDateTime(item.receivedAt),
        },
      })),
      onRetry: () => void recorded.refetch(),
      onRefresh: () => void recorded.refetch(),
      refreshing: recorded.loading,
      onDownload: () => void exportActivity(),
      downloading: exporting,
      ...(exportError ? { downloadError: exportError } : {}),
      clear: {
        command: commandState(
          erase,
          erased === 0
            ? 'There was no recorded activity to clear.'
            : `Cleared ${erased} recorded ${erased === 1 ? 'entry' : 'entries'}.`,
          'Your activity could not be cleared. Try again.',
        ),
        confirming,
        onRequest: () => setConfirming(true),
        onConfirm: () => void clearActivity(),
        onCancel: () => {
          if (!erase.pending) setConfirming(false);
        },
      },
    },
  };
}
