import {
  Button,
  DisclosureSection,
  Drawer,
  MultiSelect,
  Notice,
  Panel,
  RecordFacts,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import {
  adjustmentNames,
  adjustmentText,
  attentionReasons,
  byAttention,
  catchUpMessage,
  catchUpSteps,
  followUpKinds,
  learnerName,
  openWorkNames,
  useClassLearnerProgress,
  type Adjustment,
  type FollowUpKind,
  type LearnerProgress,
} from '../lib/class-follow-up.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { gradeNumber } from '../lib/grading.js';
import { useSdkQuery } from '../lib/query.js';
import { confirmLeave } from '../lib/unsaved-changes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CollectionState } from './collection-state.js';
import { formText, OperationForm } from './operation-form.js';
import { ReopenWork } from './reopen-work.js';

const followUpsPath =
  '/api/v1/classes/{classId}/learners/{classEnrollmentId}/follow-ups' as const;

const lookAgain = {
  name: 'checkOn',
  label: 'Look again on',
  type: 'date',
  description: 'Leave it empty when nothing is left to check.',
} as const;

/** What waits for a teacher in this class, first thing on the class page. */
export function ClassAtAGlance({ classId }: { classId: string }) {
  const progress = useClassLearnerProgress(classId, true);
  const learners = progress.data?.items ?? [];
  const toMark = learners.reduce((sum, item) => sum + item.toMarkCount, 0);
  const attention = byAttention(learners).filter(
    (item) => attentionReasons(item).length > 0,
  );
  const more = progress.data?.complete === false ? ' or more' : '';
  const tab = (view: string) => `/teaching/classes/${classId}?view=${view}`;
  return (
    <Panel title="What needs you">
      <CollectionState
        query={{ ...progress, loading: progress.loading && !progress.data }}
        itemCount={learners.length}
        loadingLabel="Loading how your learners are doing."
        emptyLabel="No one is learning in this class yet"
        incompleteLabel="This counts the first learners of the class only."
      >
        <RecordList label="What needs you" presentation="plain">
          <RecordRow
            title={
              toMark
                ? `${toMark}${more} to mark`
                : 'Nothing is waiting to be marked'
            }
            href={tab('assignments')}
          />
          <RecordRow
            title={
              attention.length
                ? `${attention.length}${more} ${attention.length === 1 ? 'learner' : 'learners'} may need you`
                : 'Every learner is keeping up'
            }
            href={tab('follow-up')}
            detail={attention.slice(0, 5).map(learnerName).join(', ')}
          />
        </RecordList>
      </CollectionState>
    </Panel>
  );
}

/** Every learner of the class, whoever may need their teacher first. */
export function ClassFollowUp({ classId }: { classId: string }) {
  const progress = useClassLearnerProgress(classId, true);
  const [open, setOpen] = useState<string>();
  const learners = byAttention(progress.data?.items ?? []);
  const selected = learners.find((item) => item.classEnrollmentId === open);
  return (
    <Panel
      title="Follow up"
      description="Learners who fall behind come first. Late work, missed sessions and two weeks without activity bring a learner up."
    >
      <CollectionState
        query={{ ...progress, loading: progress.loading && !progress.data }}
        itemCount={learners.length}
        loadingLabel="Loading how your learners are doing."
        emptyLabel="No one is learning in this class yet"
        incompleteLabel="The class has more learners than are shown here."
      >
        <RecordList label="Learners" presentation="plain">
          {learners.map((learner) => {
            const reasons = attentionReasons(learner);
            const adjusted = adjustmentText(learner);
            return (
              <RecordRow
                key={learner.classEnrollmentId}
                title={learnerName(learner)}
                status={
                  reasons.length ? (
                    <StatusBadge tone="attention">{reasons[0]}</StatusBadge>
                  ) : (
                    <StatusBadge tone="success">Keeping up</StatusBadge>
                  )
                }
                detail={[
                  ...reasons.slice(1),
                  ...(learner.toMarkCount
                    ? [`${learner.toMarkCount} to mark`]
                    : []),
                  ...(adjusted ? [adjusted] : []),
                  ...(learner.checkOn && !learner.checkDue
                    ? [`Look again on ${formatDate(learner.checkOn)}`]
                    : []),
                ].join(' · ')}
                actions={
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Follow up with ${learnerName(learner)}`}
                    onClick={() => setOpen(learner.classEnrollmentId)}
                  >
                    Follow up
                  </Button>
                }
              />
            );
          })}
        </RecordList>
      </CollectionState>
      <Drawer
        title={selected ? learnerName(selected) : 'Learner'}
        open={Boolean(selected)}
        size="wide"
        onClose={() => confirmLeave(() => setOpen(undefined))}
      >
        {selected ? (
          <LearnerFollowUp
            key={selected.classEnrollmentId}
            classId={classId}
            learner={selected}
            refresh={progress.refetch}
          />
        ) : null}
      </Drawer>
    </Panel>
  );
}

function LearnerFollowUp({
  classId,
  learner,
  refresh,
}: {
  classId: string;
  learner: LearnerProgress;
  refresh: () => Promise<void>;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const { classEnrollmentId } = learner;
  const path = { classId, classEnrollmentId };
  const name = learnerName(learner);
  const history = useSdkQuery(
    `${scopeKey}:class-follow-ups:${classEnrollmentId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(followUpsPath, {
              headers,
              signal,
              params: {
                path,
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 2, signal },
      ),
  );
  const refreshAll = [refresh, history.refetch];
  const record = async (body: {
    kind: FollowUpKind;
    note: string;
    checkOn: unknown;
    idempotencyKey: string;
  }) => {
    const checkOn = formText(body.checkOn);
    return unwrap(
      await client.POST(followUpsPath, {
        headers,
        params: { path },
        body: {
          kind: body.kind,
          note: body.note,
          ...(checkOn ? { checkOn } : {}),
          idempotencyKey: body.idempotencyKey,
        },
      }),
    );
  };
  const steps = catchUpSteps(learner);
  return (
    <Stack>
      <RecordFacts
        columns={2}
        density="compact"
        items={[
          {
            label: 'Last active',
            value: learner.lastActiveAt
              ? formatDate(learner.lastActiveAt)
              : 'Nothing recorded yet',
          },
          ...(learner.activityCount !== null
            ? [
                {
                  label: 'Lesson activities finished',
                  value: `${learner.completedActivityCount ?? 0} of ${learner.activityCount}`,
                },
              ]
            : []),
          ...(learner.recordedSessions !== null
            ? [
                {
                  label: 'Sessions missed',
                  value: `${learner.missedSessions ?? 0} of ${learner.recordedSessions}`,
                },
              ]
            : []),
          ...(learner.gradePercentage !== null
            ? [
                {
                  label: 'Grade so far',
                  value: `${gradeNumber(learner.gradePercentage)}%${learner.gradeLabel ? ` · ${learner.gradeLabel}` : ''}`,
                },
              ]
            : []),
        ]}
      />
      {learner.activityCount === null || learner.recordedSessions === null ? (
        <Notice tone="info">
          Some of this learner’s records are not shared with you, so this may
          not be all there is.
        </Notice>
      ) : null}

      {steps.length ? (
        <DisclosureSection
          title="A way to catch up"
          headingLevel="h3"
          defaultOpen
        >
          <ol>
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </DisclosureSection>
      ) : null}

      {learner.openWork.length ? (
        <DisclosureSection
          title="Work to hand in"
          description={
            learner.openCount > learner.openWork.length
              ? `The first ${learner.openWork.length} of ${learner.openCount}.`
              : 'The next two weeks, and everything late.'
          }
          headingLevel="h3"
          defaultOpen={learner.overdueCount > 0}
        >
          <RecordList label="Work to hand in" presentation="plain">
            {learner.openWork.map((work) => {
              const status = openWorkNames[work.need];
              return (
                <RecordRow
                  key={work.assignmentId}
                  title={work.title}
                  detail={work.dueAt ? `Due ${formatDateTime(work.dueAt)}` : ''}
                  status={
                    status ? (
                      <StatusBadge tone="attention">{status}</StatusBadge>
                    ) : undefined
                  }
                >
                  {work.evaluationId ? (
                    <ReopenWork
                      classId={classId}
                      evaluationId={work.evaluationId}
                      learner={name}
                      ahead={!work.overdue}
                      refresh={refresh}
                    />
                  ) : null}
                </RecordRow>
              );
            })}
          </RecordList>
        </DisclosureSection>
      ) : null}

      <DisclosureSection
        title="Send a message"
        description="A private message to this learner. That you sent it is also written down below."
        headingLevel="h3"
      >
        <OperationForm
          compact
          draftKey={`message:${classEnrollmentId}`}
          fields={[
            {
              name: 'subject',
              label: 'Subject',
              required: true,
              initialValue: 'How the class is going',
            },
            {
              name: 'body',
              label: 'Message',
              type: 'textarea',
              required: true,
              initialValue: catchUpMessage(learner),
            },
            lookAgain,
          ]}
          submitLabel="Send message"
          successLabel={`Your message was sent to ${name}.`}
          refresh={refreshAll}
          onSubmit={async (values) => {
            const sent = unwrap(
              await client.POST('/api/v1/classes/{classId}/private-threads', {
                headers,
                params: { path: { classId } },
                body: {
                  recipientId: learner.personId,
                  subject: formText(values.subject),
                  body: formText(values.body),
                  idempotencyKey: values.idempotencyKey,
                },
              }),
            );
            await record({
              kind: 'message',
              note: `Sent a message: ${formText(values.subject)}`,
              checkOn: values.checkOn,
              idempotencyKey: values.idempotencyKey,
            });
            return sent;
          }}
        />
        <Link to={`/teaching/classes/${classId}?view=messages`}>
          Open the class messages
        </Link>
      </DisclosureSection>

      <DisclosureSection
        title="Write down what you did"
        description="Every teacher of this class can read it. The learner cannot."
        headingLevel="h3"
      >
        <OperationForm
          compact
          draftKey={`note:${classEnrollmentId}`}
          fields={[
            {
              name: 'kind',
              label: 'How',
              type: 'select',
              required: true,
              initialValue: 'conversation',
              options: Object.entries(followUpKinds).map(([value, label]) => ({
                value,
                label,
              })),
            },
            {
              name: 'note',
              label: 'What you agreed',
              type: 'textarea',
              required: true,
              description:
                'Leave out health, family and other private matters.',
              validate: (value) =>
                formText(value).trim().length > 2000
                  ? 'Use 2,000 characters or fewer.'
                  : undefined,
            },
            lookAgain,
          ]}
          submitLabel="Save"
          successLabel="Saved."
          refresh={refreshAll}
          onSubmit={(values) =>
            record({
              kind: formText(values.kind) as FollowUpKind,
              note: formText(values.note).trim(),
              checkOn: values.checkOn,
              idempotencyKey: values.idempotencyKey,
            })
          }
        />
      </DisclosureSection>

      <DisclosureSection
        title="What to do differently"
        description={
          adjustmentText(learner) || 'Extra days for assignments and more.'
        }
        headingLevel="h3"
      >
        <OperationForm
          compact
          draftKey={`adjustment:${classEnrollmentId}:${learner.adjustmentRevision}`}
          fields={[
            {
              name: 'extraDays',
              label: 'Extra days for every assignment',
              type: 'number',
              required: true,
              initialValue: learner.extraDays,
              description:
                'Counts for assignments that are still open and new ones. The learner sees the new date with each assignment. Dates already given stay when you choose fewer days.',
              validate: (value) => {
                const days = Number(value);
                return Number.isInteger(days) && days >= 0 && days <= 60
                  ? undefined
                  : 'Choose between 0 and 60 days.';
              },
            },
            {
              name: 'adjustments',
              label: 'Also',
              initialValue: learner.adjustments.map((value) => ({ value })),
              description:
                'Say what to do, never why. Every teacher of this class sees it.',
              renderControl: ({ id, value, onChange, disabled }) => (
                <MultiSelect
                  id={id}
                  options={Object.entries(adjustmentNames).map(
                    ([name_, label]) => ({ value: name_, label }),
                  )}
                  value={chosen(value)}
                  onValueChange={(next) =>
                    onChange(next.map((item) => ({ value: item })))
                  }
                  disabled={disabled}
                />
              ),
            },
          ]}
          submitLabel="Save changes"
          successLabel="Saved."
          refresh={[refresh]}
          onSubmit={async (values) =>
            unwrap(
              await client.PUT(
                '/api/v1/classes/{classId}/learners/{classEnrollmentId}/adjustments',
                {
                  headers,
                  params: { path },
                  body: {
                    expectedRevision: learner.adjustmentRevision,
                    extraDays: Number(values.extraDays),
                    adjustments: chosen(values.adjustments) as Adjustment[],
                  },
                },
              ),
            )
          }
        />
      </DisclosureSection>

      <Panel title="Follow-ups so far">
        <CollectionState
          query={{ ...history, loading: history.loading && !history.data }}
          itemCount={history.data?.items.length ?? 0}
          loadingLabel="Loading follow-ups."
          emptyLabel="Nothing written down yet"
          incompleteLabel="Older follow-ups are not shown here."
        >
          <RecordList label="Follow-ups so far" presentation="plain">
            {history.data?.items.map((item) => (
              <RecordRow
                key={item.id}
                title={followUpKinds[item.kind]}
                detail={`${formatDateTime(item.createdAt)} · ${item.authorName}${
                  item.checkOn && !item.closedAt
                    ? ` · Look again on ${formatDate(item.checkOn)}`
                    : ''
                }`}
              >
                <p>{item.note}</p>
              </RecordRow>
            ))}
          </RecordList>
        </CollectionState>
      </Panel>
    </Stack>
  );
}

const chosen = (value: unknown): string[] =>
  Array.isArray(value)
    ? (value as { value: string }[]).map((item) => item.value)
    : [];
