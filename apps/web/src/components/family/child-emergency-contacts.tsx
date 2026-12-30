import { DashboardPanel, QueryState, Stack } from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import { useSdkQuery } from '../../lib/query.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { EmergencyContacts } from '../emergency-contacts.js';

/** Who each of a child's schools calls when no guardian answers. */
export function ChildEmergencyContacts({
  learnerId,
  childName,
}: {
  learnerId: string;
  childName: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const contacts = useSdkQuery(
    `${scopeKey}:my-emergency-contacts:${learnerId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/emergency-contacts', {
          headers,
          signal,
          params: { query: { learnerId } },
        }),
      ),
  );
  const schools = contacts.data?.items;
  return (
    <DashboardPanel
      id="emergency-contacts"
      title={`Emergency contacts for ${childName}`}
    >
      <QueryState
        loading={
          contacts.loading && !schools
            ? 'Loading emergency contacts.'
            : undefined
        }
        error={
          contacts.error && !schools
            ? 'Emergency contacts could not be loaded.'
            : undefined
        }
        onRetry={() => void contacts.refetch()}
      >
        {schools?.length ? (
          <Stack gap="relaxed">
            <p>
              The school calls guardians first, then these people in this order.
              You see only the people you added.
            </p>
            {schools.map((school) => (
              <Stack key={school.operationId}>
                {schools.length > 1 ? (
                  <strong>{school.operationName}</strong>
                ) : null}
                {school.others ? (
                  <p>
                    {`${school.operationName} has ${school.others} more from someone else.`}
                  </p>
                ) : null}
                <EmergencyContacts
                  side="family"
                  operationId={school.operationId}
                  learnerId={learnerId}
                  studentName={childName}
                  items={school.items}
                  mayName={school.mayName}
                  refresh={[contacts.refetch]}
                />
              </Stack>
            ))}
          </Stack>
        ) : schools ? (
          <p>
            {`You can add contacts once ${childName} is enrolled and your relationship covers custody or enrollment.`}
          </p>
        ) : null}
      </QueryState>
    </DashboardPanel>
  );
}
