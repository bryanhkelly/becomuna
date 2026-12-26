import { useEnrollmentPlacements } from '../lib/enrollment-queries.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { FamilyPage as FamilyView } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { NotificationsPanel } from '../components/notifications-panel.js';
import { OperationForm, formText } from '../components/operation-form.js';
import { FamilyApplications } from '../components/my-applications.js';
import { FamilyProgramProgress } from '../components/program-requirements/program-progress.js';
import { loadedRecordField } from '../components/record-selectors.js';
import { ReportingLinks } from '../components/reporting-links.js';
import { unwrap } from '../lib/api.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';

type GuardianAuthority = {
  authorityId: string;
  personId: string;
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

function ReleasedGradebookResult({ result }: { result: unknown }) {
  const value = result as {
    items: {
      id: string;
      title: string;
      maxPoints: string | null;
      points: string | null;
      feedback: string | null;
      releasedAt: string | null;
    }[];
  };
  if (!Array.isArray(value?.items)) {
    return (
      <p>The server response could not be rendered as released results.</p>
    );
  }
  if (value.items.length === 0)
    return <p>No released results were returned.</p>;
  return (
    <ul className="workspace-list">
      {value.items.map((item) => (
        <li key={item.id}>
          <strong>{item.title}</strong>
          <span>
            {item.points ?? 'Not scored'}
            {item.maxPoints ? ` / ${item.maxPoints}` : ''}
          </span>
          {item.feedback ? <p>{item.feedback}</p> : null}
          {item.releasedAt ? (
            <small>Released {formatDateTime(item.releasedAt)}</small>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function FamilyPage() {
  const { client, session, headers, organizationHeaders, scopeKey } =
    useScopedSdk();
  const [revokingId, setRevokingId] = useState<string>();
  const revocation = useSdkMutation<void>();
  const dependents = useSdkQuery(
    `${scopeKey}:family:dependents`,
    async (signal) => {
      const response = await client.GET('/api/v1/dependents', {
        headers: organizationHeaders,
        signal,
        params: { query: { limit: 50 } },
      });
      return unwrap(response);
    },
  );
  const authorities = useSdkQuery(
    `${scopeKey}:family:guardian-authorities`,
    async (signal) => {
      const response = await client.GET('/api/v1/guardian-authorities', {
        headers: organizationHeaders,
        signal,
        params: { query: { limit: 50 } },
      });
      return unwrap(response);
    },
  );
  const placements = useEnrollmentPlacements();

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

  // Only failures and refresh failures were reported after a revocation.
  const revocationState =
    revocation.accepted &&
    !revocation.pending &&
    revocation.refreshError == null
      ? ({ kind: 'idle' } as const)
      : commandState(revocation, 'Guardian authority revoked.');

  return (
    <FamilyView
      frameId="main-content"
      {...(session?.actor.givenName
        ? { actorName: session.actor.givenName }
        : {})}
      reportingLinks={
        <>
          <ReportingLinks
            reportKeys={[
              'family-contexts',
              'released-grades',
              'daily-attendance-records',
              'issued-transcripts',
            ]}
          />
          <FamilyProgramProgress />
          <FamilyApplications />
        </>
      }
      dependents={queryView(dependents, 'Loading dependents.')}
      dependentItems={(dependents.data?.items ?? []).map((item) => ({
        id: item.id,
        name: `${item.givenName} ${item.familyName}`,
        personId: item.personId,
        interval: `${item.validFrom ? formatDate(item.validFrom) : 'No start'} - ${item.validTo ? formatDate(item.validTo) : 'Open ended'}`,
      }))}
      onRetryDependents={() => void dependents.refetch()}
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
      }}
      notifications={<NotificationsPanel />}
      releasedResultsForm={
        <OperationForm
          compact
          fields={[
            loadedRecordField(
              { name: 'learnerId', label: 'Learner', required: true },
              (dependents.data?.items ?? []).map((item) => ({
                value: item.personId,
                label: `${item.givenName} ${item.familyName}`,
              })),
              'No dependents are linked to your account.',
            ),
            {
              name: 'classId',
              label: 'Class reference',
              description:
                'Or open Grades from a class under Enrollment placements.',
              required: true,
            },
          ]}
          submitLabel="Read released results"
          successLabel="Read complete."
          renderResult={(result) => <ReleasedGradebookResult result={result} />}
          onSubmit={async (values) =>
            unwrap(
              await client.GET(
                '/api/v1/learners/{learnerId}/classes/{classId}/gradebook',
                {
                  headers,
                  params: {
                    path: {
                      learnerId: formText(values['learnerId']).trim(),
                      classId: formText(values['classId']).trim(),
                    },
                    query: { limit: 99 },
                  },
                },
              ),
            )
          }
        />
      }
    />
  );
}
