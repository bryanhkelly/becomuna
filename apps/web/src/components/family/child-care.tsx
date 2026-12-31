import { requestStatus } from '../../lib/request-status.js';
import {
  Button,
  DashboardPanel,
  Drawer,
  Inline,
  Link,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { unwrap } from '../../lib/api.js';
import { useSdkQuery } from '../../lib/query.js';
import { healthSummary } from '../../lib/school-operations.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';
import { RecordList } from '../school-operations.js';

/** Health updates sent for a child, and the way to their support page. */
export function ChildCare({
  learnerId,
  childName,
  mayRequest,
}: {
  learnerId: string;
  childName: string;
  mayRequest: boolean;
}) {
  const { client, headers, scopeKey, operationId } = useScopedSdk();
  const [open, setOpen] = useState(false);
  const updates = useSdkQuery(`${scopeKey}:my-health-updates`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/me/guardian-health-updates', {
        headers,
        signal,
      }),
    ),
  );
  return (
    <DashboardPanel id="health" title="Health and support">
      <Stack>
        <RecordList
          query={updates}
          items={updates.data?.items.filter(
            (item) => item.learnerId === learnerId,
          )}
          empty="No health updates sent."
        >
          {(item) => (
            <p key={item.id}>
              {healthSummary(item.details)} ({requestStatus(item.state).label})
              {item.decisionNote ? ` School note: ${item.decisionNote}` : ''}
            </p>
          )}
        </RecordList>
        <Inline>
          {mayRequest ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(true)}
            >
              Update health information
            </Button>
          ) : null}
          <Link asChild>
            <RouterLink
              to={`/family/support?learnerId=${encodeURIComponent(learnerId)}`}
            >
              Support and wellbeing
            </RouterLink>
          </Link>
        </Inline>
        {mayRequest ? null : (
          <p>
            Your relationship with {childName} does not cover health updates.
            Ask the school to add it.
          </p>
        )}
      </Stack>
      <Drawer
        title="Update health information"
        description={`For ${childName}. School health staff review it.`}
        open={open}
        onClose={() => setOpen(false)}
      >
        <OperationForm
          compact
          fields={[
            {
              name: 'summary',
              label: 'Health update',
              description:
                'Allergies, medication, conditions or care the school should know about.',
              type: 'textarea',
              required: true,
            },
          ]}
          submitLabel="Send health update"
          successLabel="Health update sent for review."
          refresh={[updates.refetch]}
          onSubmit={async (values) =>
            unwrap(
              await client.POST('/api/v1/guardian-health-updates', {
                headers,
                body: {
                  ...(operationId ? { operationId } : {}),
                  learnerId,
                  details: { summary: formText(values['summary']).trim() },
                  idempotencyKey: String(values.idempotencyKey),
                },
              }),
            )
          }
        />
      </Drawer>
    </DashboardPanel>
  );
}
