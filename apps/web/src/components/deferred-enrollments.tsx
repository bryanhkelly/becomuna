import {
  DirectoryTable,
  EmptyState,
  Panel,
  Stack,
  StatusBadge,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import {
  useEnrollmentDeferrals,
  type Deferral,
} from '../lib/admission-follow-up.js';
import { recordPath } from '../lib/record-routes.js';
import { CursorPages, useCursorPages } from './cursor-pages.js';
import { EndDeferral, formatDay } from './enrollment-deferral.js';
import { LearnerName } from './learner-name.js';

/** Everyone whose offer or enrollment was put off, the earliest return first. */
export function DeferredEnrollments({ operationId }: { operationId: string }) {
  const pages = useCursorPages();
  const query = useEnrollmentDeferrals(operationId, pages.cursor);
  const columns: DirectoryColumn<Deferral>[] = [
    {
      id: 'person',
      title: 'Person',
      render: (item) => (
        <LearnerName id={item.personId} name={item.personName} />
      ),
    },
    {
      id: 'program',
      title: 'Program',
      render: (item) => item.deploymentName,
    },
    {
      id: 'what',
      title: 'Deferred',
      render: (item) =>
        item.applicationId ? (
          <Link
            to={recordPath({
              kind: 'application',
              applicationId: item.applicationId,
            })}
          >
            {item.enrollmentId ? 'Enrollment' : 'Offer'}
          </Link>
        ) : item.enrollmentId ? (
          'Enrollment'
        ) : (
          'Offer'
        ),
    },
    {
      id: 'return',
      title: 'Returns on',
      render: (item) =>
        item.due ? (
          <StatusBadge tone="attention">
            {`${formatDay(item.returnOn)}, contact them`}
          </StatusBadge>
        ) : (
          formatDay(item.returnOn)
        ),
    },
    {
      id: 'reason',
      title: 'Reason (staff only)',
      render: (item) => item.reason,
    },
    {
      id: 'end',
      title: 'Back early',
      render: (item) => (
        <EndDeferral deferral={item} refresh={[query.refetch]} />
      ),
    },
  ];
  return (
    <Panel
      title="Deferred"
      description="Offers and enrollments put off to a later date. You defer someone from their application or from their enrollment."
    >
      <Stack>
        <DirectoryTable
          label="Deferred people"
          caption="The earliest return date comes first."
          rows={query.error ? [] : (query.data?.items ?? [])}
          columns={columns}
          rowKey={(item) => item.deferralId}
          rowLabel={(item) => item.personName}
          loading={query.loading ? 'Loading deferred people.' : false}
          {...(query.error
            ? { error: 'Deferred people could not be loaded.' }
            : {})}
          onRetry={() => void query.refetch()}
          empty={<EmptyState title="Nobody is deferred" kind="records" />}
        />
        <CursorPages
          pages={pages}
          nextCursor={query.data?.nextCursor}
          loading={query.loading}
        />
      </Stack>
    </Panel>
  );
}
