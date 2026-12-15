import {
  Button,
  DirectoryTable,
  EmptyState,
  Notice,
  Panel,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  useRegistrarAdmissionQueue,
  type RegistrarApplication,
} from '../lib/admission-queries.js';
import { formatDateTime } from '../lib/format.js';
import { unwrap } from '../lib/api.js';
import { selectableAdmissionApplications } from '../lib/admission-state.js';
import { OperationForm, formText } from './operation-form.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const columns: DirectoryColumn<RegistrarApplication>[] = [
  {
    id: 'reference',
    title: 'Application reference',
    render: (item) => item.applicationId,
  },
  {
    id: 'applicant',
    title: 'Applicant',
    render: (item) => `${item.givenName} ${item.familyName}`,
  },
  {
    id: 'opportunity',
    title: 'Learning opportunity',
    render: (item) => item.deploymentName,
  },
  {
    id: 'submitted',
    title: 'Submitted',
    render: (item) =>
      formatDateTime(item.submittedAt, { empty: 'Not submitted' }),
  },
  { id: 'state', title: 'Application state', render: (item) => item.state },
  {
    id: 'decision',
    title: 'Decision',
    render: (item) => item.decision ?? 'Not decided',
  },
  {
    id: 'reason',
    title: 'Internal decision reason',
    render: (item) => item.decisionReason ?? 'Not recorded',
  },
  {
    id: 'offer',
    title: 'Offer state',
    render: (item) => item.offerState ?? 'No offer',
  },
  {
    id: 'expires',
    title: 'Offer expiry',
    render: (item) =>
      formatDateTime(item.offerExpiresAt, { empty: 'Not recorded' }),
  },
];

export function RegistrarAdmissionQueue({
  review = false,
}: {
  review?: boolean;
}) {
  const { scopeKey, operationId, session, restoring, contextPending } =
    useScopedSdk();
  const allowed = Boolean(
    operationId &&
    !restoring &&
    !contextPending &&
    isPersonalContext(session) &&
    !session?.workspace.siteScoped &&
    session?.workspace.capabilities.includes('write_enrollment'),
  );
  if (!allowed) {
    return review ? (
      <Panel title="Admission decisions">
        <Notice tone="info">
          Select an authorized operation workspace in your own context to review
          admission applications.
        </Notice>
      </Panel>
    ) : null;
  }
  return (
    <AdmissionQueue key={scopeKey} operationId={operationId} review={review} />
  );
}

function AdmissionQueue({
  operationId,
  review,
}: {
  operationId: string;
  review: boolean;
}) {
  const { client, headers } = useScopedSdk();
  const [cursors, setCursors] = useState<string[]>([]);
  const query = useRegistrarAdmissionQueue(
    operationId,
    cursors.at(-1) ?? null,
    true,
  );
  const candidates = selectableAdmissionApplications(
    query.data?.items ?? [],
    query.loading,
    Boolean(query.error),
  );

  return (
    <Panel
      title="Admissions"
      description="Applications and current decisions for the selected operation. An offer does not establish Class placement."
    >
      <Stack>
        <DirectoryTable
          label="Admission applications"
          caption="Authorized registrar readback. Internal reasons are not applicant-visible."
          rows={query.error ? [] : (query.data?.items ?? [])}
          columns={columns}
          rowKey={(item) => item.applicationId}
          loading={query.loading ? 'Loading admission applications.' : false}
          {...(query.error instanceof Error
            ? { error: query.error.message }
            : query.error
              ? { error: 'Admission applications could not be loaded.' }
              : {})}
          onRetry={() => void query.refetch()}
          empty={
            <EmptyState title="No admission applications" kind="records" />
          }
        />
        {review ? (
          <Panel
            title="Record admission decision"
            description="Select a submitted application or an existing decision from the current page. Internal reasons are visible to authorized registrars only."
          >
            {candidates.length === 0 ? (
              <Notice tone="info">
                No application on this page is available for a decision. Refresh
                or choose another page.
              </Notice>
            ) : null}
            <OperationForm
              compact
              fields={[
                {
                  name: 'applicationId',
                  label: 'Application',
                  required: true,
                  type: 'select',
                  options: candidates.map((item) => ({
                    value: item.applicationId,
                    label: `${item.givenName} ${item.familyName} · ${item.deploymentName} · ${item.decision ?? item.state} · ${item.applicationId}`,
                  })),
                },
                {
                  name: 'decision',
                  label: 'Decision',
                  type: 'select',
                  required: true,
                  options: [
                    { value: 'admit', label: 'Admit' },
                    { value: 'deny', label: 'Deny' },
                    { value: 'waitlist', label: 'Waitlist' },
                    { value: 'defer', label: 'Defer' },
                  ],
                },
                {
                  name: 'reason',
                  label: 'Internal decision reason',
                  type: 'textarea',
                  required: true,
                  validate: (value) =>
                    formText(value).trim()
                      ? undefined
                      : 'Enter the reason for the decision.',
                },
              ]}
              submitLabel="Record decision"
              successLabel="Decision recorded by the server."
              onSubmit={async (values) => {
                const application = candidates.find(
                  (item) =>
                    item.applicationId === formText(values.applicationId),
                );
                if (!application)
                  throw new Error('Select an available application.');
                const decision = formText(values.decision);
                if (
                  decision !== 'admit' &&
                  decision !== 'deny' &&
                  decision !== 'waitlist' &&
                  decision !== 'defer'
                ) {
                  throw new Error('Select a supported decision.');
                }
                const reason = formText(values.reason).trim();
                if (!reason) throw new Error('Enter a decision reason.');
                if (
                  application.decision === decision &&
                  application.decisionReason === reason
                ) {
                  throw new Error(
                    'This decision and reason are already recorded.',
                  );
                }
                return unwrap(
                  await client.POST(
                    '/api/v1/applications/{applicationId}/decisions',
                    {
                      headers,
                      params: {
                        path: { applicationId: application.applicationId },
                      },
                      body: {
                        decision,
                        reason,
                        idempotencyKey: formText(values.idempotencyKey),
                      },
                    },
                  ),
                );
              }}
              refresh={[query.refetch]}
            />
          </Panel>
        ) : (
          <>
            <Notice tone="info">
              Review and decision commands remain in enrollment operations. This
              table does not issue offers or modify applications.
            </Notice>
            <Button asChild variant="secondary">
              <Link to="/enrollments">Enrollment operations</Link>
            </Button>
          </>
        )}
        <Stack>
          <Button
            type="button"
            variant="secondary"
            disabled={query.loading || cursors.length === 0}
            onClick={() => setCursors((history) => history.slice(0, -1))}
          >
            Previous page
          </Button>
          <span>Page {cursors.length + 1}</span>
          <Button
            type="button"
            variant="secondary"
            disabled={
              query.loading || Boolean(query.error) || !query.data?.nextCursor
            }
            onClick={() => {
              const next = query.data?.nextCursor;
              if (next) setCursors((history) => [...history, next]);
            }}
          >
            Next page
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void query.refetch()}
          >
            Refresh
          </Button>
        </Stack>
      </Stack>
    </Panel>
  );
}
