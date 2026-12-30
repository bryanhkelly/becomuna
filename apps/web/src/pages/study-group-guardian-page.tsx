import { Button } from '@becomuna/brentwood';
import { StudyGroupGuardianPage as GuardianPermissionsPage } from '@becomuna/brentwood/pages';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { familyChildren, familyPath } from '../lib/family.js';
import { useDependents } from '../lib/family-queries.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

const decisionLabels = {
  granted: 'Permission given',
  denied: 'Permission not given',
  revoked: 'Permission withdrawn',
};

export function StudyGroupGuardianPage() {
  const frame = useFrame();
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

/** Back to the child this page was opened for, or to the family. */
function useFrame() {
  const [params] = useSearchParams();
  const learnerId = params.get('learnerId') ?? undefined;
  return {
    frameId: 'main-content',
    subtitle: 'Whether your child may take part in a study group.',
    actions: (
      <Button asChild variant="secondary">
        <Link to={familyPath(learnerId)}>Back to My Family</Link>
      </Button>
    ),
  };
}

function GuardianQueue({ classId }: { classId: string }) {
  const frame = useFrame();
  const { scopeKey } = useSession();
  const [params] = useSearchParams();
  const learnerId = params.get('learnerId');
  const dependents = useDependents();
  const children = familyChildren(dependents.data?.items ?? []);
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
  const learnerIds = [
    ...new Set(
      (query.data?.items ?? [])
        .filter((item) => item.policyPublishedAt)
        .map((item) => item.dependentId),
    ),
  ].sort();
  const history = useSdkQuery(
    `${scopeKey}:study-group-consent-history:${classId}:${learnerIds.join(',')}`,
    async (signal) =>
      Promise.all(
        learnerIds.map(async (dependentId) => ({
          dependentId,
          items: unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/study-group-consent-history',
              {
                headers,
                signal,
                params: { path: { classId }, query: { dependentId } },
              },
            ),
          ).items,
        })),
      ),
  );
  const mutation = useSdkMutation<unknown>();
  const [activeId, setActiveId] = useState<string>();
  const items = (query.data?.items ?? []).filter(
    (item) => !learnerId || item.dependentId === learnerId,
  );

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
                ...(item.policyDigest
                  ? { policyDigest: item.policyDigest }
                  : {}),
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
        intent: `${item.memberId}:${item.consentId || 'initial'}:${item.policyDigest || 'name'}:${decision}`,
        refresh: [query.refetch, history.refetch],
      },
    );
  }

  return (
    <GuardianPermissionsPage
      {...frame}
      permissions={{
        state: queryView(query, 'Loading guardian permissions.'),
        items: items.map((item) => {
          const child = children.find(
            (entry) => entry.personId === item.dependentId,
          );
          return {
            id: item.memberId,
            groupTitle: item.groupTitle,
            learnerName: child?.name ?? 'Your child',
            policyVersion: String(item.policyVersion),
            ...(item.policyText ? { policyText: item.policyText } : {}),
            ...(item.policyPublishedAt
              ? { policyPublished: formatDate(item.policyPublishedAt) }
              : {}),
            history: (
              history.data?.find(
                (entry) => entry.dependentId === item.dependentId,
              )?.items ?? []
            ).map((entry) => ({
              id: entry.consentId,
              recorded: formatDateTime(entry.recordedAt),
              decision: decisionLabels[entry.decision],
              policyVersion: entry.policyVersion,
            })),
            decision: item.decision
              ? decisionLabels[item.decision]
              : 'Not recorded',
            participationAllowed: item.participationAllowed,
            granted: item.decision === 'granted',
            ...(activeId === item.memberId
              ? { command: commandState(mutation, 'Changes saved.') }
              : {}),
          };
        }),
        incomplete: Boolean(
          query.data && (!query.data.complete || history.error),
        ),
        onRetry: () => {
          void query.refetch();
          void history.refetch();
        },
        onGrant: (id) => decide(id, 'granted'),
        onWithdraw: (id) => decide(id, 'revoked'),
      }}
    />
  );
}
