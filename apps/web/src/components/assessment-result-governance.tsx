import { Notice, Panel, RecordFacts, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import { OperationForm, formText } from './operation-form.js';
import { loadedRecordField } from './record-selectors.js';
import { unwrap } from '../lib/api.js';
import { referenceError } from '../lib/assessment-authoring.js';
import {
  reviewReasonError,
  roleAssignmentOptions,
} from '../lib/assessment-governance.js';
import { reviewDecisionLabels } from '../lib/assessment-labels.js';
import { recordPath } from '../lib/record-routes.js';
import { useRoleAssignments } from '../lib/use-role-assignments.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

export type FinalizedResult = {
  resultId: string;
  label: string;
  points: string;
  maxPoints: string;
};

type Review = { reviewId: string; resultId: string; decision: string };

/**
 * Independent review of a finalized result, then adoption of an accepted,
 * assessed result into the Class gradebook. Release stays in the gradebook.
 */
export function AssessmentResultGovernance({
  results,
  organizationId,
  classId,
}: {
  results: readonly FinalizedResult[];
  organizationId: string | undefined;
  classId?: string | undefined;
}) {
  const { client, headers, session } = useScopedSdk();
  const roles = useRoleAssignments(organizationId, classId);
  const own = roleAssignmentOptions(roles.rows, session?.personId ?? '');
  const [review, setReview] = useState<Review>();
  const options = results.map((item) => ({
    value: item.resultId,
    label: `${item.label} · ${item.points} / ${item.maxPoints}`,
  }));
  const gradebook = classId
    ? [
        {
          href: recordPath({
            kind: 'class',
            classId,
            view: { as: 'teaching', tab: 'grades' },
          }),
          label: 'Open Class gradebook to release',
        },
      ]
    : [];
  return (
    <Panel
      title="Result governance"
      description="Review, gradebook adoption and release are separate commands."
    >
      <Stack>
        {roles.error ? <Notice tone="attention">{roles.error}</Notice> : null}
        <OperationForm
          draftKey={`assessment-review:${results.map((item) => item.resultId).join(',')}`}
          submitLabel="Record review decision"
          successLabel="Review decision recorded."
          fields={[
            options.length
              ? loadedRecordField(
                  {
                    name: 'resultId',
                    label: 'Finalized result',
                    required: true,
                  },
                  options,
                  'Finalize an attempt first.',
                )
              : {
                  name: 'resultId',
                  label: 'Finalized result reference',
                  required: true,
                  description:
                    'Results have no directory yet. Use the reference shown when the scorer finalized the attempt.',
                  validate: referenceError,
                },
            loadedRecordField(
              {
                name: 'roleAssignmentId',
                label: 'Reviewing as',
                required: true,
              },
              own,
              'You have no active role assignment to review under.',
            ),
            {
              name: 'decision',
              label: 'Decision',
              type: 'select',
              required: true,
              initialValue: 'accepted',
              options: Object.entries(reviewDecisionLabels).map(
                ([value, label]) => ({ value, label }),
              ),
            },
            {
              name: 'reason',
              label: 'Review reason',
              type: 'textarea',
              description: 'Required to return or reject the result.',
              validate: (value, values) =>
                reviewReasonError(values['decision'], value),
            },
          ]}
          onSubmit={async (values) => {
            const resultId = formText(values['resultId']).trim();
            const reason = formText(values['reason']).trim();
            const decision =
              values['decision'] === 'returned' ||
              values['decision'] === 'rejected'
                ? values['decision']
                : 'accepted';
            return unwrap(
              await client.POST(
                '/api/v1/assessment-results/{resultId}/reviews',
                {
                  headers,
                  params: { path: { resultId } },
                  body: {
                    roleAssignmentId: formText(values['roleAssignmentId']),
                    decision,
                    ...(reason ? { reason } : {}),
                    idempotencyKey: values.idempotencyKey,
                  },
                },
              ),
            );
          }}
          onSuccess={(receipt) => setReview(receipt)}
        />
        {review && review.decision !== 'accepted' ? (
          <Notice>
            {review.decision === 'returned'
              ? 'The result was returned for scoring. The scorer corrects scores and finalizes again.'
              : 'The result was rejected and will not be adopted.'}
          </Notice>
        ) : null}
        {review?.decision === 'accepted' ? (
          <OperationForm
            draftKey={`assessment-adopt:${review.reviewId}`}
            submitLabel="Adopt into gradebook"
            successLabel="Result adopted into the gradebook. It is not released to the learner until the grade revision is released."
            fields={[
              {
                name: 'expectedHead',
                label: 'Current gradebook revision',
                type: 'number',
                required: true,
                initialValue: 0,
                description:
                  'Use 0 when this learner has no earlier grade for the administration; otherwise the latest revision shown in the Class gradebook.',
              },
              {
                name: 'feedback',
                label: 'Feedback (optional)',
                type: 'textarea',
              },
            ]}
            onSubmit={async (values) => {
              const feedback = formText(values['feedback']).trim();
              return unwrap(
                await client.POST(
                  '/api/v1/assessment-results/{resultId}/adopt',
                  {
                    headers,
                    params: { path: { resultId: review.resultId } },
                    body: {
                      reviewId: review.reviewId,
                      expectedHead: Number(
                        formText(values['expectedHead']) || 0,
                      ),
                      ...(feedback ? { feedback } : {}),
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              );
            }}
            renderResult={(receipt) => (
              <RecordFacts
                columns={1}
                items={[
                  {
                    id: 'revision',
                    label: 'Grade revision',
                    value: String(receipt.revision),
                  },
                ]}
              />
            )}
            nextActions={() => gradebook}
          />
        ) : null}
      </Stack>
    </Panel>
  );
}
