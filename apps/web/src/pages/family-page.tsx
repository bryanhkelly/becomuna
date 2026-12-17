import { useEnrollmentPlacements } from '../lib/enrollment-queries.js';
import { MutationNotice } from '../components/mutation-notice.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import {
  ActionDialog,
  Button,
  DirectoryTable,
  EmptyState,
  PageFrame,
  PageHeader,
  Notice,
  Panel,
  type DirectoryColumn,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { NotificationsPanel } from '../components/notifications-panel.js';
import { OperationForm, formText } from '../components/operation-form.js';
import { loadedRecordField } from '../components/record-selectors.js';
import { ReportingLinks } from '../components/reporting-links.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';

type Dependent = {
  id: string;
  personId: string;
  givenName: string;
  familyName: string;
  validFrom: string | null;
  validTo: string | null;
};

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

type EnrollmentPlacement = {
  enrollmentId: string;
  deploymentId: string;
  classEnrollmentId: string;
  classId: string;
  state: string;
  creditMode: string;
};

function authorityState(item: GuardianAuthority): string {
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
  const confirmation = useBrentwoodConfirmation();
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

  const dependentColumns = useMemo<DirectoryColumn<Dependent>[]>(
    () => [
      {
        id: 'name',
        title: 'Dependent',
        render: (item) => `${item.givenName} ${item.familyName}`,
      },
      { id: 'person', title: 'Person', render: (item) => item.personId },
      {
        id: 'validity',
        title: 'Authority interval',
        render: (item) =>
          `${item.validFrom ? formatDate(item.validFrom) : 'No start'} - ${item.validTo ? formatDate(item.validTo) : 'Open ended'}`,
      },
    ],
    [],
  );
  const authorityColumns: DirectoryColumn<GuardianAuthority>[] = [
    {
      id: 'dependent',
      title: 'Dependent',
      render: (item) => `${item.givenName} ${item.familyName}`,
    },
    {
      id: 'state',
      title: 'State',
      render: (item) => <StatusBadge>{authorityState(item)}</StatusBadge>,
    },
    {
      id: 'scope',
      title: 'Purpose',
      render: (item) =>
        Object.keys(item.scope).length
          ? Object.keys(item.scope).join(', ')
          : 'No declared purpose',
    },
    {
      id: 'verified',
      title: 'Verified by',
      render: (item) => item.verifiedBy,
    },
    {
      id: 'action',
      title: 'Action',
      render: (item) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={authorityState(item) !== 'active' || Boolean(revokingId)}
          loading={revokingId === item.authorityId}
          onClick={() => void revokeAuthority(item.authorityId)}
        >
          Revoke
        </Button>
      ),
    },
  ];

  const placementColumns = useMemo<DirectoryColumn<EnrollmentPlacement>[]>(
    () => [
      {
        id: 'class',
        title: 'Learning results',
        render: (item) => (
          <div className="page-stack">
            <Link to={`/family/classes/${item.classId}/grades`}>
              View released grades
            </Link>
            <Link to={`/family/classes/${item.classId}/study-groups`}>
              Study group permissions
            </Link>
            <Link to={`/messages?classId=${encodeURIComponent(item.classId)}`}>
              Message Class contacts
            </Link>
          </div>
        ),
      },
      { id: 'state', title: 'State', render: (item) => item.state },
      { id: 'mode', title: 'Mode', render: (item) => item.creditMode },
    ],
    [],
  );
  async function revokeAuthority(authorityId: string) {
    if (revokingId) return;
    if (
      !(await confirmation.ask(
        'Revoke this guardian authority? The server will re-evaluate the represented context immediately.',
      ))
    ) {
      return;
    }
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

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Family"
        title="Dependent context"
        subtitle={`${session?.actor.givenName || 'Current actor'} can inspect only records authorized for the selected account context and workspace.`}
      />
      <ReportingLinks
        reportKeys={[
          'family-contexts',
          'released-grades',
          'daily-attendance-records',
          'issued-transcripts',
        ]}
      />
      <Notice tone="info">
        Dependent identity and guardian authority are separate facts. Selecting
        an account context does not itself create institutional or legal
        authority, consent, custody, or pickup permission.
      </Notice>
      <div className="operations-grid">
        <Panel
          title="Authorized dependents"
          description="Subject-specific access returned by the canonical API for this exact context."
        >
          <DirectoryTable
            label="Dependents"
            caption="Guardian dependents authorized for the current account context."
            rows={dependents.data?.items || []}
            columns={dependentColumns}
            rowKey={(item) => item.id}
            loading={dependents.loading ? 'Loading dependents.' : false}
            {...(dependents.error instanceof Error
              ? { error: dependents.error.message }
              : {})}
            onRetry={() => void dependents.refetch()}
            empty={
              <EmptyState
                title="No authorized dependents"
                description="A verified guardian relationship with current purpose scope is required."
              />
            }
          />
        </Panel>
        <Panel
          title="Guardian authorities"
          description="Effective, purpose-bound, server-verified authority records."
        >
          <DirectoryTable
            label="Guardian authorities"
            caption="Authority records visible in the current organization context."
            rows={authorities.data?.items || []}
            columns={authorityColumns}
            rowKey={(item) => item.authorityId}
            loading={authorities.loading ? 'Loading authorities.' : false}
            {...(authorities.error instanceof Error
              ? { error: authorities.error.message }
              : {})}
            onRetry={() => void authorities.refetch()}
            empty={
              <EmptyState
                title="No guardian authorities"
                description="No current authority was returned for this account context."
              />
            }
          />
          <MutationNotice
            error={revocation.error}
            refreshError={revocation.refreshError}
          />
        </Panel>
      </div>
      <Panel
        title="Enrollment placements"
        description="Confirmed common participation for the active represented context."
      >
        <DirectoryTable
          label="Family enrollment placements"
          caption="Confirmed class enrollments. Applications and offers are listed separately."
          rows={placements.data?.items || []}
          columns={placementColumns}
          rowKey={(item) => item.classEnrollmentId}
          loading={
            placements.loading ? 'Loading enrollment placements.' : false
          }
          {...(placements.error instanceof Error
            ? { error: placements.error.message }
            : {})}
          onRetry={() => void placements.refetch()}
          empty={
            <EmptyState
              title="No confirmed placements"
              description="An application, offer, reservation, or waitlist entry is not an enrollment."
            />
          }
        />
        {placements.data && !placements.data.complete ? (
          <Notice tone="attention">
            More placements exist beyond the bounded collection. The displayed
            records are not the entire history.
          </Notice>
        ) : null}
      </Panel>
      <div className="action-row">
        <Link to="/family/support">Support and wellbeing</Link>
        <Link to="/family/attendance">Attendance</Link>
        <Link to="/family/records">Issued academic records</Link>
        <Link to="/family/report-cards">Report cards</Link>
        <Link to="/family/credentials">Certificates and badges</Link>
        <Link to="/calendar">Family calendar</Link>
        <Link to="/conferences">Parent-teacher conferences</Link>
        <Link to="/notifications">Notifications</Link>
      </div>
      <NotificationsPanel />
      <div className="operations-grid">
        <Panel
          title="Released learning results"
          description="Choose a learner and class to see released grades."
        >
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
            renderResult={(result) => (
              <ReleasedGradebookResult result={result} />
            )}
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
          <p>
            Draft grades, scorer keys, and private learner notes are not exposed
            by this read. Release state remains a server decision.
          </p>
        </Panel>
        <Panel
          title="Admissions and enrollment"
          description="Find programs and apply. Showing interest does not enroll a learner."
        >
          <Button asChild variant="secondary">
            <Link to="/discover">Browse eligible opportunities</Link>
          </Button>
        </Panel>
        <Panel
          title="Family onboarding"
          description="Accepted identity, invitation, and purpose scope remain prerequisites."
        >
          <p>
            Your organization links you to the learners you support. Ask the
            organization to send you a family invitation if a learner is
            missing.
          </p>
        </Panel>
      </div>
      <ActionDialog {...confirmation.dialog} />
    </PageFrame>
  );
}
