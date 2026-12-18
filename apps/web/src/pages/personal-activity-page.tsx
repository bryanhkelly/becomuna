import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { recordedActivityLabel } from '../lib/activity-labels.js';
import {
  ActionDialog,
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  Notice,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PersonalEventHistory } from './personal-events-page.js';
import { unwrap } from '../lib/api.js';
import { classRecordLink } from '../lib/person-record-links.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useSession } from '../lib/session.js';
import { downloadActivityExport } from '../lib/activity-export.js';
import { useIdentityConfirmation } from '../components/identity-confirmation.js';

function PersonalClassHistory() {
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

  return (
    <>
      <Notice tone="info">
        Class placements and linked community event registrations are shown
        across organizations. Credentials and other experience sources are not
        included yet.
      </Notice>
      <QueryState
        loading={history.loading ? 'Loading your Class history.' : undefined}
        error={
          history.error instanceof Error ? history.error.message : undefined
        }
        onRetry={() => void history.refetch()}
        isEmpty={!history.loading && history.data?.items.length === 0}
        empty={<EmptyState title="No Class placements on this page" />}
      >
        <ul className="workspace-list">
          {history.data?.items.map((item) => (
            <li key={item.id}>
              <StatusBadge>{item.state}</StatusBadge>
              <Link to={classRecordLink(item.classId).href}>
                <strong>{item.title}</strong>
              </Link>
              <small>
                {item.creditMode} · {item.deliveryMode}
              </small>
              {item.startsAt ? (
                <time dateTime={item.startsAt}>
                  {formatDate(item.startsAt)}
                </time>
              ) : null}
              {item.endsAt ? (
                <small>
                  Ends{' '}
                  <time dateTime={item.endsAt}>{formatDate(item.endsAt)}</time>
                </small>
              ) : null}
            </li>
          ))}
        </ul>
      </QueryState>
      <div className="action-row">
        <Button
          type="button"
          variant="outline"
          data-activity-action="me.activity.previous"
          disabled={history.loading || cursors.length === 1}
          onClick={() => setCursors((current) => current.slice(0, -1))}
        >
          Previous
        </Button>
        <span>Page {cursors.length}</span>
        <Button
          type="button"
          variant="outline"
          data-activity-action="me.activity.next"
          disabled={history.loading || !history.data?.nextCursor}
          onClick={() => {
            const next = history.data?.nextCursor;
            if (next && !cursors.includes(next)) {
              setCursors((current) => [...current, next]);
            }
          }}
        >
          Next
        </Button>
      </div>
    </>
  );
}

function RecordedSessionActivity() {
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
  return (
    <>
      <p>
        Pages you opened and actions you took in your personal area during this
        sign-in. Only you can see this. It is not an attendance or learning
        record, and it is deleted automatically after 90 days.
      </p>
      {erase.accepted && erase.result ? (
        <Notice tone="success">
          {erase.result.erasedCount === 0
            ? 'There was no recorded activity to clear.'
            : `Cleared ${erase.result.erasedCount} recorded ${erase.result.erasedCount === 1 ? 'entry' : 'entries'}.`}
        </Notice>
      ) : null}
      {exportError ? <Notice tone="danger">{exportError}</Notice> : null}
      {erase.error !== undefined ? (
        <Notice tone="danger">
          {erase.error instanceof Error && erase.error.message
            ? erase.error.message
            : 'Your activity could not be cleared. Try again.'}
        </Notice>
      ) : null}
      <QueryState
        loading={recorded.loading ? 'Loading recorded activity.' : undefined}
        error={
          recorded.error instanceof Error ? recorded.error.message : undefined
        }
        onRetry={() => void recorded.refetch()}
        isEmpty={!recorded.loading && recorded.data?.items.length === 0}
        empty={<EmptyState title="Nothing recorded in this session yet" />}
      >
        <ul className="workspace-list">
          {recorded.data?.items.map((item) => (
            <li key={item.id}>
              <strong>
                {recordedActivityLabel(item.pageId, item.actionId)}
              </strong>
              <time dateTime={item.receivedAt}>
                {formatDateTime(item.receivedAt)}
              </time>
            </li>
          ))}
        </ul>
      </QueryState>
      <div className="action-row">
        <Button
          type="button"
          variant="outline"
          data-activity-action="me.activity.refresh"
          disabled={recorded.loading}
          onClick={() => void recorded.refetch()}
        >
          Refresh
        </Button>
        <Button
          type="button"
          variant="outline"
          data-activity-action="me.activity.export"
          disabled={exporting}
          onClick={() => void exportActivity()}
        >
          Download my activity
        </Button>
        <Button
          type="button"
          variant="outline"
          data-activity-action="me.activity.clear"
          disabled={erase.pending}
          onClick={() => setConfirming(true)}
        >
          Clear my activity
        </Button>
      </div>
      <ActionDialog
        open={confirming}
        title="Clear your recorded activity?"
        description="This permanently deletes the pages and actions recorded for you in every sign-in session. Your classes, events and other records are not affected."
        confirmLabel="Clear activity"
        destructive
        pending={erase.pending}
        pendingLabel="Clearing"
        onConfirm={() => void clearActivity()}
        onClose={() => {
          if (!erase.pending) setConfirming(false);
        }}
      />
      {identity.dialog}
    </>
  );
}

export function PersonalActivityPage() {
  const { session } = useSession();
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Personal account"
        title="My Activity"
        subtitle="Your participation history, independent of institutional roles."
      />
      {isPersonalContext(session) ? (
        <div className="page-stack">
          <section aria-label="Class participation">
            <h2>Classes</h2>
            <div className="action-row">
              <Link to="/learning/support">Support and safety reporting</Link>
            </div>
            <PersonalClassHistory />
          </section>
          <section aria-label="Event participation">
            <h2>Events</h2>
            <PersonalEventHistory />
          </section>
          <section aria-label="Recorded activity this session">
            <h2>This session</h2>
            <RecordedSessionActivity />
          </section>
        </div>
      ) : (
        <Notice tone="info">
          Switch to your own account context to see your personal history.
        </Notice>
      )}
    </PageFrame>
  );
}
