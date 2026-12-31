import { Button, Inline, Panel, StatusBadge } from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { localDayRange, workspaceLearningAgenda } from '../lib/daily-agenda.js';
import { timeThere } from '../lib/calendar-span.js';
import { formatDateTime } from '../lib/format.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CollectionState } from './collection-state.js';

export function LearnerDailyAgenda() {
  const { client, session, scopeKey } = useScopedSdk();
  const organizationId = session?.workspace.organizationId;
  const operationId = session?.workspace.operationId;
  const available = isPersonalContext(session) && Boolean(organizationId);
  const range = localDayRange(new Date());
  const calendar = useOptionalSdkQuery(
    available,
    `${scopeKey}:learning-day:${range.startsAt}:${range.endsAt}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/calendar', {
              signal,
              params: {
                query: { ...range, limit: 99, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { signal, maxPages: 4 },
      ),
  );
  if (!available || !organizationId) return null;
  const items = workspaceLearningAgenda(
    calendar.data?.items ?? [],
    range,
    organizationId,
    operationId,
  );
  return (
    <Panel
      title="Today's learning schedule"
      description="Times shown in your local time."
    >
      <CollectionState
        query={calendar}
        itemCount={items.length}
        loadingLabel="Loading today's learning schedule."
        emptyLabel="No learning sessions scheduled today"
        incompleteLabel="Additional activities may exist beyond this calendar read."
      >
        <ul className="workspace-list">
          {items.map((item) => (
            <li key={item.id}>
              <StatusBadge>{item.state.replaceAll('_', ' ')}</StatusBadge>
              <strong>{item.title}</strong>
              <small>
                {[
                  `${formatDateTime(item.startsAt)} – ${formatDateTime(item.endsAt)}`,
                  timeThere(item.startsAt, item.endsAt, item.timezone),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </li>
          ))}
        </ul>
      </CollectionState>
      <Inline>
        <Button asChild variant="outline" size="sm">
          <Link to="/learning/classroom-connect">Join a live class</Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link to="/calendar">Calendar</Link>
        </Button>
      </Inline>
    </Panel>
  );
}
