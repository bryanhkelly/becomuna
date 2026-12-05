import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { apiHeaders, createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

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

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Family"
        title="Study group permissions"
        subtitle="Review participation permission in your own authenticated guardian context."
        actions={
          <Button asChild variant="secondary">
            <Link to="/family">Back to Family</Link>
          </Button>
        }
      />
      {!self ? (
        <WorkspacePanel title="Restore your own context">
          <WorkspaceNotice tone="info">
            A guardian's consent must be attributed to the guardian, not to the
            represented learner.
          </WorkspaceNotice>
          <Button
            type="button"
            loading={contextPending}
            disabled={!selfGrant}
            onClick={() => {
              if (selfGrant) void selectContext(selfGrant.grantId);
            }}
          >
            Switch to my own context
          </Button>
        </WorkspacePanel>
      ) : (
        <GuardianQueue key={`${scopeKey}:${classId}`} classId={classId} />
      )}
    </PageFrame>
  );
}

function GuardianQueue({ classId }: { classId: string }) {
  const { scopeKey, contexts } = useSession();
  const { context } = useApiContext();
  const client = useMemo(() => createApi(context), [context]);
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
  return (
    <QueryState
      loading={
        query.loading ? 'Loading authorized guardian permissions.' : undefined
      }
      error={query.error instanceof Error ? query.error.message : undefined}
      onRetry={() => void query.refetch()}
    >
      <div className="page-stack">
        <WorkspaceNotice tone="info">
          Permission is scoped to the institution's study group policy for this
          Class. A grant or withdrawal may affect other groups using the same
          policy. It does not enroll a learner or grant access to peers'
          records.
        </WorkspaceNotice>
        {query.data && !query.data.complete ? (
          <WorkspaceNotice tone="info">
            Some permission records were not loaded. Refresh to continue.
          </WorkspaceNotice>
        ) : null}
        {query.data?.items.length === 0 ? (
          <EmptyState
            title="No study group permissions returned"
            description="An invitation or membership, approved policy and current guardian authority are required."
          />
        ) : null}
        {query.data?.items.map((item) => {
          const dependent = contexts.find(
            (entry) => entry.personId === item.dependentId,
          );
          return (
            <WorkspacePanel
              key={item.memberId}
              title={item.groupTitle}
              description={
                dependent
                  ? `${dependent.givenName} ${dependent.familyName}`
                  : 'Authorized dependent'
              }
            >
              <RecordFacts
                columns={3}
                items={[
                  { label: 'Policy version', value: item.policyVersion },
                  {
                    label: 'Current decision',
                    value: item.decision || 'Not recorded',
                  },
                  {
                    label: 'Participation allowed',
                    value: item.participationAllowed ? 'Yes' : 'No',
                  },
                ]}
              />
              <p>
                Before granting permission, obtain and review the institution's
                approved policy with the version shown here. This screen does
                not provide the policy document itself.
              </p>
              {item.decision !== 'granted' ? (
                <OperationForm
                  key={`${item.memberId}:${item.consentId || 'initial'}:grant`}
                  compact
                  fields={[
                    {
                      name: 'reviewed',
                      label:
                        'I have reviewed the identified institutional policy and authorize participation under it.',
                      type: 'checkbox',
                    },
                  ]}
                  submitLabel="Grant permission"
                  onSubmit={async (values) => {
                    if (!values['reviewed'])
                      throw new Error(
                        'Review the approved policy before granting permission.',
                      );
                    return unwrap(
                      await client.POST(
                        '/api/v1/classes/{classId}/study-groups/{groupId}/guardian-consent',
                        {
                          headers,
                          params: { path: { classId, groupId: item.groupId } },
                          body: {
                            enrollmentId: item.enrollmentId,
                            policyVersion: item.policyVersion,
                            decision: 'granted',
                            ...(item.consentId
                              ? { expectedHead: item.consentId }
                              : {}),
                            idempotencyKey: formText(values['idempotencyKey']),
                          },
                        },
                      ),
                    );
                  }}
                  onSuccess={() => void query.refetch()}
                />
              ) : (
                <OperationForm
                  key={`${item.memberId}:${item.consentId}:revoke`}
                  compact
                  fields={[
                    {
                      name: 'confirmed',
                      label: 'Withdraw permission for this policy.',
                      type: 'checkbox',
                    },
                  ]}
                  submitLabel="Withdraw permission"
                  submitTone="danger"
                  onSubmit={async (values) => {
                    if (!values['confirmed'] || !item.consentId)
                      throw new Error(
                        'Confirm withdrawal of the current permission.',
                      );
                    return unwrap(
                      await client.POST(
                        '/api/v1/classes/{classId}/study-groups/{groupId}/guardian-consent',
                        {
                          headers,
                          params: { path: { classId, groupId: item.groupId } },
                          body: {
                            enrollmentId: item.enrollmentId,
                            policyVersion: item.policyVersion,
                            decision: 'revoked',
                            expectedHead: item.consentId,
                            idempotencyKey: formText(values['idempotencyKey']),
                          },
                        },
                      ),
                    );
                  }}
                  onSuccess={() => void query.refetch()}
                />
              )}
            </WorkspacePanel>
          );
        })}
      </div>
    </QueryState>
  );
}
