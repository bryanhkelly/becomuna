import {
  DisclosureSection,
  EmptyState,
  Link,
  QueryState,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link as RouterLink } from 'react-router-dom';
import {
  useMyAdmissionApplications,
  type MyAdmissionApplication,
} from '../lib/admission-queries.js';
import { admissionStatus } from '../lib/admission-workflow.js';
import { formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { readableCode } from '../lib/person-record.js';
import { recordPath } from '../lib/record-routes.js';
import { familySections } from './program-requirements/program-progress.js';
import { useUrlChoice } from '../lib/url-state.js';

/** Where an application is opened: its opportunity, for that applicant. */
function applicationPath(item: MyAdmissionApplication): string {
  return `${recordPath({ kind: 'offering', deploymentId: item.deploymentId })}?personId=${encodeURIComponent(item.personId)}`;
}

function nextStep(item: MyAdmissionApplication): string {
  if (item.openInformationRequests > 0)
    return 'The registrar needs more information.';
  if (item.offerState === 'pending') return 'An offer is waiting for a reply.';
  if (item.state === 'draft') return 'Not submitted yet.';
  if (item.decision) return `Decision: ${readableCode(item.decision)}.`;
  return 'Waiting for the registrar.';
}

/**
 * Applications across every opportunity: the person's own, or, for a
 * guardian, those of the learners they support.
 */
export function MyApplications({ family = false }: { family?: boolean }) {
  const applications = useMyAdmissionApplications();
  const items = (applications.data?.items ?? []).filter(
    (item) => item.isSelf !== family,
  );
  return (
    <QueryState
      state={queryView(applications, 'Loading applications.')}
      onRetry={() => void applications.refetch()}
    >
      <RecordList
        label="Applications"
        presentation="plain"
        empty={
          <EmptyState
            title="No applications"
            description={
              family
                ? 'Applications for learners you support appear here.'
                : 'Applications you start or submit appear here.'
            }
          />
        }
      >
        {items.map((item) => {
          const status = admissionStatus(item.state);
          return (
            <RecordRow
              key={item.applicationId}
              title={
                family
                  ? `${item.givenName} ${item.familyName} · ${item.deploymentName}`
                  : item.deploymentName
              }
              context={nextStep(item)}
              detail={formatDateTime(item.submittedAt, {
                empty: 'Not submitted',
              })}
              status={
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              }
            >
              <Link asChild>
                <RouterLink to={applicationPath(item)}>
                  {item.openInformationRequests > 0
                    ? 'Update application'
                    : 'View application'}
                </RouterLink>
              </Link>
            </RecordRow>
          );
        })}
      </RecordList>
    </QueryState>
  );
}

/**
 * Applications on the Family hub: an expandable section opened from the
 * address (`/family?section=applications`). It reads only while open.
 */
export function FamilyApplications() {
  const [section, setSection] = useUrlChoice(
    'section',
    familySections,
    'overview',
  );
  const open = section === 'applications';
  return (
    <DisclosureSection
      id="family-applications"
      title="Applications"
      headingLevel="h2"
      open={open}
      onOpenChange={(next) => setSection(next ? 'applications' : 'overview')}
    >
      {open ? <MyApplications family /> : null}
    </DisclosureSection>
  );
}
