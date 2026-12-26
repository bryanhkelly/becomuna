import { Button } from '@becomuna/brentwood';
import { StudyGroupGuardianPage as GuardianPermissionsPage } from '@becomuna/brentwood/pages';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

export function StudyGroupGuardianPage() {
  const { classId = '' } = useParams();
  const { session, contexts, selectContext, contextPending, scopeKey } =
    useSession();
  const self =
    session?.context.grantKind === 'self' &&
    session.context.representedPersonId === session.actor.personId;
  const selfGrant = contexts.find(
    (entry) =>
      entry.grantKind === 'self' && entry.personId === session?.actor.personId,
  );

  if (self)
    return <GuardianQueue key={`${scopeKey}:${classId}`} classId={classId} />;
  return (
    <GuardianPermissionsPage
      {...frame}
      contextRequired={{
        message:
          "A guardian's consent must be attributed to the guardian, not to the represented learner.",
        switchAllowed: Boolean(selfGrant),
        switching: contextPending,
        onSwitch: () => {
          if (selfGrant) void selectContext(selfGrant.grantId);
        },
      }}
    />
  );
}

const frame = {
  frameId: 'main-content',
  subtitle:
    'Review participation permission in your own authenticated guardian context.',
  actions: (
    <Button asChild variant="secondary">
      <Link to="/family">Back to Family</Link>
    </Button>
  ),
};

function GuardianQueue({ classId }: { classId: string }) {
  const { scopeKey, contexts } = useSession();
  const { context, client } = useApiContext();
  const headers = apiHeaders(context);
  const query = useSdkQuery(
    `${scopeKey}:study-group-guardian:${classId}`,
    async (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/study-group-guardian-consents',
              {
                headers,
                signal,
                params: {
                  path: { classId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      ),
  );
  const mutation = useSdkMutation<unknown>();
  const [activeId, setActiveId] = useState<string>();
  const items = query.data?.items ?? [];

  function decide(memberId: string, decision: 'granted' | 'revoked') {
    const item = items.find((entry) => entry.memberId === memberId);
    if (!item || mutation.pending) return;
    setActiveId(memberId);
    void mutation.execute(
      async (idempotencyKey) => {
        if (decision === 'revoked' && !item.consentId)
          throw new Error('Confirm withdrawal of the current permission.');
        return unwrap(
          await client.POST(
            '/api/v1/classes/{classId}/study-groups/{groupId}/guardian-consent',
            {
              headers,
              params: { path: { classId, groupId: item.groupId } },
              body: {
                enrollmentId: item.enrollmentId,
                policyVersion: item.policyVersion,
                decision,
                ...(item.consentId ? { expectedHead: item.consentId } : {}),
                idempotencyKey,
              },
            },
          ),
        );
      },
      {
        // One key per permission, decision and consent head, as each former form had.
        intent: `${item.memberId}:${item.consentId || 'initial'}:${decision}`,
        refresh: [query.refetch],
      },
    );
  }

  return (
    <GuardianPermissionsPage
      {...frame}
      permissions={{
        state: queryView(query, 'Loading authorized guardian permissions.'),
        items: items.map((item) => {
          const dependent = contexts.find(
            (entry) => entry.personId === item.dependentId,
          );
          return {
            id: item.memberId,
            groupTitle: item.groupTitle,
            learnerName: dependent
              ? `${dependent.givenName} ${dependent.familyName}`
              : 'Authorized dependent',
            policyVersion: String(item.policyVersion),
            decision: item.decision || 'Not recorded',
            participationAllowed: item.participationAllowed,
            granted: item.decision === 'granted',
            ...(activeId === item.memberId
              ? { command: commandState(mutation, 'Changes saved.') }
              : {}),
          };
        }),
        incomplete: Boolean(query.data && !query.data.complete),
        onRetry: () => void query.refetch(),
        onGrant: (id) => decide(id, 'granted'),
        onWithdraw: (id) => decide(id, 'revoked'),
      }}
    />
  );
}
