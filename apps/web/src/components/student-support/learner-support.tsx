import {
  DisclosureSection,
  EmptyState,
  Notice,
  Panel,
  QueryState,
  RecordList,
  Stack,
} from '@becomuna/brentwood';
import { queryView } from '../../lib/page-state.js';
import { canManageSupport, canReadSupport } from '../../lib/student-support.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { SupportPlanPanel } from './support-plan-panel.js';
import {
  useLearnerSupportPlans,
  useSupportReferrals,
} from './support-queries.js';
import { SupportReferralForm } from './support-referral-form.js';
import { SupportReferralItem } from './support-referral-item.js';

/**
 * One learner's student support: the referrals made for them, the support
 * plans in place and each plan's actions. The person record's Support tab and
 * the support caseload both show it, so it is managed the same way anywhere.
 */
export function LearnerSupport({
  operationId,
  organizationId,
  learner,
  selectedPlanId,
}: {
  operationId: string;
  organizationId: string;
  learner: { personId: string; name: string };
  selectedPlanId?: string;
}) {
  const { session } = useScopedSdk();
  const capabilities = session?.workspace.capabilities ?? [];
  const manage = canManageSupport(capabilities);
  const plans = useLearnerSupportPlans(operationId, learner.personId);
  const referrals = useSupportReferrals(operationId, manage);
  if (!canReadSupport(capabilities))
    return (
      <Notice tone="info">
        Student support records need support authority in this operation.
      </Notice>
    );
  const planItems = plans.data ?? [];
  // A plan names the referral it answers; the referral names its plan.
  const linkedReason = (planId: string) => {
    const referral = referrals.data?.items.find(
      (item) => item.supportPlanId === planId,
    );
    return referral ? { linkedReferral: referral.reason } : {};
  };
  return (
    <Stack>
      {manage ? (
        <LearnerReferrals
          operationId={operationId}
          organizationId={organizationId}
          learner={learner}
          plans={planItems}
          referrals={referrals}
          refreshPlans={plans.refetch}
        />
      ) : null}
      <Panel
        title="Support plans"
        description="Goals, strategies and the actions that carry them out. Learners and authorized guardians see each plan's status in Student care."
      >
        <QueryState
          state={queryView(plans, 'Loading support plans.')}
          onRetry={() => void plans.refetch()}
          isEmpty={Boolean(plans.data) && !planItems.length}
          empty={
            <EmptyState
              title="No support plans"
              description={
                manage
                  ? 'Accept a referral and start support to create the first plan.'
                  : 'No support plan you can see is recorded for this learner.'
              }
            />
          }
        >
          {planItems.map((plan) => (
            <SupportPlanPanel
              key={plan.planId}
              operationId={operationId}
              plan={plan}
              canManage={manage}
              {...linkedReason(plan.planId)}
              defaultOpen={
                selectedPlanId
                  ? plan.planId === selectedPlanId
                  : planItems.length === 1
              }
              refreshPlans={plans.refetch}
            />
          ))}
        </QueryState>
      </Panel>
    </Stack>
  );
}

function LearnerReferrals({
  operationId,
  organizationId,
  learner,
  plans,
  referrals,
  refreshPlans,
}: {
  operationId: string;
  organizationId: string;
  learner: { personId: string; name: string };
  plans: Parameters<typeof SupportReferralItem>[0]['plans'];
  referrals: ReturnType<typeof useSupportReferrals>;
  refreshPlans: () => Promise<void>;
}) {
  const items = (referrals.data?.items ?? []).filter(
    (item) => item.personId === learner.personId,
  );
  const refresh = [referrals.refetch, refreshPlans];
  return (
    <Panel
      title="Support referrals"
      description="Referrals waiting for a coordinator and the ones you hold for this learner."
    >
      <QueryState
        state={queryView(referrals, 'Loading support referrals.')}
        onRetry={() => void referrals.refetch()}
      >
        <RecordList
          label={`Support referrals for ${learner.name}`}
          presentation="plain"
          empty="No open or assigned referrals for this learner."
        >
          {items.map((referral) => (
            <SupportReferralItem
              key={referral.referralId}
              operationId={operationId}
              referral={referral}
              {...(plans ? { plans } : {})}
              refresh={refresh}
            />
          ))}
        </RecordList>
        {referrals.data && !referrals.data.complete ? (
          <Notice tone="info">
            The caseload is larger than one read. Some referrals may not be
            shown.
          </Notice>
        ) : null}
      </QueryState>
      <DisclosureSection
        title="Refer for support"
        description={`Open a new referral for ${learner.name}.`}
        headingLevel="h3"
      >
        <SupportReferralForm
          operationId={operationId}
          organizationId={organizationId}
          learner={learner}
          classId={null}
          coordinator
          refresh={[referrals.refetch]}
        />
      </DisclosureSection>
    </Panel>
  );
}
