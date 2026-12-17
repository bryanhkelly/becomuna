import { EmptyState, QueryState, Panel } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { PersonRecordLinks } from './person-record-links.js';
import type { QueryResult } from '../lib/query.js';

type Roster =
  paths['/api/v1/classes/{classId}/roster']['get']['responses'][200]['content']['application/json'];

export function ClassRosterPanel({
  classId,
  roster,
}: {
  classId: string;
  roster: QueryResult<Roster>;
}) {
  return (
    <Panel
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
              <PersonRecordLinks
                personId={item.personId}
                classId={classId}
                label={`Records for ${item.givenName} ${item.familyName}`}
              />
            </li>
          ))}
        </ul>
      </QueryState>
    </Panel>
  );
}
