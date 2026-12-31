import {
  ActionDialog,
  Button,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { OperationForm, formText } from './operation-form.js';
import { CollectionState } from './collection-state.js';
import { loadedRecordField } from './record-selectors.js';
import { ApiRequestError } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import {
  attemptLabel,
  isChangedSince,
  resultStepLabels,
  reviewReasonError,
  roleAssignmentOptions,
  stepsToFinish,
  type AssessmentResultStep,
  type ClassAssessmentResult,
} from '../lib/assessment-governance.js';
import { reviewDecisionLabels } from '../lib/assessment-labels.js';
import {
  classResultsKey,
  refreshClassGradebook,
  staffGradebookKey,
} from '../lib/class-grade-queries.js';
import { gradeNumber } from '../lib/grading.js';
import { invalidateSdkQuery, useSdkQuery } from '../lib/query.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import { useRoleAssignments } from '../lib/use-role-assignments.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const nameOf = (row: ClassAssessmentResult) =>
  `${row.givenName} ${row.familyName}`;

/** The points, or only the highest possible for someone who may not see them. */
const pointsOf = (row: ClassAssessmentResult) =>
  row.points === null
    ? `Out of ${gradeNumber(row.maxPoints)} points`
    : `${gradeNumber(row.points)} of ${gradeNumber(row.maxPoints)} points`;

function useClassResults(classId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(classResultsKey(scopeKey, classId), (signal) =>
    iterateCollection<ClassAssessmentResult>(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/classes/{classId}/assessment-results', {
            headers,
            signal,
            params: {
              path: { classId },
              query: { limit: 99, ...(cursor ? { cursor } : {}) },
            },
          }),
        ),
      { maxPages: 20, signal },
    ),
  );
}

/** Reads the newest result again when someone else changed it meanwhile. */
async function explained<T>(
  command: () => Promise<T>,
  reload: () => Promise<void>,
) {
  try {
    return await command();
  } catch (cause) {
    if (!isChangedSince(cause)) throw cause;
    await reload().catch(() => undefined);
    throw new Error(
      'Someone else changed this result. The list now shows the newest one. Check it before you go on.',
      { cause },
    );
  }
}

function ReviewResult({
  row,
  classId,
  organizationId,
  reload,
  onDone,
}: {
  row: ClassAssessmentResult;
  classId: string;
  organizationId: string | undefined;
  reload: () => Promise<void>;
  onDone: (message: string) => void;
}) {
  const { client, headers, session } = useScopedSdk();
  const roles = useRoleAssignments(organizationId, classId);
  const own = roleAssignmentOptions(roles.rows, session?.personId ?? '');
  return (
    <Panel
      title={`Review ${row.title}: ${nameOf(row)}`}
      description={`${pointsOf(row)}. A result you return goes back to its scorer with your reason.`}
      headingLevel="h3"
    >
      <Stack>
        {roles.error ? <Notice tone="attention">{roles.error}</Notice> : null}
        {roles.loading ? null : (
          <OperationForm
            draftKey={`assessment-review:${row.resultId}`}
            submitLabel="Save decision"
            fields={[
              {
                ...loadedRecordField(
                  {
                    name: 'roleAssignmentId',
                    label: 'Reviewing as',
                    required: true,
                  },
                  own,
                  'You have no active role to review with.',
                ),
                ...(own[0] ? { initialValue: own[0].value } : {}),
              },
              {
                name: 'decision',
                label: 'Decision',
                type: 'select',
                required: true,
                initialValue: row.step === 'review' ? 'accepted' : 'returned',
                options: Object.entries(reviewDecisionLabels).map(
                  ([value, label]) => ({ value, label }),
                ),
              },
              {
                name: 'reason',
                label: 'Reason',
                type: 'textarea',
                description: 'Needed to return or reject the result.',
                validate: (value, values) =>
                  reviewReasonError(values['decision'], value),
              },
            ]}
            onSubmit={async (values) => {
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
                    params: { path: { resultId: row.resultId } },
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
            onSuccess={async ({ decision }) => {
              await reload().catch(() => undefined);
              onDone(
                decision === 'returned'
                  ? `Returned. The scorer of ${nameOf(row)} corrects the scores and makes the result final again.`
                  : decision === 'rejected'
                    ? `Rejected. The result of ${nameOf(row)} does not go to the gradebook.`
                    : row.purpose === 'assessed'
                      ? `Accepted. Add the result of ${nameOf(row)} to the gradebook next.`
                      : `Accepted. ${nameOf(row)} can see the result.`,
              );
            }}
          />
        )}
      </Stack>
    </Panel>
  );
}

function AddResult({
  row,
  reviewId,
  classId,
  reload,
  onDone,
}: {
  row: ClassAssessmentResult;
  reviewId: string;
  classId: string;
  reload: () => Promise<void>;
  onDone: (message: string) => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  return (
    <Panel
      title={`Add to the gradebook: ${nameOf(row)}`}
      description={`${row.title}, ${pointsOf(row)}.${
        row.gradeRevision
          ? ' It takes the place of the grade that is there now.'
          : ''
      } The learner sees it when you release it.`}
      headingLevel="h3"
    >
      <OperationForm
        draftKey={`assessment-adopt:${row.resultId}`}
        submitLabel="Add to gradebook"
        fields={[
          {
            name: 'feedback',
            label: 'Feedback for the learner (optional)',
            type: 'textarea',
          },
        ]}
        onSubmit={(values) => {
          const feedback = formText(values['feedback']).trim();
          return explained(
            async () =>
              unwrap(
                await client.POST(
                  '/api/v1/assessment-results/{resultId}/adopt',
                  {
                    headers,
                    params: { path: { resultId: row.resultId } },
                    body: {
                      reviewId,
                      expectedHead: row.gradeRevision,
                      ...(feedback ? { feedback } : {}),
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              ),
            reload,
          );
        }}
        onSuccess={async () => {
          await Promise.allSettled([
            reload(),
            refreshClassGradebook(scopeKey, classId),
            invalidateSdkQuery(staffGradebookKey(scopeKey, classId)),
          ]);
          onDone(`Added. ${nameOf(row)} sees the grade when you release it.`);
        }}
      />
    </Panel>
  );
}

/**
 * The newest result of each scored attempt and what it needs next: a review, a
 * place in the gradebook, or a release. Nothing here depends on when, or by
 * whom, the step before it was done.
 */
export function AssessmentResultGovernance({
  classId,
  organizationId,
  steps = stepsToFinish,
}: {
  classId: string;
  organizationId: string | undefined;
  /** Shows only results at these steps, and nothing when there are none. */
  steps?: readonly AssessmentResultStep[];
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const results = useClassResults(classId);
  const [all, setAll] = useState(false);
  const [chosen, setChosen] = useState<{ id: string; to: 'review' | 'add' }>();
  const confirmation = useBrentwoodConfirmation();
  const released = useSdkMutation<{ revisionId: string }>();
  const [done, setDone] = useState<string>();
  const narrow = steps !== stepsToFinish;
  const rows = [...(results.data?.items ?? [])].sort(
    (a, b) =>
      stepsToFinish.indexOf(a.step) - stepsToFinish.indexOf(b.step) ||
      a.title.localeCompare(b.title) ||
      nameOf(a).localeCompare(nameOf(b)),
  );
  const shown = rows.filter((row) => all || steps.includes(row.step));
  const row = rows.find((item) => item.resultId === chosen?.id);
  // Someone who scores without teaching the class cannot read its results.
  if (
    results.error instanceof ApiRequestError &&
    results.error.body?.code === 'not_found'
  )
    return narrow ? null : (
      <Notice>
        A final result goes to a teacher of the class, who reviews it.
      </Notice>
    );
  if (
    narrow &&
    !done &&
    !shown.length &&
    results.error == null &&
    results.data?.complete !== false
  )
    return null;
  async function release(item: ClassAssessmentResult) {
    const revisionId = item.gradeRevisionId;
    if (
      !revisionId ||
      !(await confirmation.ask(
        `Release ${item.points === null ? 'the result' : pointsOf(item)} for ${item.title} to ${nameOf(item)} and their guardians?`,
      ))
    )
      return;
    setChosen(undefined);
    setDone(undefined);
    await released.execute(
      async () =>
        unwrap(
          await client.POST('/api/v1/grade-revisions/{revisionId}/release', {
            headers,
            params: { path: { revisionId } },
          }),
        ),
      {
        intent: revisionId,
        onAccepted: () => setDone(`Released to ${nameOf(item)}.`),
        refresh: [
          results.refetch,
          () => refreshClassGradebook(scopeKey, classId),
          () => invalidateSdkQuery(staffGradebookKey(scopeKey, classId)),
        ],
      },
    );
  }
  const choose = (id: string, to: 'review' | 'add') => {
    setDone(undefined);
    setChosen({ id, to });
  };
  const finish = (message: string) => {
    setChosen(undefined);
    setDone(message);
  };
  return (
    <Panel
      title={narrow ? 'Assessment results to finish' : 'Results'}
      description={
        narrow
          ? 'What each result needs before its learner sees it.'
          : 'Review each final result, add it to the gradebook, then release it to the learner.'
      }
      {...(!narrow && rows.length
        ? {
            actions: (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setAll((value) => !value)}
              >
                {all ? 'Show only open results' : `Show all ${rows.length}`}
              </Button>
            ),
          }
        : {})}
    >
      <Stack>
        {done ? (
          <Notice tone="success" announcement="polite">
            {done}
          </Notice>
        ) : null}
        <CollectionState
          query={results}
          itemCount={shown.length}
          loadingLabel="Loading results."
          emptyLabel="No results to finish"
          emptyDescription="A result appears here when its scorer makes it final."
          incompleteLabel="More results may exist than are shown here."
        >
          <RecordList label="Assessment results" presentation="plain">
            {shown.map((item) => (
              <RecordRow
                key={item.resultId}
                title={nameOf(item)}
                context={`${item.title} · ${pointsOf(item)} · ${attemptLabel(item.attemptId)}`}
                detail={[
                  resultStepLabels[item.step],
                  item.step === 'returned' && item.reviewReason,
                ]
                  .filter(Boolean)
                  .join(': ')}
                actions={
                  <>
                    {item.step === 'add' && item.reviewId ? (
                      <Button
                        type="button"
                        aria-label={`Add ${item.title} of ${nameOf(item)} to the gradebook`}
                        onClick={() => choose(item.resultId, 'add')}
                      >
                        Add to gradebook
                      </Button>
                    ) : null}
                    {item.step === 'release' ? (
                      <Button
                        type="button"
                        aria-label={`Release ${item.title} to ${nameOf(item)}`}
                        disabled={released.pending}
                        onClick={() => void release(item)}
                      >
                        Release
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant={item.step === 'review' ? 'default' : 'outline'}
                      aria-label={`${item.step === 'review' ? 'Review' : 'Change the decision on'} ${item.title} of ${nameOf(item)}`}
                      onClick={() => choose(item.resultId, 'review')}
                    >
                      {item.step === 'review' ? 'Review' : 'Change decision'}
                    </Button>
                  </>
                }
              />
            ))}
          </RecordList>
        </CollectionState>
        <MutationNotice
          error={released.error}
          refreshError={released.refreshError}
          accepted={undefined}
        />
        <ActionDialog {...confirmation.dialog} />
        {row && chosen?.to === 'review' ? (
          <ReviewResult
            key={row.resultId}
            row={row}
            classId={classId}
            organizationId={organizationId}
            reload={results.refetch}
            onDone={finish}
          />
        ) : null}
        {row?.reviewId && row.step === 'add' && chosen?.to === 'add' ? (
          <AddResult
            key={row.resultId}
            row={row}
            reviewId={row.reviewId}
            classId={classId}
            reload={results.refetch}
            onDone={finish}
          />
        ) : null}
      </Stack>
    </Panel>
  );
}
