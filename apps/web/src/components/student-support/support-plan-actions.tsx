import { RecordList, RecordRow, StatusBadge } from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { localDateTimeInstant } from '../../lib/personal-calendar.js';
import {
  actionTransitions,
  supportStateLabel,
  supportStateTone,
  type ActionState,
} from '../../lib/student-support.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';
import type { SupportAction } from './support-queries.js';
import { SupportTransitionActions } from './support-transition-actions.js';

/**
 * A support plan's intervention actions: each with its due date, state and
 * next changes, and a form to add one while the plan is active.
 */
export function SupportPlanActions({
  operationId,
  planId,
  active,
  actions,
  refresh,
}: {
  operationId: string;
  planId: string;
  active: boolean;
  actions: readonly SupportAction[];
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  return (
    <>
      <RecordList
        label="Support actions"
        presentation="plain"
        empty="No actions are recorded for this plan yet."
      >
        {actions.map((action) => (
          <RecordRow
            key={action.actionId}
            title={action.description}
            detail={
              action.dueAt
                ? `Due ${formatDateTime(action.dueAt)}`
                : 'No due date'
            }
            status={
              <StatusBadge tone={supportStateTone(action.state)}>
                {supportStateLabel(action.state)}
              </StatusBadge>
            }
            actions={
              active ? (
                <SupportTransitionActions<ActionState>
                  transitions={actionTransitions(action.state)}
                  refresh={refresh}
                  run={async (next, idempotencyKey) =>
                    unwrap(
                      await client.POST(
                        '/api/v1/student-support-plans/{planId}/actions/{actionId}/transitions',
                        {
                          headers,
                          params: {
                            path: { planId, actionId: action.actionId },
                          },
                          body: {
                            operationId,
                            expectedState: action.state,
                            nextState: next,
                            idempotencyKey,
                          },
                        },
                      ),
                    )
                  }
                />
              ) : null
            }
          />
        ))}
      </RecordList>
      {active ? (
        <OperationForm
          draftKey={`support-action:${planId}`}
          compact
          fields={[
            {
              name: 'description',
              label: 'Action',
              type: 'textarea',
              required: true,
              description:
                'What will be done for the learner, such as a weekly check-in or tutoring session.',
            },
            { name: 'dueAt', label: 'Due (optional)', type: 'datetime-local' },
          ]}
          submitLabel="Add action"
          successLabel="Action added."
          refresh={refresh}
          renderResult={() => null}
          onSubmit={async (values) => {
            const due = formText(values['dueAt']).trim();
            return unwrap(
              await client.POST(
                '/api/v1/student-support-plans/{planId}/actions',
                {
                  headers,
                  params: { path: { planId } },
                  body: {
                    operationId,
                    description: formText(values['description']).trim(),
                    dueAt: due ? localDateTimeInstant(due) : null,
                    idempotencyKey: values.idempotencyKey,
                  },
                },
              ),
            );
          }}
        />
      ) : null}
    </>
  );
}
