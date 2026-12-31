import { DisclosureSection } from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import { openSteps, type PathwayStep } from '../../lib/program-pathway.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';
import { dateField } from '../school-operations.js';

/** When the learner means to take each requirement they still have. The
 * learner, whoever enrolls for them and staff change the same plan. */
export function EnrollmentPlan({
  enrollmentId,
  steps,
  refresh,
}: {
  enrollmentId: string;
  steps: readonly PathwayStep[];
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const open = openSteps(steps);
  if (!open.length) return null;
  return (
    <DisclosureSection
      title="Plan what comes next"
      description="Set a day for each requirement still to do. It is a plan, not a registration or a due date."
      headingLevel="h3"
    >
      <OperationForm
        key={open
          .map((step) => `${step.assignmentId}:${step.plannedOn ?? ''}`)
          .join()}
        fields={open.map((step) => ({
          ...dateField(step.assignmentId, step.title),
          initialValue: step.plannedOn ?? '',
          ...(step.waitingFor.length
            ? { description: `After ${step.waitingFor.join(', ')}` }
            : {}),
        }))}
        submitLabel="Save plan"
        successLabel="Plan saved."
        renderResult={() => null}
        refresh={[refresh]}
        onSubmit={async (values) =>
          unwrap(
            await client.PUT('/api/v1/enrollments/{enrollmentId}/plan', {
              headers,
              params: { path: { enrollmentId } },
              body: {
                steps: open.map((step) => ({
                  assignmentId: step.assignmentId,
                  plannedOn: formText(values[step.assignmentId]) || null,
                })),
              },
            }),
          )
        }
      />
    </DisclosureSection>
  );
}
