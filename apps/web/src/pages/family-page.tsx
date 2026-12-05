import {
  Button,
  DirectoryTable,
  EmptyState,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
  WorkspacePanel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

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

type FamilyNotification = {
  id: string;
  kind: string;
  state: 'unread' | 'read' | 'archived';
  payload: Record<string, unknown>;
  createdAt: string;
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
            <small>Released {new Date(item.releasedAt).toLocaleString()}</small>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function FamilyPage() {
  const { context } = useApiContext();
  const { session, headers, organizationHeaders, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [revokingId, setRevokingId] = useState<string>();
  const [readingNotificationId, setReadingNotificationId] = useState<string>();
  const [commandError, setCommandError] = useState<string>();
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
  const notifications = useSdkQuery(
    `${scopeKey}:family:notifications`,
    async (signal) => {
      const response = await client.GET('/api/v1/me/notifications', {
        headers: organizationHeaders,
        signal,
        params: { query: { limit: 50 } },
      });
      return unwrap(response);
    },
  );
  const placements = useSdkQuery(
    `${scopeKey}:family:enrollment-placements`,
    async (signal) => {
      const response = await client.GET('/api/v1/enrollments', {
        headers,
        signal,
        params: { query: { limit: 50 } },
      });
      return unwrap(response);
    },
  );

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
          `${item.validFrom ? new Date(item.validFrom).toLocaleDateString() : 'No start'} - ${item.validTo ? new Date(item.validTo).toLocaleDateString() : 'Open ended'}`,
      },
    ],
    [],
  );
  const authorityColumns = useMemo<DirectoryColumn<GuardianAuthority>[]>(
    () => [
      {
        id: 'dependent',
        title: 'Dependent',
        render: (item) => `${item.givenName} ${item.familyName}`,
      },
      {
        id: 'state',
        title: 'State',
        render: (item) => (
          <span className="status-pill">{authorityState(item)}</span>
        ),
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
    ],
    [revokingId],
  );

  const placementColumns = useMemo<DirectoryColumn<EnrollmentPlacement>[]>(
    () => [
      {
        id: 'class',
        title: 'Native Class',
        render: (item) => (
          <Link to={`/classes/${item.classId}`}>{item.classId}</Link>
        ),
      },
      { id: 'state', title: 'State', render: (item) => item.state },
      { id: 'mode', title: 'Mode', render: (item) => item.creditMode },
    ],
    [],
  );
  const notificationColumns = useMemo<DirectoryColumn<FamilyNotification>[]>(
    () => [
      { id: 'kind', title: 'Kind', render: (item) => item.kind },
      {
        id: 'created',
        title: 'Created',
        render: (item) => new Date(item.createdAt).toLocaleString(),
      },
      { id: 'state', title: 'Read state', render: (item) => item.state },
      {
        id: 'action',
        title: 'Action',
        render: (item) => (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={item.state !== 'unread' || Boolean(readingNotificationId)}
            loading={readingNotificationId === item.id}
            onClick={() => void markNotificationRead(item.id)}
          >
            Mark read
          </Button>
        ),
      },
    ],
    [readingNotificationId],
  );

  async function markNotificationRead(notificationId: string) {
    if (readingNotificationId) return;
    setReadingNotificationId(notificationId);
    setCommandError(undefined);
    try {
      const response = await client.POST(
        '/api/v1/me/notifications/{notificationId}/read',
        {
          headers: organizationHeaders,
          params: { path: { notificationId } },
        },
      );
      unwrap(response);
      await notifications.refetch();
    } catch (error) {
      setCommandError(
        error instanceof Error
          ? error.message
          : 'The notification read state was not updated.',
      );
    } finally {
      setReadingNotificationId(undefined);
    }
  }

  async function revokeAuthority(authorityId: string) {
    if (revokingId) return;
    if (
      !window.confirm(
        'Revoke this guardian authority? The server will re-evaluate the represented context immediately.',
      )
    ) {
      return;
    }
    setRevokingId(authorityId);
    setCommandError(undefined);
    try {
      const response = await client.POST(
        '/api/v1/guardian-authorities/{authorityId}/revocation',
        {
          headers: organizationHeaders,
          params: { path: { authorityId } },
        },
      );
      unwrap(response);
      await Promise.all([dependents.refetch(), authorities.refetch()]);
    } catch (error) {
      setCommandError(
        error instanceof Error
          ? error.message
          : 'The guardian authority was not revoked.',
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
      <WorkspaceNotice tone="info">
        Dependent identity and guardian authority are separate facts. Selecting
        an account context does not itself create institutional or legal
        authority, consent, custody, or pickup permission.
      </WorkspaceNotice>
      <div className="operations-grid">
        <WorkspacePanel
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
        </WorkspacePanel>
        <WorkspacePanel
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
          {commandError ? (
            <WorkspaceNotice tone="danger" announcement="assertive">
              {commandError}
            </WorkspaceNotice>
          ) : null}
        </WorkspacePanel>
      </div>
      <WorkspacePanel
        title="Enrollment placements"
        description="Confirmed common participation for the active represented context."
      >
        <DirectoryTable
          label="Family enrollment placements"
          caption="Server-confirmed native Class placements; applications and offers are not enrollment."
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
      </WorkspacePanel>
      <WorkspacePanel
        title="Notifications"
        description="Canonical receipt state for this actor. Read state does not claim external delivery, consent, or eligibility."
      >
        <DirectoryTable
          label="Family notifications"
          caption="Authorized notification entries and local read state."
          rows={notifications.data?.items || []}
          columns={notificationColumns}
          rowKey={(item) => item.id}
          loading={notifications.loading ? 'Loading notifications.' : false}
          {...(notifications.error instanceof Error
            ? { error: notifications.error.message }
            : {})}
          onRetry={() => void notifications.refetch()}
          empty={<EmptyState title="No notifications" kind="records" />}
        />
      </WorkspacePanel>
      <div className="operations-grid">
        <WorkspacePanel
          title="Released learning results"
          description="Read one authorized dependent and native Class at a time."
        >
          <OperationForm
            compact
            fields={[
              {
                name: 'learnerId',
                label: 'Dependent learner ID',
                required: true,
              },
              { name: 'classId', label: 'Native Class ID', required: true },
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
                      query: { limit: 100 },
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
        </WorkspacePanel>
        <WorkspacePanel
          title="Admissions and enrollment"
          description="Continue in the APP-02 common lifecycle; this page does not infer acceptance or enrollment from interest."
        >
          <Button asChild variant="secondary">
            <Link to="/discover">Browse eligible opportunities</Link>
          </Button>
        </WorkspacePanel>
        <WorkspacePanel
          title="Family onboarding"
          description="Accepted identity, invitation, and purpose scope remain prerequisites."
        >
          <p>
            This build does not self-assert guardian identity or construct a
            purpose scope. Establishing authority is unavailable until the
            accepted invitation and scope contract is reconciled with APP-01 and
            API-02; the canonical API remains the only boundary.
          </p>
        </WorkspacePanel>
      </div>
    </PageFrame>
  );
}
