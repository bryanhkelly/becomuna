import {
  DisclosureSection,
  Notice,
  QueryState,
  RecordFacts,
  StatusBadge,
  Stack,
} from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { queryView } from '../../lib/page-state.js';
import {
  planGoalFacts,
  planTitle,
  planTransition,
  supportStateLabel,
  supportStateTone,
  type PlanState,
} from '../../lib/student-support.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { SupportPlanActions } from './support-plan-actions.js';
import { useSupportActions, type SupportPlan } from './support-queries.js';
import { SupportTransitionActions } from './support-transition-actions.js';

/** One support plan: its goals, state, linked referral and actions. */
export function SupportPlanPanel({
  operationId,
  plan,
  canManage,
  linkedReferral,
  defaultOpen,
  refreshPlans,
}: {
  operationId: string;
  plan: SupportPlan;
  canManage: boolean;
  /** The referral this plan answers, as its reason. */
  linkedReferral?: string;
  defaultOpen: boolean;
  refreshPlans: () => Promise<void>;
}) {
  return (
    <DisclosureSection
      id={`support-plan-${plan.planId}`}
      title={planTitle(plan.goals)}
      description={`Support plan · ${supportStateLabel(plan.state)}`}
      defaultOpen={defaultOpen}
      headingLevel="h3"
    >
      <Stack>
        <StatusBadge tone={supportStateTone(plan.state)}>
          {supportStateLabel(plan.state)}
        </StatusBadge>
        <RecordFacts
          columns={2}
          items={[
            ...planGoalFacts(plan.goals, (value) => formatDateTime(value)),
            ...(linkedReferral
              ? [{ id: 'referral', label: 'Referral', value: linkedReferral }]
              : []),
          ]}
        />
        {canManage ? (
          <ManagedPlan
            operationId={operationId}
            plan={plan}
            refreshPlans={refreshPlans}
          />
        ) : null}
      </Stack>
    </DisclosureSection>
  );
}

/** Actions and state changes, which only the plan's owner may read and make. */
function ManagedPlan({
  operationId,
  plan,
  refreshPlans,
}: {
  operationId: string;
  plan: SupportPlan;
  refreshPlans: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const actions = useSupportActions(operationId, plan.planId);
  const items = actions.data?.items ?? [];
  const refresh = [actions.refetch, refreshPlans];
  const transition = planTransition(plan.state, {
    complete: Boolean(actions.data?.complete),
    states: items.map((item) => item.state),
  });
  return (
    <QueryState
      state={queryView(
        actions,
        'Loading actions.',
        'Only the plan owner can manage its actions.',
      )}
      onRetry={() => void actions.refetch()}
    >
      <Stack>
        <SupportPlanActions
          operationId={operationId}
          planId={plan.planId}
          active={plan.state === 'active'}
          actions={items}
          refresh={refresh}
        />
        {actions.data && !actions.data.complete ? (
          <Notice tone="info">
            Not every action is shown. Narrow the plan before completing it.
          </Notice>
        ) : null}
        {transition ? (
          <SupportTransitionActions<PlanState>
            transitions={[transition]}
            refresh={refresh}
            run={async (next, idempotencyKey) =>
              unwrap(
                await client.POST(
                  '/api/v1/student-support-plans/{planId}/transitions',
                  {
                    headers,
                    params: { path: { planId: plan.planId } },
                    body: {
                      operationId,
                      expectedState: plan.state,
                      nextState: next,
                      idempotencyKey,
                    },
                  },
                ),
              )
            }
          />
        ) : null}
      </Stack>
    </QueryState>
  );
}
