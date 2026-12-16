import { Panel } from '@becomuna/brentwood';
import { CollectionState } from './collection-state.js';
import type { paths } from '@becomuna/sdk';
import { Link } from 'react-router-dom';
import type { QueryResult } from '../lib/query.js';

type Roster =
  paths['/api/v1/classes/{classId}/roster']['get']['responses'][200]['content']['application/json'];

export function ClassRosterPanel({
  classId,
  roster,
}: {
  classId: string;
  roster: Pick<
    QueryResult<Roster & { complete?: boolean }>,
    'data' | 'loading' | 'error' | 'refetch'
  >;
}) {
  return (
    <Panel
      title="Authorized roster"
      description="Only learner records permitted for the current teaching or facilitation context are shown."
    >
      <CollectionState
        query={{
          ...roster,
          data: roster.data
            ? {
                complete:
                  roster.data.complete ?? roster.data.nextCursor === null,
              }
            : undefined,
        }}
        itemCount={roster.data?.items.length ?? 0}
        loadingLabel="Loading roster."
        emptyLabel="No authorized roster records"
        incompleteLabel="Additional authorized roster records may exist beyond this bounded read."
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
      </CollectionState>
    </Panel>
  );
}
