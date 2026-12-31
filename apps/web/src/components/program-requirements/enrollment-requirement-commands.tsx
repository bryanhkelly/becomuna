import { Notice, Panel, Stack } from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import type { OutcomeOption } from '../../lib/learning-requirement-queries.js';
import {
  requirementTitle,
  type LearningRequirement,
} from '../../lib/learning-requirements.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';
import { outcomeField } from './assignment-actions.js';
import { localDateTimeInstant } from '../../lib/personal-calendar.js';

/**
 * Registrar commands for one program enrollment: provision every requirement
 * of the offering version, assign one with a due date, or apply a class
 * outcome to whatever it meets.
 */
export function EnrollmentRequirementCommands({
  enrollmentId,
  manages,
  unassigned,
  outcomes,
  refresh,
}: {
  enrollmentId: string;
  /** Enrollment managers provision and assign; gradebook staff only apply outcomes. */
  manages: boolean;
  /** Requirements of the version with no current assignment; undefined when unreadable. */
  unassigned: readonly LearningRequirement[] | undefined;
  outcomes: readonly OutcomeOption[];
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const path = { enrollmentId };
  return (
    <Panel
      title="Manage requirements"
      description="Provisioning adds every requirement of the program's offering version that this learner does not already have. Existing assignments are kept."
    >
      <Stack>
        {manages ? (
          <>
            <OperationForm
              compact
              fields={[]}
              draftKey={`requirement-provision:${enrollmentId}`}
              submitLabel="Provision program requirements"
              successLabel="Program requirements provisioned."
              renderResult={(result) => (
                <p>
                  {result.items.length === 1
                    ? '1 requirement is assigned.'
                    : `${result.items.length} requirements are assigned.`}
                </p>
              )}
              refresh={[refresh]}
              onSubmit={async () =>
                unwrap(
                  await client.POST(
                    '/api/v1/enrollments/{enrollmentId}/learning-requirement-provisions',
                    { headers, params: { path } },
                  ),
                )
              }
            />
            {unassigned === undefined ? (
              <Notice tone="info">
                The program&apos;s requirements are not readable in this
                workspace, so a single requirement cannot be chosen here.
              </Notice>
            ) : unassigned.length ? (
              <OperationForm
                compact
                fields={[
                  {
                    name: 'requirementId',
                    label: 'Requirement',
                    type: 'select',
                    required: true,
                    options: unassigned.map((item) => ({
                      value: item.requirementId,
                      label: requirementTitle(item),
                    })),
                  },
                  {
                    name: 'dueAt',
                    label: 'Due (optional)',
                    type: 'datetime-local',
                  },
                ]}
                draftKey={`requirement-assign:${enrollmentId}`}
                submitLabel="Assign requirement"
                successLabel="Requirement assigned."
                renderResult={() => null}
                refresh={[refresh]}
                onSubmit={async (values) => {
                  const due = formText(values['dueAt']);
                  return unwrap(
                    await client.POST(
                      '/api/v1/enrollments/{enrollmentId}/learner-requirement-assignments',
                      {
                        headers,
                        params: { path },
                        body: {
                          requirementId: formText(values['requirementId']),
                          ...(due ? { dueAt: localDateTimeInstant(due) } : {}),
                          idempotencyKey: formText(values.idempotencyKey),
                        },
                      },
                    ),
                  );
                }}
              />
            ) : (
              <Notice tone="info">
                Every requirement of this program is already assigned.
              </Notice>
            )}
          </>
        ) : null}
        <OperationForm
          compact
          fields={[outcomeField(outcomes, 'Apply class outcome')]}
          draftKey={`requirement-reconcile:${enrollmentId}`}
          submitLabel="Apply outcome to requirements"
          successLabel="Class outcome applied."
          renderResult={(result: { items: readonly unknown[] }) => (
            <p>
              {result.items.length
                ? `${result.items.length} ${result.items.length === 1 ? 'requirement is' : 'requirements are'} met by this outcome.`
                : 'This outcome does not meet any assigned requirement.'}
            </p>
          )}
          refresh={[refresh]}
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/class-outcomes/{outcomeId}/learner-requirement-reconciliations',
                {
                  headers,
                  params: {
                    path: { outcomeId: formText(values['outcomeId']).trim() },
                  },
                },
              ),
            )
          }
        />
      </Stack>
    </Panel>
  );
}
