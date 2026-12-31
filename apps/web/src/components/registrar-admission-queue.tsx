import {
  Button,
  DirectoryTable,
  EmptyState,
  Inline,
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
import { admissionStatus } from '../lib/admission-workflow.js';
import { formatDateTime } from '../lib/format.js';
import { requestStatus } from '../lib/request-status.js';
import { LearnerName } from './learner-name.js';
import { EnterApplicant } from './enter-applicant.js';
import { AdmissionReviewDrawer } from './admission-review-drawer.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { siteIsPartOfProgram } from '../lib/workspace-reach.js';

const columns: DirectoryColumn<RegistrarApplication>[] = [
  {
    id: 'applicant',
    title: 'Applicant',
    render: (item) => (
      <LearnerName
        id={item.personId}
        name={`${item.givenName} ${item.familyName}`}
      />
    ),
  },
  {
    id: 'opportunity',
    title: 'Site program',
    render: (item) => item.deploymentName,
  },
  {
    id: 'submitted',
    title: 'Submitted',
    render: (item) =>
      formatDateTime(item.submittedAt, { empty: 'Not submitted' }),
  },
  {
    id: 'state',
    title: 'Application',
    render: (item) => admissionStatus(item.state).label,
  },
  {
    id: 'decision',
    title: 'Decision',
    render: (item) => requestStatus(item.decision).label,
  },
  {
    id: 'reason',
    title: 'Reason (staff only)',
    render: (item) => item.decisionReason ?? 'Not recorded',
  },
  {
    id: 'offer',
    title: 'Offer',
    render: (item) =>
      item.offerState ? admissionStatus(item.offerState).label : 'No offer',
  },
  {
    id: 'expires',
    title: 'Offer ends',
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
    !siteIsPartOfProgram(session?.workspace) &&
    session?.workspace.capabilities.includes('write_enrollment'),
  );
  if (!allowed) {
    return review ? (
      <Panel title="Admission decisions">
        <Notice tone="info">
          Choose a program workspace, as yourself, to review applications.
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
      description="Applications and decisions for your programs. An offer is not a place in a class yet."
    >
      <Stack>
        <DirectoryTable
          label="Admission applications"
          caption="Applications for your programs. Applicants do not see internal reasons."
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
          <EnterApplicant
            operationId={operationId}
            onEntered={async (applicationId) => {
              await query.refetch();
              select(applicationId);
            }}
          />
        ) : null}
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
            onClose={() => select(null)}
            refresh={query.refetch}
          />
        ) : null}
        <Inline>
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
        </Inline>
      </Stack>
    </Panel>
  );
}
