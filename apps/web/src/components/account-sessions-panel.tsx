import { Button, Inline, Notice, Panel, Stack } from '@becomuna/brentwood';
import {
  AccountSessionList,
  type AccountSession,
  type AccountSessionListState,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { orderAccountSessions } from '../lib/account-sessions.js';
import { recordedActivityLabel } from '../lib/activity-labels.js';
import { formatDateTime } from '../lib/format.js';
import { unwrap } from '../lib/api.js';
import { invalidateSdkQuery, useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useIdentityConfirmation } from './identity-confirmation.js';

const pageSize = 25;

function failure(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

/** Where the account is signed in, with remote sign-out. Account-owned: it
 * uses the person's own self context, not the selected workspace. */
export function AccountSessionsPanel() {
  const { client, scopeKey, signOut } = useScopedSdk();
  const [pages, setPages] = useState(1);
  const key = `${scopeKey}:account-sessions`;
  const inventory = useSdkQuery(`${key}:${pages}`, async (signal) => {
    const items: AccountSession[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < pages; page += 1) {
      const result = unwrap(
        await client.GET('/api/v1/auth/sessions', {
          signal,
          params: { query: { limit: pageSize, ...(cursor ? { cursor } : {}) } },
        }),
      );
      items.push(...result.items);
      cursor = result.nextCursor ?? undefined;
      if (!cursor) break;
    }
    return { items, more: Boolean(cursor) };
  });
  const revokeOne = useSdkMutation<string>();
  const revokeOthers = useSdkMutation<{ revokedCount: number }>();
  const [revokingId, setRevokingId] = useState<string>();
  const [outcome, setOutcome] = useState<
    { tone: 'success' | 'danger'; text: string } | undefined
  >();
  const refresh = [() => invalidateSdkQuery(`${key}:${pages}`)];
  const { confirmThen, dialog } = useIdentityConfirmation();

  async function revoke(sessionId: string) {
    setRevokingId(sessionId);
    setOutcome(undefined);
    try {
      const accepted = await revokeOne.execute(
        async () => {
          const result = await client.DELETE(
            '/api/v1/auth/sessions/{sessionId}',
            { params: { path: { sessionId } } },
          );
          if (result.error) unwrap(result);
          return sessionId;
        },
        { intent: `revoke:${sessionId}`, refresh },
      );
      setOutcome(
        accepted
          ? { tone: 'success', text: 'That session is signed out.' }
          : undefined,
      );
    } finally {
      setRevokingId(undefined);
    }
  }

  async function revokeAllOthers() {
    setOutcome(undefined);
    // Signing out every other device needs a recent confirmation that it is
    // this person, not just someone holding an unlocked session.
    await confirmThen(signOutOthers);
  }

  async function signOutOthers() {
    const accepted = await revokeOthers.execute(
      async () =>
        unwrap(await client.DELETE('/api/v1/auth/sessions/others', {})),
      { intent: 'revoke-others', refresh },
    );
    if (accepted) {
      const count = accepted.revokedCount;
      setOutcome({
        tone: 'success',
        text:
          count === 0
            ? 'No other sessions were signed in.'
            : `Signed out of ${count} other ${count === 1 ? 'session' : 'sessions'}.`,
      });
    }
  }

  const [confirmFailure, setFailure] = useState<unknown>();
  const commandError = revokeOne.error ?? revokeOthers.error ?? confirmFailure;
  const shown =
    commandError !== undefined
      ? {
          tone: 'danger' as const,
          text: failure(
            commandError,
            'The session could not be signed out. Try again.',
          ),
        }
      : outcome;
  const state: AccountSessionListState =
    inventory.data === undefined && inventory.loading
      ? { kind: 'loading' }
      : inventory.data === undefined && inventory.error !== undefined
        ? {
            kind: 'failed',
            detail: failure(
              inventory.error,
              'Signed-in sessions could not be loaded.',
            ),
          }
        : { kind: 'ready' };

  return (
    <Panel
      title="Where you're signed in"
      description="Sign out of sessions you do not recognize or no longer use."
    >
      <Stack>
        <AccountSessionList
          sessions={orderAccountSessions(inventory.data?.items ?? [])}
          state={state}
          {...(revokingId ? { revokingId } : {})}
          onRevoke={(sessionId) => void revoke(sessionId)}
          onRevokeOthers={() => void revokeAllOthers().catch(setFailure)}
          revokingOthers={revokeOthers.pending}
          {...(shown
            ? { outcome: <Notice tone={shown.tone}>{shown.text}</Notice> }
            : {})}
          hasMore={inventory.data?.more ?? false}
          loadingMore={inventory.loading && inventory.data !== undefined}
          onLoadMore={() => setPages((count) => count + 1)}
          headingLevel="h3"
        />
        <Inline>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void signOut()}
          >
            Sign out of this session
          </Button>
        </Inline>
        <SessionActivityReview
          sessions={orderAccountSessions(inventory.data?.items ?? [])}
        />
      </Stack>
      {dialog}
    </Panel>
  );
}

/** What each of your sign-ins recently did in your personal area, so an
 * unrecognized session can be judged before it is signed out. */
function SessionActivityReview({
  sessions,
}: {
  sessions: readonly AccountSession[];
}) {
  const [selected, setSelected] = useState<string>();
  if (sessions.length === 0) return null;
  return (
    <section aria-label="Recent activity by sign-in">
      <h3>Recent activity by sign-in</h3>
      <ul className="workspace-list">
        {sessions.map((session) => (
          <li key={session.id}>
            <strong>
              {session.current ? 'This session' : 'Signed in'}{' '}
              <time dateTime={session.authenticatedAt}>
                {formatDateTime(session.authenticatedAt)}
              </time>
            </strong>
            <Button
              type="button"
              variant="outline"
              data-activity-action="me.settings.sessions.show-activity"
              aria-expanded={selected === session.id}
              onClick={() =>
                setSelected((current) =>
                  current === session.id ? undefined : session.id,
                )
              }
            >
              {selected === session.id ? 'Hide activity' : 'Show activity'}
            </Button>
            {selected === session.id ? (
              <SessionActivityList sessionId={session.id} />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function SessionActivityList({ sessionId }: { sessionId: string }) {
  const { client, scopeKey } = useScopedSdk();
  const activity = useSdkQuery(
    `${scopeKey}:account-session-activity:${sessionId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/auth/sessions/{sessionId}/activity', {
          signal,
          params: { path: { sessionId }, query: { limit: 20 } },
        }),
      ).data,
  );
  if (activity.loading && !activity.data) return <p>Loading activity.</p>;
  if (activity.error !== undefined && !activity.data) {
    return (
      <Notice tone="danger">
        {failure(activity.error, 'Activity could not be loaded.')}
      </Notice>
    );
  }
  if (!activity.data?.length) return <p>Nothing recorded for this sign-in.</p>;
  return (
    <ul>
      {activity.data.map((item) => (
        <li key={item.id}>
          {recordedActivityLabel(item.pageId, item.actionId)}{' '}
          <time dateTime={item.receivedAt}>
            {formatDateTime(item.receivedAt)}
          </time>
        </li>
      ))}
    </ul>
  );
}
