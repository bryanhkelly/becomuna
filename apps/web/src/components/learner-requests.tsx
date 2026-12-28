import {
  Button,
  DisclosureSection,
  EmptyState,
  Notice,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useLearnerRequests } from '../lib/learner-request-queries.js';
import {
  isRecordField,
  recordFieldLabels,
  requestStates,
  requestSubject,
  requestTextError,
  type LearnerRequest,
} from '../lib/learner-requests.js';
import { queryView } from '../lib/page-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';
import { RecordAction } from './school-operations.js';

type RequestsQuery = ReturnType<typeof useLearnerRequests>;

/** Requests with their messages and answers, for whoever sent or answers them. */
function RequestList({
  query,
  items,
  empty,
}: {
  query: RequestsQuery;
  items: readonly LearnerRequest[];
  empty: string;
}) {
  const { client, headers } = useScopedSdk();
  const [answering, setAnswering] = useState('');
  const chosen = items.find(
    (item) => item.requestId === answering && item.mayAnswer,
  );
  return (
    <QueryState
      state={queryView(query, 'Loading requests.')}
      onRetry={() => void query.refetch()}
    >
      <Stack>
        <RecordList
          label="Requests"
          presentation="plain"
          empty={<EmptyState title={empty} />}
        >
          {items.map((item) => (
            <RecordRow
              key={item.requestId}
              title={`${requestSubject(item)}: ${item.learnerName}`}
              context={`${item.requestedBy}, ${formatDateTime(item.createdAt)}`}
              detail={
                item.reply
                  ? `${item.message} Answer: ${item.reply}`
                  : item.message
              }
              status={
                <StatusBadge tone={requestStates[item.state].tone}>
                  {requestStates[item.state].label}
                </StatusBadge>
              }
              actions={
                item.mayAnswer ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Answer ${item.requestedBy} about ${requestSubject(item)}`}
                    onClick={() => setAnswering(item.requestId)}
                  >
                    Answer
                  </Button>
                ) : item.mayWithdraw ? (
                  <RecordAction
                    label="Take back"
                    accepted="Request taken back."
                    secondary
                    refresh={[query.refetch]}
                    run={async () =>
                      unwrap(
                        await client.POST(
                          '/api/v1/learner-requests/{requestId}/withdrawal',
                          {
                            headers,
                            params: { path: { requestId: item.requestId } },
                          },
                        ),
                      )
                    }
                  />
                ) : undefined
              }
            />
          ))}
        </RecordList>
        {query.data && query.data.items.length >= 200 ? (
          <Notice tone="attention">More requests may exist.</Notice>
        ) : null}
        {chosen ? (
          <OperationForm
            compact
            draftKey={chosen.requestId}
            fields={[
              {
                name: 'outcome',
                label: `Answer about ${requestSubject(chosen)} for ${chosen.learnerName}`,
                description:
                  'This does not change anything by itself. Make the change first, then say so here.',
                required: true,
                type: 'select',
                options: [
                  { value: '', label: 'Choose an answer' },
                  { value: 'changed', label: 'I made a change' },
                  { value: 'unchanged', label: 'It stays as it is' },
                ],
              },
              {
                name: 'reply',
                label: 'What to tell them',
                required: true,
                type: 'textarea',
                validate: (value) => requestTextError(formText(value)),
              },
            ]}
            submitLabel="Send answer"
            successLabel="Answer sent."
            refresh={[query.refetch]}
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/learner-requests/{requestId}/answer',
                  {
                    headers,
                    params: { path: { requestId: chosen.requestId } },
                    body: {
                      outcome:
                        values['outcome'] === 'changed'
                          ? 'changed'
                          : 'unchanged',
                      reply: formText(values['reply']).trim(),
                    },
                  },
                ),
              )
            }
          />
        ) : null}
      </Stack>
    </QueryState>
  );
}

/** For staff: what learners and families asked of this class or school. */
export function StaffLearnerRequests(props: {
  classId?: string;
  operationId?: string;
}) {
  const query = useLearnerRequests(props);
  return (
    <RequestList
      query={query}
      items={query.data?.items ?? []}
      empty="No requests"
    />
  );
}

/** For a learner or guardian: ask the teacher to look at a grade again. */
export function GradeReviewRequests({
  classId,
  learnerId,
  items,
}: {
  classId: string;
  learnerId: string;
  /** Released work that a request can be about. */
  items: readonly { itemId: string; title: string }[];
}) {
  const { client, headers } = useScopedSdk();
  const [open, setOpen] = useState(false);
  const query = useLearnerRequests({ classId, learnerId });
  return (
    <DisclosureSection
      title="Ask about a grade"
      description="Ask the teacher to look at a grade again, and see the answer."
      headingLevel="h3"
      open={open}
      onOpenChange={setOpen}
    >
      {open ? (
        <Stack>
          <RequestList
            query={query}
            items={query.data?.items ?? []}
            empty="No questions about grades yet"
          />
          <OperationForm
            compact
            fields={[
              {
                name: 'itemId',
                label: 'Which grade',
                type: 'select',
                options: [
                  { value: '', label: 'The class grade' },
                  ...items.map((item) => ({
                    value: item.itemId,
                    label: item.title,
                  })),
                ],
              },
              {
                name: 'message',
                label: 'What should the teacher look at?',
                required: true,
                type: 'textarea',
                validate: (value) => requestTextError(formText(value)),
              },
            ]}
            submitLabel="Ask the teacher"
            successLabel="Sent to the teacher."
            refresh={[query.refetch]}
            onSubmit={async (values) => {
              const itemId = formText(values['itemId']);
              return unwrap(
                await client.POST(
                  '/api/v1/learners/{learnerId}/grade-review-requests',
                  {
                    headers,
                    params: { path: { learnerId } },
                    body: {
                      classId,
                      ...(itemId ? { itemId } : {}),
                      message: formText(values['message']).trim(),
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              );
            }}
          />
        </Stack>
      ) : null}
    </DisclosureSection>
  );
}

/** For a learner or guardian: ask a school to correct what it holds. */
export function RecordCorrectionRequests({ learnerId }: { learnerId: string }) {
  const { client, headers } = useScopedSdk();
  const query = useLearnerRequests({ learnerId });
  const schools = query.data?.schools ?? [];
  return (
    <Stack>
      <RequestList
        query={query}
        items={(query.data?.items ?? []).filter(
          (item) => item.kind === 'record_correction',
        )}
        empty="No corrections asked for yet"
      />
      {query.data && !schools.length ? (
        <p>
          No school holds a record you can ask about. If you think one should,
          contact the school.
        </p>
      ) : null}
      {schools.length ? (
        <OperationForm
          compact
          draftKey={schools.map((school) => school.operationId).join(':')}
          fields={[
            ...(schools.length > 1
              ? [
                  {
                    name: 'operationId',
                    label: 'School',
                    required: true,
                    type: 'select' as const,
                    options: [
                      { value: '', label: 'Choose a school' },
                      ...schools.map((school) => ({
                        value: school.operationId,
                        label: school.name,
                      })),
                    ],
                  },
                ]
              : []),
            {
              name: 'recordField',
              label: 'What is wrong',
              required: true,
              type: 'select',
              options: [
                { value: '', label: 'Choose a detail' },
                ...Object.entries(recordFieldLabels).map(([value, label]) => ({
                  value,
                  label,
                })),
              ],
            },
            {
              name: 'message',
              label: 'What should it say?',
              description: `Goes to the staff who keep enrollment records${schools.length === 1 && schools[0] ? ` at ${schools[0].name}` : ''}. Leave out health details.`,
              required: true,
              type: 'textarea',
              validate: (value) => requestTextError(formText(value)),
            },
          ]}
          submitLabel="Ask for a correction"
          successLabel="Sent to the school."
          refresh={[query.refetch]}
          onSubmit={async (values) => {
            const recordField = formText(values['recordField']);
            return unwrap(
              await client.POST(
                '/api/v1/learners/{learnerId}/record-correction-requests',
                {
                  headers,
                  params: { path: { learnerId } },
                  body: {
                    operationId:
                      formText(values['operationId']) ||
                      (schools[0]?.operationId ?? ''),
                    recordField: isRecordField(recordField)
                      ? recordField
                      : 'other',
                    message: formText(values['message']).trim(),
                    idempotencyKey: values.idempotencyKey,
                  },
                },
              ),
            );
          }}
        />
      ) : null}
    </Stack>
  );
}
