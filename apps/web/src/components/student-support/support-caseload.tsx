import {
  DirectoryTable,
  DisclosureSection,
  EntityIdentity,
  Notice,
  Panel,
  StatusBadge,
  Stack,
} from '@becomuna/brentwood';
import { useSearchParams } from 'react-router-dom';
import { RequestScope } from '../request-scope.js';
import { queryView } from '../../lib/page-state.js';
import {
  learnerSupportPath,
  referralNextStep,
  supportStateLabel,
  supportStateTone,
  supportCaseloadPath,
} from '../../lib/student-support.js';
import {
  useSupportReferrals,
  type SupportReferral,
} from './support-queries.js';
import { SupportReferralForm } from './support-referral-form.js';

export const caseloadViews = [
  'active',
  'open',
  'accepted',
  'in_progress',
  'finished',
  'all',
] as const;
export type CaseloadView = (typeof caseloadViews)[number];

export const caseloadViewLabels: Record<CaseloadView, string> = {
  active: 'Needs action',
  open: 'Waiting for triage',
  accepted: 'Accepted',
  in_progress: 'In progress',
  finished: 'Completed, declined or closed',
  all: 'All referrals',
};

function inView(view: CaseloadView, state: SupportReferral['state']) {
  if (view === 'all') return true;
  if (view === 'active') return state !== 'closed';
  if (view === 'finished')
    return state === 'completed' || state === 'declined' || state === 'closed';
  return state === view;
}

/**
 * The support coordinator's caseload for the operation: referrals no one has
 * taken yet and the ones they hold. Each learner opens their support, where
 * the referral is triaged and the plan is managed.
 */
export function SupportCaseload({
  operationId,
  organizationId,
  names,
  view,
  query,
}: {
  operationId: string;
  organizationId: string;
  names: ReadonlyMap<string, string>;
  view: CaseloadView;
  query: string;
}) {
  const referrals = useSupportReferrals(operationId);
  const needle = query.trim().toLowerCase();
  const name = (personId: string) => names.get(personId) ?? 'Learner';
  const [params] = useSearchParams();
  const requested = params.get('request');
  const rows = (referrals.data?.items ?? []).filter((item) =>
    requested
      ? item.referralId === requested
      : inView(view, item.state) &&
        (!needle ||
          name(item.personId).toLowerCase().includes(needle) ||
          item.reason.toLowerCase().includes(needle)),
  );
  return (
    <Stack>
      <RequestScope
        requested={requested}
        ready={Boolean(referrals.data)}
        found={rows.length > 0}
        allHref={supportCaseloadPath}
        allLabel="Show all referrals"
      >
        <DirectoryTable<SupportReferral>
          label="Support caseload"
          caption={`${rows.length} ${rows.length === 1 ? 'referral' : 'referrals'} shown`}
          rows={rows}
          rowKey={(row) => row.referralId}
          state={queryView(referrals, 'Loading support referrals.')}
          onRetry={() => void referrals.refetch()}
          empty="No referrals in this view."
          columns={[
            {
              id: 'learner',
              title: 'Learner',
              render: (row) => (
                <EntityIdentity
                  name={name(row.personId)}
                  kind="person"
                  href={learnerSupportPath(
                    row.personId,
                    row.supportPlanId ?? undefined,
                  )}
                />
              ),
            },
            { id: 'reason', title: 'Reason', render: (row) => row.reason },
            {
              id: 'state',
              title: 'Status',
              render: (row) => (
                <StatusBadge tone={supportStateTone(row.state)}>
                  {supportStateLabel(row.state)}
                </StatusBadge>
              ),
            },
            {
              id: 'next',
              title: 'Next step',
              render: (row) =>
                row.state === 'in_progress'
                  ? 'Work the support plan, then complete the referral.'
                  : referralNextStep(row.state),
            },
          ]}
        />
      </RequestScope>
      {referrals.data && !referrals.data.complete ? (
        <Notice tone="info">
          The caseload is larger than one read. Some referrals are not shown.
        </Notice>
      ) : null}
      <Panel title="Refer for support">
        <DisclosureSection
          title="Refer a learner"
          description="Open a referral for any learner enrolled in this operation."
          headingLevel="h3"
        >
          <SupportReferralForm
            operationId={operationId}
            organizationId={organizationId}
            classId={null}
            coordinator
            refresh={[referrals.refetch]}
          />
        </DisclosureSection>
      </Panel>
    </Stack>
  );
}
