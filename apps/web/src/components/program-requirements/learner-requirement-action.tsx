import { unwrap } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import type { EnrollmentOutcomeOption } from '../../lib/learning-requirement-queries.js';
import type { PathwayStep } from '../../lib/program-pathway.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';

/**
 * A learner or guardian records an open requirement as met with a class
 * outcome that meets it. Only outcomes the server reports as meeting this
 * requirement are offered, and the server checks the match again.
 */
export function LearnerRequirementAction({
  step,
  outcomes,
  refresh,
}: {
  step: Pick<PathwayStep, 'assignmentId' | 'state' | 'title'>;
  outcomes: readonly EnrollmentOutcomeOption[];
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  if (step.state !== 'assigned') return null;
  const matching = outcomes.filter((outcome) =>
    outcome.meetsAssignmentIds.includes(step.assignmentId),
  );
  if (!matching.length) return null;
  return (
    <OperationForm
      compact
      fields={[
        {
          name: 'outcomeId',
          label: 'Completed class',
          type: 'select',
          required: true,
          options: matching.map((outcome) => ({
            value: outcome.outcomeId,
            label: `${outcome.classTitle} · completed ${formatDate(outcome.decidedAt, { empty: 'date not recorded' })}`,
          })),
        },
      ]}
      draftKey={`learner-requirement-met:${step.assignmentId}`}
      submitLabel={`Record ${step.title} as met`}
      successLabel="Requirement met."
      renderResult={() => null}
      refresh={[refresh]}
      onSubmit={async (values) =>
        unwrap(
          await client.POST(
            '/api/v1/learner-requirement-assignments/{assignmentId}/transitions',
            {
              headers,
              params: { path: { assignmentId: step.assignmentId } },
              body: {
                expectedState: 'assigned',
                nextState: 'satisfied',
                outcomeId: formText(values['outcomeId']).trim(),
              },
            },
          ),
        )
      }
    />
  );
}
