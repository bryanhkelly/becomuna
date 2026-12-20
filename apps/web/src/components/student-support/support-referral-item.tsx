import { RecordRow, StatusBadge, Stack } from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import {
  planTitle,
  referralCompletionBlocked,
  referralNextStep,
  referralTransitions,
  supportStateLabel,
  supportStateTone,
  type ReferralState,
  type Transition,
} from '../../lib/student-support.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import type { SupportPlan, SupportReferral } from './support-queries.js';
import { SupportStartForm } from './support-start-form.js';
import { SupportTransitionActions } from './support-transition-actions.js';

/**
 * One referral for a learner: why it was made, where it stands, who acts
 * next and the changes the coordinator may make now.
 */
export function SupportReferralItem({
  operationId,
  referral,
  plans,
  learner,
  refresh,
}: {
  operationId: string;
  referral: SupportReferral;
  /** The learner's support plans; omit where they are not loaded. */
  plans?: readonly SupportPlan[];
  /** The learner's name and support address, where the row names them. */
  learner?: { name: string; href: string };
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const plan = plans?.find((item) => item.planId === referral.supportPlanId);
  const blocked = plans ? referralCompletionBlocked(plan?.state) : undefined;
  const transitions: (Transition<ReferralState> & { blocked?: string })[] =
    referralTransitions(referral.state).map((item) =>
      item.next === 'completed' && blocked ? { ...item, blocked } : item,
    );
  return (
    <RecordRow
      title={learner ? learner.name : referral.reason}
      {...(learner ? { href: learner.href } : {})}
      context="Support referral"
      detail={
        <Stack gap="compact">
          {learner ? <span>{referral.reason}</span> : null}
          {plan ? <span>Support plan: {planTitle(plan.goals)}</span> : null}
          <strong>{referralNextStep(referral.state, plan?.state)}</strong>
        </Stack>
      }
      status={
        <StatusBadge tone={supportStateTone(referral.state)}>
          {supportStateLabel(referral.state)}
        </StatusBadge>
      }
    >
      <SupportTransitionActions<ReferralState>
        transitions={transitions}
        refresh={refresh}
        run={async (next, idempotencyKey) =>
          unwrap(
            await client.POST(
              '/api/v1/student-support-referrals/{referralId}/transitions',
              {
                headers,
                params: { path: { referralId: referral.referralId } },
                body: {
                  operationId,
                  expectedState: referral.state,
                  nextState: next,
                  supportPlanId: null,
                  idempotencyKey,
                },
              },
            ),
          )
        }
      />
      {referral.state === 'accepted' && plans ? (
        <SupportStartForm
          operationId={operationId}
          referral={referral}
          plans={plans}
          refresh={refresh}
        />
      ) : null}
    </RecordRow>
  );
}
