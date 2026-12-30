import { Panel, RecordList, RecordRow } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { relationshipLabels } from '../lib/children.js';
import { formatDate } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { ConfirmedCommand } from './command-confirmation.js';

/** The parent or guardian who acts for the signed-in person, and removing one
 * who is not theirs. Shows nothing to someone without one. */
export function MyGuardians({ onRemoved }: { onRemoved: () => Promise<void> }) {
  const { client, scopeKey } = useScopedSdk();
  const guardians = useSdkQuery(`${scopeKey}:my-guardians`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/guardians', { signal })),
  );
  if (!guardians.data?.items.length) return null;
  return (
    <Panel
      title="Your parent or guardian"
      description="They approve the programs you ask to join."
    >
      <RecordList label="Your parent or guardian">
        {guardians.data.items.map((item) => {
          const name = `${item.givenName} ${item.familyName}`;
          return (
            <RecordRow
              key={item.authorityId}
              title={name}
              context={relationshipLabels[item.relationship]}
              detail={
                item.confirmed
                  ? 'Confirmed by your school. If this is wrong, tell your school.'
                  : item.removable
                    ? `Since ${formatDate(item.since)}. If you don’t know this person, remove them.`
                    : `Since ${formatDate(item.since)}`
              }
              actions={
                item.removable ? (
                  <ConfirmedCommand
                    label={`Remove ${name}`}
                    spec={{
                      title: `Remove ${name}?`,
                      description:
                        'They can no longer act for you. Programs they approved need a new approval. You stay in any class you already joined.',
                      confirmLabel: 'Remove',
                      destructive: true,
                      accepted: `${name} was removed.`,
                      refresh: [guardians.refetch, onRemoved],
                      run: async () =>
                        unwrap(
                          await client.POST(
                            '/api/v1/guardian-authorities/{authorityId}/revocation',
                            {
                              params: {
                                path: { authorityId: item.authorityId },
                              },
                            },
                          ),
                        ),
                    }}
                  />
                ) : undefined
              }
            />
          );
        })}
      </RecordList>
    </Panel>
  );
}
