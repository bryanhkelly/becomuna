import { Button, Inline } from '@becomuna/brentwood';
import { FamilyPage as FamilyView } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { OperationForm, formText } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { useEnrollmentPlacements } from '../lib/enrollment-queries.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

type Kind = 'course-changes' | 'records-transfer' | 'health' | 'credentials';

type GuardianAuthority = {
  authorityId: string;
  givenName: string;
  familyName: string;
  scope: Record<string, unknown>;
  verifiedBy: string;
  validFrom: string | null;
  validTo: string | null;
};

function authorityState(
  item: GuardianAuthority,
): 'active' | 'scheduled' | 'expired' {
  const now = Date.now();
  if (item.validTo && new Date(item.validTo).getTime() <= now) return 'expired';
  if (item.validFrom && new Date(item.validFrom).getTime() > now)
    return 'scheduled';
  return 'active';
}

export function FamilySchoolPage({ kind }: { kind: Kind }) {
  const {
    client,
    headers,
    organizationHeaders,
    scopeKey,
    operationId,
    session,
  } = useScopedSdk();
  const dependents = useSdkQuery(
    `${scopeKey}:family-school:dependents`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/dependents', {
          headers: organizationHeaders,
          signal,
          params: { query: { limit: 50 } },
        }),
      ),
  );
  const courses = useSdkQuery(`${scopeKey}:my-course-changes`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/me/course-change-requests', {
        headers,
        signal,
      }),
    ),
  );
  const transfers = useSdkQuery(
    `${scopeKey}:my-records-transfers`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/records-transfer-requests', {
          headers,
          signal,
        }),
      ),
  );
  const health = useSdkQuery(`${scopeKey}:my-health-updates`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/me/guardian-health-updates', {
        headers,
        signal,
      }),
    ),
  );
  const releases = useSdkQuery(
    `${scopeKey}:my-credential-releases`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/credential-releases', {
          headers,
          signal,
        }),
      ),
  );
  const authorities = useSdkQuery(
    `${scopeKey}:family-school:guardian-authorities`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/guardian-authorities', {
          headers: organizationHeaders,
          signal,
          params: { query: { limit: 50 } },
        }),
      ),
  );
  const placements = useEnrollmentPlacements();
  const [revokingId, setRevokingId] = useState<string>();
  const revocation = useSdkMutation<void>();

  async function revokeAuthority(authorityId: string) {
    if (revokingId) return;
    setRevokingId(authorityId);
    try {
      await revocation.execute(
        async () => {
          unwrap(
            await client.POST(
              '/api/v1/guardian-authorities/{authorityId}/revocation',
              {
                headers: organizationHeaders,
                params: { path: { authorityId } },
              },
            ),
          );
        },
        { refresh: [dependents.refetch, authorities.refetch] },
      );
    } finally {
      setRevokingId(undefined);
    }
  }

  const revocationState =
    revocation.accepted &&
    !revocation.pending &&
    revocation.refreshError == null
      ? ({ kind: 'idle' } as const)
      : commandState(revocation, 'Guardian authority revoked.');
  const learnerOptions = (dependents.data?.items ?? []).map((item) => ({
    value: item.personId,
    label: `${item.givenName} ${item.familyName}`,
  }));

  return (
    <FamilyView
      frameId="main-content"
      {...(session?.actor.givenName
        ? { actorName: session.actor.givenName }
        : {})}
      dependents={queryView(dependents, 'Loading dependents.')}
      dependentItems={(dependents.data?.items ?? []).map((item) => ({
        id: item.id,
        name: `${item.givenName} ${item.familyName}`,
        personId: item.personId,
        interval: 'Linked dependent',
      }))}
      authorities={queryView(authorities, 'Loading authorities.')}
      authorityItems={(
        (authorities.data?.items ?? []) as GuardianAuthority[]
      ).map((item) => ({
        id: item.authorityId,
        dependentName: `${item.givenName} ${item.familyName}`,
        state: authorityState(item),
        purpose: Object.keys(item.scope).length
          ? Object.keys(item.scope).join(', ')
          : 'No declared purpose',
        verifiedBy: item.verifiedBy,
      }))}
      onRetryAuthorities={() => void authorities.refetch()}
      revocation={revocationState}
      {...(revokingId ? { revokingId } : {})}
      onRevoke={(authorityId) => void revokeAuthority(authorityId)}
      placements={queryView(placements, 'Loading enrollment placements.')}
      placementItems={(placements.data?.items ?? []).map((item) => ({
        id: item.classEnrollmentId,
        gradesHref: `/family/classes/${item.classId}/grades`,
        studyGroupsHref: `/family/classes/${item.classId}/study-groups`,
        messagesHref: `/messages?classId=${encodeURIComponent(item.classId)}`,
        state: item.state,
        creditMode: item.creditMode,
      }))}
      onRetryPlacements={() => void placements.refetch()}
      placementsIncomplete={Boolean(
        placements.data && !placements.data.complete,
      )}
      links={{
        supportHref: '/family/support',
        attendanceHref: '/family/attendance',
        recordsHref: '/family/records',
        reportCardsHref: '/family/report-cards',
        credentialsHref: '/family/credentials',
        calendarHref: '/calendar',
        conferencesHref: '/conferences',
        notificationsHref: '/notifications',
        discoverHref: '/discover',
        fieldTripsHref: '/family/field-trips',
        enrichmentHref: '/family/enrichment',
        courseChangesHref: '/family/course-changes',
        recordsTransferHref: '/family/records-transfer',
        healthHref: '/family/health',
        credentialsDeliveryHref: '/family/credential-delivery',
        schoolHref: '/family',
      }}
      releasedResultsForm={<p>Released results stay on the family home.</p>}
      schoolActions={
        <>
          {kind === 'course-changes' ? (
            <>
              <OperationForm
                fields={[
                  {
                    name: 'learnerId',
                    label: 'Learner',
                    required: true,
                    type: 'select',
                    options: learnerOptions,
                  },
                  {
                    name: 'kind',
                    label: 'Request',
                    required: true,
                    type: 'select',
                    options: [
                      { value: 'add', label: 'Add a class' },
                      { value: 'drop', label: 'Drop a class' },
                      { value: 'withdraw', label: 'Withdraw from a class' },
                    ],
                  },
                  { name: 'classId', label: 'Class', required: true },
                  {
                    name: 'classEnrollmentId',
                    label: 'Current class enrollment, when dropping',
                  },
                ]}
                submitLabel="Send course-change request"
                successLabel="Course-change request sent."
                refresh={[courses.refetch]}
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST('/api/v1/course-change-requests', {
                      headers,
                      body: {
                        learnerId: formText(values['learnerId']).trim(),
                        kind: formText(values['kind']) as
                          'add' | 'drop' | 'withdraw',
                        classId: formText(values['classId']).trim(),
                        ...(formText(values['classEnrollmentId']).trim()
                          ? {
                              classEnrollmentId: formText(
                                values['classEnrollmentId'],
                              ).trim(),
                            }
                          : {}),
                        idempotencyKey: crypto.randomUUID(),
                      },
                    }),
                  )
                }
              />
              <ul>
                {(courses.data?.items ?? []).map((item) => (
                  <li key={item.id}>
                    {item.givenName} {item.familyName}: {item.kind}{' '}
                    {item.classTitle} ({item.state}, guardian{' '}
                    {item.guardianState})
                    {item.guardianState === 'pending' ? (
                      <Inline>
                        <Button
                          onClick={() =>
                            void (async () => {
                              unwrap(
                                await client.POST(
                                  '/api/v1/course-change-requests/{requestId}/guardian-decision',
                                  {
                                    headers,
                                    params: { path: { requestId: item.id } },
                                    body: { decision: 'approved' },
                                  },
                                ),
                              );
                              await courses.refetch();
                            })()
                          }
                        >
                          Approve
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() =>
                            void (async () => {
                              unwrap(
                                await client.POST(
                                  '/api/v1/course-change-requests/{requestId}/guardian-decision',
                                  {
                                    headers,
                                    params: { path: { requestId: item.id } },
                                    body: { decision: 'declined' },
                                  },
                                ),
                              );
                              await courses.refetch();
                            })()
                          }
                        >
                          Decline
                        </Button>
                      </Inline>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {kind === 'records-transfer' ? (
            <>
              <OperationForm
                fields={[
                  {
                    name: 'learnerId',
                    label: 'Learner',
                    required: true,
                    type: 'select',
                    options: learnerOptions,
                  },
                  {
                    name: 'destinationName',
                    label: 'Receiving school',
                    required: true,
                  },
                  { name: 'destinationEmail', label: 'Receiving school email' },
                  { name: 'lastDay', label: 'Last day' },
                ]}
                submitLabel="Request records transfer"
                successLabel="Records transfer requested."
                refresh={[transfers.refetch]}
                onSubmit={async (values) => {
                  return unwrap(
                    await client.POST('/api/v1/records-transfer-requests', {
                      headers,
                      body: {
                        ...(operationId ? { operationId } : {}),
                        learnerId: formText(values['learnerId']).trim(),
                        destinationName: formText(
                          values['destinationName'],
                        ).trim(),
                        destinationEmail:
                          formText(values['destinationEmail']).trim() || null,
                        lastDay: formText(values['lastDay']).trim() || null,
                        idempotencyKey: crypto.randomUUID(),
                      },
                    }),
                  );
                }}
              />
              <ul>
                {(transfers.data?.items ?? []).map((item) => (
                  <li key={item.id}>
                    {item.givenName} {item.familyName} to {item.destinationName}{' '}
                    ({item.state})
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {kind === 'health' ? (
            <>
              <OperationForm
                fields={[
                  {
                    name: 'learnerId',
                    label: 'Learner',
                    required: true,
                    type: 'select',
                    options: learnerOptions,
                  },
                  {
                    name: 'summary',
                    label: 'Health update',
                    required: true,
                  },
                ]}
                submitLabel="Send health update"
                successLabel="Health update sent for review."
                refresh={[health.refetch]}
                onSubmit={async (values) => {
                  return unwrap(
                    await client.POST('/api/v1/guardian-health-updates', {
                      headers,
                      body: {
                        ...(operationId ? { operationId } : {}),
                        learnerId: formText(values['learnerId']).trim(),
                        details: {
                          summary: formText(values['summary']).trim(),
                        },
                        idempotencyKey: crypto.randomUUID(),
                      },
                    }),
                  );
                }}
              />
              <ul>
                {(health.data?.items ?? []).map((item) => (
                  <li key={item.id}>
                    {item.givenName} {item.familyName}: {item.state}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {kind === 'credentials' ? (
            <ul>
              {(releases.data?.items ?? []).map((item) => (
                <li key={item.id}>
                  {item.kind} release {item.state}
                  {item.state === 'authorized' ? (
                    <Button
                      onClick={() =>
                        void (async () => {
                          unwrap(
                            await client.POST(
                              '/api/v1/credential-releases/{releaseId}/access',
                              {
                                headers,
                                params: { path: { releaseId: item.id } },
                                body: {},
                              },
                            ),
                          );
                          await releases.refetch();
                        })()
                      }
                    >
                      Record download
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      }
    />
  );
}

export function FamilyCourseChangesPage() {
  return <FamilySchoolPage kind="course-changes" />;
}
export function FamilyRecordsTransferPage() {
  return <FamilySchoolPage kind="records-transfer" />;
}
export function FamilyHealthPage() {
  return <FamilySchoolPage kind="health" />;
}
export function FamilyCredentialDeliveryPage() {
  return <FamilySchoolPage kind="credentials" />;
}
