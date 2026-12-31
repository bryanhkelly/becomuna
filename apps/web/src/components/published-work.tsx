import { momentOfInput } from '../lib/calendar-time.js';
import {
  ActionDialog,
  Button,
  DisclosureSection,
  Notice,
  Panel,
  Stack,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import {
  removedWorkKey,
  refreshClassWork,
} from '../lib/class-grade-queries.js';
import { formatDateTime } from '../lib/format.js';
import { gradeNumber } from '../lib/grading.js';
import {
  editedInstant,
  localDateTimeInput,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import { useSdkQuery } from '../lib/query.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { CollectionState } from './collection-state.js';
import { MutationNotice } from './mutation-notice.js';
import {
  formText,
  OperationForm,
  type OperationField,
} from './operation-form.js';

type StaffAssignment =
  paths['/api/v1/classes/{classId}/staff-assignments']['get']['responses'][200]['content']['application/json']['items'][number];
const learnersPath =
  '/api/v1/classes/{classId}/assignments/{assignmentId}/learners-without';
const removalPath =
  '/api/v1/classes/{classId}/gradebook-items/{itemId}/removal';

const titleField = (title: string): OperationField => ({
  name: 'title',
  label: 'Title',
  required: true,
  initialValue: title,
  validate: (value) =>
    formText(value).trim().length > 200
      ? 'Use 200 characters or fewer.'
      : undefined,
});
const pointsField = (points: string): OperationField => ({
  name: 'maxPoints',
  label: 'Points possible',
  required: true,
  initialValue: gradeNumber(points),
  description:
    'Scores already given stay as they are and count against the new points.',
  validate: (value) =>
    /^\d+(\.\d{1,6})?$/.test(formText(value).trim()) && Number(value) > 0
      ? undefined
      : 'Enter a number above zero.',
});

/** Takes work out of the class. Everything recorded for it is kept. */
export function RemoveWork({
  classId,
  itemId,
  title,
}: {
  classId: string;
  itemId: string;
  title: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const confirmation = useBrentwoodConfirmation();
  const mutation = useSdkMutation<{ removed: boolean }>();
  async function remove() {
    if (
      !(await confirmation.ask(
        `Remove “${title}” from this class? Learners stop seeing it and it stops counting. What they handed in and their results are kept, and you can put it back.`,
      ))
    )
      return;
    await mutation.execute(
      async () =>
        unwrap(
          await client.PUT(removalPath, {
            headers,
            params: { path: { classId, itemId } },
            body: { removed: true },
          }),
        ),
      { intent: itemId, refresh: [() => refreshClassWork(scopeKey, classId)] },
    );
  }
  return (
    <div>
      <Button
        size="sm"
        type="button"
        variant="outline"
        disabled={mutation.pending}
        aria-label={`Remove from the class: ${title}`}
        onClick={() => void remove()}
      >
        Remove from the class
      </Button>
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
        accepted={undefined}
      />
      <ActionDialog {...confirmation.dialog} />
    </div>
  );
}

/** Work taken out of the class, which can be put back. */
export function RemovedWork({ classId }: { classId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const mutation = useSdkMutation<{ removed: boolean }>();
  const removed = useSdkQuery(removedWorkKey(scopeKey, classId), (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/classes/{classId}/removed-work', {
            headers,
            signal,
            params: {
              path: { classId },
              query: { limit: 50, ...(cursor ? { cursor } : {}) },
            },
          }),
        ),
      { maxPages: 4, signal },
    ),
  );
  const items = removed.data?.items ?? [];
  // Most classes never remove anything, so the panel appears only when needed.
  if (!removed.error && !items.length && !mutation.error) return null;
  return (
    <Panel
      title="Removed work"
      description="Learners do not see this work and it does not count. Put it back to use it again with its results."
    >
      <CollectionState
        query={removed}
        itemCount={items.length}
        loadingLabel="Loading removed work."
        emptyLabel="No removed work"
        incompleteLabel="More removed work may exist than is shown here."
      >
        <ul className="workspace-list">
          {items.map((item) => (
            <li key={item.id}>
              <strong>{item.title}</strong>
              <span>
                {item.recordedCount}{' '}
                {item.recordedCount === 1 ? 'result' : 'results'} kept · removed{' '}
                {formatDateTime(item.removedAt)}
              </span>
              <Button
                size="sm"
                type="button"
                variant="secondary"
                disabled={mutation.pending}
                aria-label={`Put back ${item.title}`}
                onClick={() =>
                  void mutation.execute(
                    async () =>
                      unwrap(
                        await client.PUT(removalPath, {
                          headers,
                          params: { path: { classId, itemId: item.id } },
                          body: { removed: false },
                        }),
                      ),
                    {
                      intent: item.id,
                      refresh: [() => refreshClassWork(scopeKey, classId)],
                    },
                  )
                }
              >
                Put back
              </Button>
            </li>
          ))}
        </ul>
      </CollectionState>
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
        accepted={undefined}
      />
    </Panel>
  );
}

/** Corrects the title, points or date of work done outside Becomuna. */
export function CorrectOfflineWork({
  classId,
  item,
}: {
  classId: string;
  item: {
    id: string;
    title: string;
    maxPoints: string;
    countsAt: string;
  };
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const expected = {
    title: item.title,
    maxPoints: item.maxPoints,
    countsAt: item.countsAt,
  };
  return (
    <DisclosureSection title="Change this work" headingLevel="h4">
      <OperationForm
        compact
        draftKey={JSON.stringify(expected)}
        fields={[
          titleField(item.title),
          pointsField(item.maxPoints),
          {
            name: 'countsAt',
            label: 'Due or held',
            type: 'datetime-local',
            required: true,
            initialValue: localDateTimeInput(item.countsAt),
            description: 'Decides which grade the work counts toward.',
          },
        ]}
        submitLabel="Save changes"
        renderResult={() => null}
        refresh={[() => refreshClassWork(scopeKey, classId)]}
        onSubmit={async (values) =>
          unwrap(
            await client.PUT(
              '/api/v1/classes/{classId}/gradebook-items/{itemId}',
              {
                headers,
                params: { path: { classId, itemId: item.id } },
                body: {
                  title: formText(values['title']).trim(),
                  maxPoints: formText(values['maxPoints']).trim(),
                  countsAt: editedInstant(
                    formText(values['countsAt']),
                    item.countsAt,
                  ),
                  expected,
                },
              },
            ),
          )
        }
      />
    </DisclosureSection>
  );
}

function GiveToLearner({
  classId,
  assignment,
}: {
  classId: string;
  assignment: StaffAssignment;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const params = { path: { classId, assignmentId: assignment.assignmentId } };
  const pastDue =
    assignment.dueAt !== null && Date.parse(assignment.dueAt) <= Date.now();
  const learners = useSdkQuery(
    `${scopeKey}:learners-without:${classId}:${assignment.assignmentId}:${String(assignment.revision)}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(learnersPath, {
              headers,
              signal,
              params: {
                ...params,
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  return (
    <CollectionState
      query={learners}
      itemCount={learners.data?.items.length ?? 0}
      loadingLabel="Checking who has this assignment."
      emptyLabel="Every learner you grade has this assignment"
      incompleteLabel="More learners may be without it than are shown here."
    >
      <OperationForm
        compact
        draftKey={(learners.data?.items ?? [])
          .map((learner) => learner.classEnrollmentId)
          .join()}
        fields={[
          {
            name: 'learner',
            label: 'Learner without this assignment',
            type: 'select',
            required: true,
            options: (learners.data?.items ?? []).map((learner) => ({
              value: learner.classEnrollmentId,
              label: `${learner.givenName} ${learner.familyName}`,
            })),
          },
          ...(pastDue
            ? ([
                {
                  name: 'submitBy',
                  label: 'Submit by',
                  type: 'datetime-local',
                  required: true,
                  description:
                    'This assignment is past its due date, so this learner needs a date of their own.',
                  validate: (value) =>
                    (momentOfInput(value)?.getTime() ?? 0) > Date.now()
                      ? undefined
                      : 'Choose a time that is still ahead.',
                },
                {
                  name: 'note',
                  label: 'Note to the learner',
                  type: 'textarea',
                },
              ] satisfies OperationField[])
            : []),
        ]}
        submitLabel="Give assignment"
        successLabel="Assignment given."
        renderResult={() => null}
        refresh={[learners.refetch, () => refreshClassWork(scopeKey, classId)]}
        onSubmit={async (values) => {
          const note = formText(values['note']).trim();
          return unwrap(
            await client.POST(
              '/api/v1/classes/{classId}/assignments/{assignmentId}/learners',
              {
                headers,
                params,
                body: {
                  classEnrollmentId: formText(values['learner']),
                  ...(pastDue
                    ? {
                        submitBy: localDateTimeInstant(
                          formText(values['submitBy']),
                        ),
                      }
                    : {}),
                  ...(note ? { note } : {}),
                  idempotencyKey: values.idempotencyKey,
                },
              },
            ),
          );
        }}
      />
    </CollectionState>
  );
}

/** Puts a published assignment right: its details, who has it, or removal. */
export function PublishedAssignmentEditor({
  classId,
  assignment,
  onClose,
}: {
  classId: string;
  assignment: StaffAssignment;
  onClose: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const { itemId, maxPoints } = assignment;
  return (
    <Panel
      title={`Change ${assignment.title}`}
      description="Learners see the change at once. What they handed in and their results stay."
    >
      <Stack>
        <p>
          {assignment.files.length
            ? 'Its files stay as they were when it was published.'
            : 'It was published without files.'}{' '}
          Files cannot be added or removed after publishing. To give learners
          another file, publish a new assignment.
        </p>
        {maxPoints === null ? (
          <Notice tone="attention">
            This assignment has no points to grade, so it cannot be changed
            here.
          </Notice>
        ) : (
          <OperationForm
            draftKey={String(assignment.revision)}
            fields={[
              titleField(assignment.title),
              {
                name: 'instructions',
                label: 'Instructions',
                type: 'textarea',
                required: true,
                wide: true,
                initialValue: assignment.instructions,
              },
              {
                name: 'dueAt',
                label: 'Due date and time',
                type: 'datetime-local',
                initialValue: assignment.dueAt
                  ? localDateTimeInput(assignment.dueAt)
                  : '',
                description:
                  'A later date reopens work that was marked missing. Leave it empty for no due date.',
                validate: (value) => {
                  const due = editedInstant(formText(value), assignment.dueAt);
                  return due === assignment.dueAt ||
                    due === null ||
                    Date.parse(due) > Date.now()
                    ? undefined
                    : 'Choose a time that is still ahead.';
                },
              },
              pointsField(maxPoints),
              {
                name: 'forEveryone',
                label: 'For the whole class',
                type: 'checkbox',
                initialValue: assignment.forEveryone,
                description:
                  'While it is open, learners without it receive it, and so do learners who join later.',
              },
            ]}
            submitLabel="Save changes"
            successLabel="Assignment changed."
            renderResult={() => null}
            refresh={[() => refreshClassWork(scopeKey, classId)]}
            onSubmit={async (values) =>
              unwrap(
                await client.PUT(
                  '/api/v1/classes/{classId}/assignments/{assignmentId}/correction',
                  {
                    headers,
                    params: {
                      path: { classId, assignmentId: assignment.assignmentId },
                    },
                    body: {
                      expectedRevision: assignment.revision,
                      title: formText(values['title']).trim(),
                      instructions: formText(values['instructions']),
                      dueAt: editedInstant(
                        formText(values['dueAt']),
                        assignment.dueAt,
                      ),
                      maxPoints: formText(values['maxPoints']).trim(),
                      forEveryone: values['forEveryone'] === true,
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              )
            }
          />
        )}
        <GiveToLearner classId={classId} assignment={assignment} />
        <div className="action-row">
          {itemId ? (
            <RemoveWork
              classId={classId}
              itemId={itemId}
              title={assignment.title}
            />
          ) : null}
          <Button size="sm" type="button" variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </Stack>
    </Panel>
  );
}
