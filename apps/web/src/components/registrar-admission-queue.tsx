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

export function RegistrarAdmissionQueue() {
  const { scopeKey, operationId, session } = useScopedSdk();
  const allowed = Boolean(
    operationId &&
      isPersonalContext(session) &&
      session?.workspace.capabilities.includes('write_enrollment'),
  );
  if (!allowed) return null;
  return <AdmissionQueue key={scopeKey} operationId={operationId} />;
}

function AdmissionQueue({ operationId }: { operationId: string }) {
  const [cursors, setCursors] = useState<string[]>([]);
  const query = useRegistrarAdmissionQueue(
    operationId,
    cursors.at(-1) ?? null,
    true,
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
          empty={<EmptyState title="No admission applications" kind="records" />}
        />
        <Notice tone="info">
          Review and decision commands remain in the existing enrollment
          operations workspace. This table does not issue offers or modify
          applications.
        </Notice>
        <Button asChild variant="secondary">
          <Link to="/enrollments">Enrollment operations</Link>
        </Button>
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
