import { DisclosureSection, Inline } from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import type { OutcomeOption } from '../../lib/learning-requirement-queries.js';
import type { AssignmentState } from '../../lib/learning-requirements.js';
import type { OperationField } from '../../lib/operation-draft.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';

/** The class outcome that meets a requirement: chosen when readable, else typed. */
export function outcomeField(
  outcomes: readonly OutcomeOption[],
  label = 'Class outcome',
): OperationField<'outcomeId'> {
  return outcomes.length
    ? {
        name: 'outcomeId',
        label,
        type: 'select',
        required: true,
        options: outcomes,
      }
    : {
        name: 'outcomeId',
        label: `${label} reference`,
        description:
          'No completed class outcome for this learner is readable here. Enter the outcome reference from the class completion record.',
        required: true,
      };
}

/**
 * Staff decisions on one assigned requirement. Meeting it needs a current
 * class outcome for the same learner; waiving or cancelling is a staff
 * decision the server records with its actor.
 */
export function AssignmentActions({
  assignmentId,
  state,
  title,
  outcomes,
  refresh,
}: {
  assignmentId: string;
  state: AssignmentState;
  title: string;
  outcomes: readonly OutcomeOption[];
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  if (state !== 'assigned') return null;
  const transition = async (
    nextState: 'satisfied' | 'waived' | 'cancelled',
    outcomeId?: string,
  ) =>
    unwrap(
      await client.POST(
        '/api/v1/learner-requirement-assignments/{assignmentId}/transitions',
        {
          headers,
          params: { path: { assignmentId } },
          body: {
            expectedState: state,
            nextState,
            ...(outcomeId ? { outcomeId } : {}),
          },
        },
      ),
    );
  return (
    <DisclosureSection
      title={`Change ${title}`}
      headingLevel="h4"
      collapsedSummary="Record it as met, waive it or cancel it"
    >
      <Inline>
        <OperationForm
          compact
          fields={[outcomeField(outcomes)]}
          draftKey={`requirement-met:${assignmentId}`}
          submitLabel={`Record ${title} as met`}
          successLabel="Requirement met."
          renderResult={() => null}
          refresh={[refresh]}
          onSubmit={(values) =>
            transition('satisfied', formText(values['outcomeId']).trim())
          }
        />
        <OperationForm
          compact
          fields={[]}
          draftKey={`requirement-waive:${assignmentId}`}
          submitLabel={`Waive ${title}`}
          successLabel="Requirement waived."
          renderResult={() => null}
          refresh={[refresh]}
          onSubmit={() => transition('waived')}
        />
        <OperationForm
          compact
          fields={[]}
          draftKey={`requirement-cancel:${assignmentId}`}
          submitTone="danger"
          submitLabel={`Cancel ${title}`}
          successLabel="Requirement cancelled for this learner."
          renderResult={() => null}
          refresh={[refresh]}
          onSubmit={() => transition('cancelled')}
        />
      </Inline>
    </DisclosureSection>
  );
}
