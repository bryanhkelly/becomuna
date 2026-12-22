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
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  useRegistrarAdmissionApplication,
  useRegistrarAdmissionQueue,
  useRegistrarDeploymentApplications,
  type RegistrarApplication,
} from '../lib/admission-queries.js';
import { formatDateTime } from '../lib/format.js';
import { AdmissionReviewDrawer } from './admission-review-drawer.js';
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

const isOpenOrDecided = (state: string) =>
  ['submitted', 'under_review', 'decided', 'draft'].includes(state);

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
  const { context } = useScopedSdk();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const [cursors, setCursors] = useState<string[]>([]);
  const query = useRegistrarAdmissionQueue(
    operationId,
    cursors.at(-1) ?? null,
    true,
  );
  const rows = query.error ? [] : (query.data?.items ?? []);
  // Deep links name an application, or an applicant and opportunity as the
  // home dashboard and person record do.
  const selectedKey = review ? search.get('application') : null;
  const applicant = review ? search.get('personId') : null;
  const opportunity = review ? search.get('deploymentId') : null;
  const [dismissed, setDismissed] = useState(false);
  const byApplicant = Boolean(applicant && opportunity && !dismissed);
  const onPage = selectedKey
    ? rows.find((item) => item.applicationId === selectedKey)
    : byApplicant
      ? rows.find(
          (item) =>
            item.personId === applicant &&
            item.deploymentId === opportunity &&
            isOpenOrDecided(item.state),
        )
      : undefined;
  // A deep link to an application on another page of the queue is read on
  // its own, so the drawer opens wherever the application is.
  const direct = useRegistrarAdmissionApplication(
    operationId,
    selectedKey && !onPage && !query.loading ? selectedKey : null,
  );
  const forOpportunity = useRegistrarDeploymentApplications(
    operationId,
    byApplicant && !onPage && !query.loading ? opportunity : null,
  );
  const selected =
    onPage ??
    (selectedKey
      ? (direct.data ?? undefined)
      : forOpportunity.data?.items.find(
          (item) => item.personId === applicant && isOpenOrDecided(item.state),
        ));
  const resolving = direct.loading || forOpportunity.loading;
  function select(applicationId: string | null) {
    if (!applicationId) setDismissed(true);
    setSearch(
      (current) => {
        const next = new URLSearchParams(current);
        if (applicationId) next.set('application', applicationId);
        else next.delete('application');
        return next;
      },
      { replace: true },
    );
  }

  return (
    <Panel
      title="Admissions"
      description="Applications and current decisions for the selected operation. An offer does not establish Class placement."
    >
      <Stack>
        <DirectoryTable
          label="Admission applications"
          caption="Authorized registrar readback. Internal reasons are not applicant-visible."
          rows={rows}
          columns={columns}
          rowKey={(item) => item.applicationId}
          loading={query.loading ? 'Loading admission applications.' : false}
          {...(query.error instanceof Error
            ? { error: query.error.message }
            : query.error
              ? { error: 'Admission applications could not be loaded.' }
              : {})}
          onRetry={() => void query.refetch()}
          rowLabel={(item) => `${item.givenName} ${item.familyName}`}
          rowActions={[
            {
              id: 'review',
              label: review
                ? 'Review application'
                : 'Review in enrollment operations',
              allowed: () => true,
              onClick: (item) =>
                review
                  ? select(item.applicationId)
                  : void navigate(
                      `/enrollments?application=${encodeURIComponent(item.applicationId)}`,
                    ),
            },
          ]}
          {...(selected ? { currentKey: selected.applicationId } : {})}
          empty={
            <EmptyState title="No admission applications" kind="records" />
          }
        />
        {review ? (
          (selectedKey || byApplicant) &&
          !selected &&
          !query.loading &&
          !resolving ? (
            <Notice tone="attention">
              The selected application was not found, or you cannot review it in
              this workspace.
            </Notice>
          ) : null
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
        {review && selected ? (
          <AdmissionReviewDrawer
            key={selected.applicationId}
            application={selected}
            organizationId={context.organizationId ?? ''}
            onClose={() => select(null)}
            refresh={query.refetch}
          />
        ) : null}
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
