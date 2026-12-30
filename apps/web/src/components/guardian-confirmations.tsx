import { Notice, Panel, RecordFacts, Stack } from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import { relationshipLabels } from '../lib/children.js';
import { formatDate } from '../lib/format.js';
import {
  confirmableScopes,
  startsGranted,
  type GuardianScope,
} from '../lib/guardian-scopes.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { ConfirmedCommand } from './command-confirmation.js';
import { OperationForm } from './operation-form.js';
import { RecordList } from './school-operations.js';

/** Guardians who added their own child and wait for the school to confirm. */
export function GuardianConfirmations() {
  const { client, session, organizationHeaders, scopeKey } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  const waiting = useSdkQuery(
    `${scopeKey}:guardian-declarations`,
    async (signal) =>
      organizationId
        ? iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/guardian-declarations',
                  {
                    headers: organizationHeaders,
                    signal,
                    params: {
                      path: { organizationId },
                      query: { limit: 50, ...(cursor ? { cursor } : {}) },
                    },
                  },
                ),
              ),
            { signal, maxPages: 5 },
          )
        : { items: [], complete: true },
  );
  return (
    <Panel
      title="Guardians to confirm"
      description="They added or approved their child themselves. Until you confirm, they can only apply and register. Check the relationship the way your school does before you confirm it."
    >
      <Stack>
        {waiting.data && !waiting.data.complete ? (
          <Notice tone="attention">
            There are more than this list shows. Confirm these to see the rest.
          </Notice>
        ) : null}
        <RecordList
          query={waiting}
          items={waiting.data?.items}
          empty="No guardians are waiting."
        >
          {(item) => {
            const learner = `${item.learnerGivenName} ${item.learnerFamilyName}`;
            const guardian = `${item.guardianGivenName} ${item.guardianFamilyName}`;
            const scopes = confirmableScopes(item.canGrantAll);
            return (
              <Stack key={item.declarationId}>
                <RecordFacts
                  columns={2}
                  items={[
                    { label: 'Child', value: learner },
                    { label: 'Birth date', value: formatDate(item.birthDate) },
                    {
                      label: 'Guardian',
                      value: item.guardianEmail
                        ? `${guardian}, ${item.guardianEmail}`
                        : guardian,
                    },
                    {
                      label: 'Stated relationship',
                      value: relationshipLabels[item.relationship],
                    },
                  ]}
                />
                {item.canGrantAll ? null : (
                  <Notice tone="info">
                    The site leader can add learning support, health and
                    custody.
                  </Notice>
                )}
                <OperationForm
                  draftKey={item.declarationId}
                  fields={scopes.map(({ key, label }) => ({
                    name: key,
                    label,
                    type: 'checkbox' as const,
                    ...(startsGranted(key) ? { initialValue: true } : {}),
                  }))}
                  submitLabel={`Confirm ${guardian}`}
                  successLabel="Guardian confirmed."
                  refresh={[waiting.refetch]}
                  onSubmit={async (values) => {
                    const scope: GuardianScope = { enrollment: true };
                    for (const { key } of scopes)
                      if (values[key] === true) scope[key] = true;
                    return unwrap(
                      await client.POST(
                        '/api/v1/organizations/{organizationId}/guardian-declarations/{declarationId}/confirmation',
                        {
                          headers: organizationHeaders,
                          params: {
                            path: {
                              organizationId,
                              declarationId: item.declarationId,
                            },
                          },
                          body: { authorityId: values.idempotencyKey, scope },
                        },
                      ),
                    );
                  }}
                />
                <ConfirmedCommand
                  label={`${guardian} is not their guardian`}
                  spec={{
                    title: `Remove ${guardian} as ${learner}’s guardian?`,
                    description: `They can no longer act for ${learner}. Programs they approved need a new approval, and a sign-in they set up for ${learner} is turned off. Applications and enrollments stay.`,
                    confirmLabel: 'Remove guardian',
                    destructive: true,
                    accepted: `${guardian} was removed.`,
                    refresh: [waiting.refetch],
                    run: async () =>
                      unwrap(
                        await client.POST(
                          '/api/v1/guardian-authorities/{authorityId}/revocation',
                          {
                            headers: organizationHeaders,
                            params: {
                              path: { authorityId: item.authorityId },
                            },
                          },
                        ),
                      ),
                  }}
                />
              </Stack>
            );
          }}
        </RecordList>
      </Stack>
    </Panel>
  );
}
