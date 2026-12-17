import {
  AccountSessionList,
  Button,
  Inline,
  Notice,
  Panel,
  Stack,
  type AccountSession,
  type AccountSessionListState,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { orderAccountSessions } from '../lib/account-sessions.js';
import { unwrap } from '../lib/api.js';
import { invalidateSdkQuery, useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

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

  const commandError = revokeOne.error ?? revokeOthers.error;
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
          onRevokeOthers={() => void revokeAllOthers()}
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
      </Stack>
    </Panel>
  );
}
