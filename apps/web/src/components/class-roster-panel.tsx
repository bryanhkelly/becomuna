import { EmptyState, QueryState, WorkspacePanel } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { Link } from 'react-router-dom';
import type { QueryResult } from '../lib/query.js';

type Roster = paths['/api/v1/classes/{classId}/roster']['get']['responses'][200]['content']['application/json'];

export function ClassRosterPanel({ classId, roster }: { classId: string; roster: QueryResult<Roster> }) {
  return (
        <WorkspacePanel
          title="Authorized roster"
          description="Only learner records permitted for the current teaching or facilitation context are shown."
        >
          <QueryState
            loading={roster.loading ? 'Loading roster.' : undefined}
            error={roster.error instanceof Error ? roster.error.message : undefined}
            onRetry={() => void roster.refetch()}
            isEmpty={!roster.loading && !roster.data?.items.length}
            empty={<EmptyState title="No authorized roster records" />}
          >
            <ul className="workspace-list">
              {roster.data?.items.map((item) => (
                <li key={item.id}>
                  <strong>{`${item.givenName} ${item.familyName}`}</strong>
                  <span>{item.state}</span>
                  <small>{item.creditMode}</small>
                  <Link
                    to={`/teaching/classes/${classId}/support/${item.personId}`}
                  >
                    Support and safety
                  </Link>
                </li>
              ))}
            </ul>
          </QueryState>
        </WorkspacePanel>
  );
}
