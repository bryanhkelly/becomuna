import { Stack } from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import { localDateTimeInstant } from '../../lib/personal-calendar.js';
import { planTitle } from '../../lib/student-support.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';
import type { SupportPlan, SupportReferral } from './support-queries.js';

/**
 * Starts support on an accepted referral by linking a support plan the
 * coordinator owns for the same learner: an active plan already in place, or
 * a new one created here. Creating and linking are two commands; the link's
 * retry key follows the plan draft, so a retry repeats neither.
 */
export function SupportStartForm({
  operationId,
  referral,
  plans,
  refresh,
}: {
  operationId: string;
  referral: SupportReferral;
  plans: readonly SupportPlan[];
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const active = plans.filter((plan) => plan.state === 'active');
  async function start(supportPlanId: string, idempotencyKey: string) {
    return unwrap(
      await client.POST(
        '/api/v1/student-support-referrals/{referralId}/transitions',
        {
          headers,
          params: { path: { referralId: referral.referralId } },
          body: {
            operationId,
            expectedState: 'accepted',
            nextState: 'in_progress',
            supportPlanId,
            idempotencyKey,
          },
        },
      ),
    );
  }
  return (
    <Stack>
      {active.length ? (
        <OperationForm
          draftKey={`support-start:${referral.referralId}`}
          compact
          fields={[
            {
              name: 'planId',
              label: 'Existing support plan',
              type: 'select',
              required: true,
              options: active.map((plan) => ({
                value: plan.planId,
                label: planTitle(plan.goals),
              })),
              description: 'An active plan you own for this learner.',
            },
          ]}
          submitLabel="Start support with this plan"
          successLabel="Support started."
          renderResult={() => null}
          refresh={refresh}
          onSubmit={(values) =>
            start(formText(values['planId']), values.idempotencyKey)
          }
        />
      ) : null}
      <OperationForm
        draftKey={`support-plan-start:${referral.referralId}`}
        fields={[
          { name: 'focus', label: 'Focus area', required: true },
          { name: 'goal', label: 'Goal', required: true },
          {
            name: 'strategy',
            label: 'Strategy',
            type: 'textarea',
            required: true,
          },
          {
            name: 'review',
            label: 'Proposed review',
            type: 'datetime-local',
            required: true,
          },
        ]}
        submitLabel="Create plan and start support"
        successLabel="Support plan created and support started."
        renderResult={() => null}
        refresh={refresh}
        onSubmit={async (values) => {
          const plan = unwrap(
            await client.POST('/api/v1/student-support-plans', {
              headers,
              body: {
                operationId,
                personId: referral.personId,
                goals: {
                  focus: formText(values['focus']).trim(),
                  goal: formText(values['goal']).trim(),
                  strategy: formText(values['strategy']).trim(),
                  proposedReviewAt: localDateTimeInstant(values['review']),
                },
                idempotencyKey: values.idempotencyKey,
              },
            }),
          );
          return start(plan.supportPlanId, `${values.idempotencyKey}:start`);
        }}
      />
    </Stack>
  );
}
