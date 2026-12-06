import { formatDate } from '../lib/format.js';
import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspaceNotice,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PersonalEventHistory } from './personal-events-page.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

function PersonalClassHistory() {
  const { context } = useApiContext();
  const { session, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
      <WorkspaceNotice tone="info">
        Class placements and linked community event registrations are shown
        across organizations. Credentials and other experience sources are not
        included yet.
      </WorkspaceNotice>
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
              <strong>{item.title}</strong>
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
                  <time dateTime={item.endsAt}>
                    {formatDate(item.endsAt)}
                  </time>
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
          disabled={history.loading || cursors.length === 1}
          onClick={() => setCursors((current) => current.slice(0, -1))}
        >
          Previous
        </Button>
        <span>Page {cursors.length}</span>
        <Button
          type="button"
          variant="outline"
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
        </div>
      ) : (
        <WorkspaceNotice tone="info">
          Switch to your own account context to see your personal history.
        </WorkspaceNotice>
      )}
    </PageFrame>
  );
}
