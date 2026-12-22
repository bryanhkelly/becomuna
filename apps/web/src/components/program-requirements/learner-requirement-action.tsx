import { unwrap } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import type { EnrollmentOutcomeOption } from '../../lib/learning-requirement-queries.js';
import type { RequirementAssignment } from '../../lib/learning-requirements.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';

/**
 * A learner or guardian records an open requirement as met with a class
 * outcome that meets it. Only outcomes the server reports as meeting this
 * requirement are offered, and the server checks the match again.
 */
export function LearnerRequirementAction({
  assignment,
  title,
  outcomes,
  refresh,
}: {
  assignment: Pick<RequirementAssignment, 'assignmentId' | 'state'>;
  title: string;
  outcomes: readonly EnrollmentOutcomeOption[];
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  if (assignment.state !== 'assigned') return null;
  const matching = outcomes.filter((outcome) =>
    outcome.meetsAssignmentIds.includes(assignment.assignmentId),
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
      draftKey={`learner-requirement-met:${assignment.assignmentId}`}
      submitLabel={`Record ${title} as met`}
      successLabel="Requirement met."
      renderResult={() => null}
      refresh={[refresh]}
      onSubmit={async (values) =>
        unwrap(
          await client.POST(
            '/api/v1/learner-requirement-assignments/{assignmentId}/transitions',
            {
              headers,
              params: { path: { assignmentId: assignment.assignmentId } },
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
