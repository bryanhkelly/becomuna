import { DashboardPanel, QueryState, Stack } from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import { queryView } from '../../lib/page-state.js';
import { useSdkQuery } from '../../lib/query.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { HealthRecord } from '../health-record.js';

/** What each of a child's schools holds about their health, to read. */
export function ChildHealthRecord({
  learnerId,
  childName,
}: {
  learnerId: string;
  childName: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const health = useSdkQuery(
    `${scopeKey}:my-student-health:${learnerId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/student-health', {
          headers,
          signal,
          params: { query: { learnerId } },
        }),
      ),
  );
  const schools = health.data?.items ?? [];
  return (
    <DashboardPanel
      id="health-record"
      title={`Health records for ${childName}`}
    >
      <QueryState
        state={queryView(health, 'Loading health records.')}
        onRetry={() => void health.refetch()}
      >
        {schools.length ? (
          <Stack gap="relaxed">
            <p>
              School health staff keep this. To correct something, send a health
              update or call the school.
            </p>
            {schools.map((school) => (
              <Stack key={school.operationId}>
                {schools.length > 1 ? (
                  <strong>{school.operationName}</strong>
                ) : null}
                <HealthRecord record={school} />
              </Stack>
            ))}
          </Stack>
        ) : (
          <p>{`Records show here once ${childName} is enrolled.`}</p>
        )}
      </QueryState>
    </DashboardPanel>
  );
}
