import {
  Notice,
  Panel,
  QueryState,
  RecordFacts,
  Stack,
} from '@becomuna/brentwood';
import {
  questionError,
  type ApplicationQuestion,
} from '../lib/admission-questions.js';
import { unwrap } from '../lib/api.js';
import {
  answerError,
  applicationAnswers,
  type ApplicationDetails,
  type ApplicationDetailsBody,
} from '../lib/application-record.js';
import {
  useApplicationChecklist,
  useApplicationDetails,
  useApplicationQuestions,
} from '../lib/application-record-queries.js';
import { useDeviceDraftKey } from '../lib/device-draft-key.js';
import { formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';

/** The answers in an application. They change only while it is a draft, and
 * a signature covers exactly the answers beside it. */
export function ApplicationDetailsPanel({
  applicationId,
}: {
  applicationId: string;
}) {
  const query = useApplicationDetails(applicationId);
  const questions = useApplicationQuestions(applicationId);
  return (
    <Panel
      title="Application details"
      description="What the school needs to know to consider this application."
    >
      <QueryState
        state={queryView(
          query.data && !questions.data ? questions : query,
          'Loading application details.',
        )}
        onRetry={() => {
          void query.refetch();
          void questions.refetch();
        }}
      >
        {query.data && questions.data ? (
          <Stack>
            <Signature details={query.data} />
            {query.data.editable ? (
              <DetailsForm
                details={query.data}
                questions={questions.data.filter((item) => item.asked)}
                refresh={[query.refetch, questions.refetch]}
              />
            ) : (
              <RecordFacts
                columns={2}
                items={[
                  ...applicationAnswers.map(({ name, label }) => ({
                    label,
                    value: query.data?.[name] ?? 'Not given',
                  })),
                  ...questions.data.map((item) => ({
                    label: item.prompt,
                    value: item.answer ?? 'Not given',
                  })),
                ]}
              />
            )}
          </Stack>
        ) : null}
      </QueryState>
    </Panel>
  );
}

function Signature({ details }: { details: ApplicationDetails }) {
  return details.signedName ? (
    <Notice tone="success">
      Signed by {details.signedName}, {formatDateTime(details.signedAt)}.{' '}
      {details.statement}
    </Notice>
  ) : (
    <Notice tone="attention">
      {details.editable && !details.maySign
        ? 'Not signed. You can fill in the details, and the applicant or their guardian signs.'
        : 'These details are not signed.'}
    </Notice>
  );
}

/** The program's grades, with an earlier answer kept as a choice. */
function levelOptions(levels: readonly string[], current: string | null) {
  return [
    { value: '', label: 'Choose a grade or level' },
    ...[
      ...levels,
      ...(current && !levels.includes(current) ? [current] : []),
    ].map((level) => ({ value: level, label: level })),
  ];
}

function DetailsForm({
  details,
  questions,
  refresh,
}: {
  details: ApplicationDetails;
  questions: readonly ApplicationQuestion[];
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const draftKey = useDeviceDraftKey('application-details');
  const checklist = useApplicationChecklist(details.applicationId);
  const levels = checklist.data?.levels ?? [];
  return (
    // The answers load apart from the details, so they are part of the key:
    // otherwise the form would keep the ones from before the last save.
    <OperationForm<string>
      draftKey={`${details.applicationId}:${details.revision}:${levels.join()}:${JSON.stringify(questions.map((item) => [item.questionId, item.answer]))}`}
      fields={[
        ...applicationAnswers.map((answer) => ({
          name: answer.name,
          label: answer.label,
          initialValue: details[answer.name] ?? '',
          ...('long' in answer ? { type: 'textarea' as const } : {}),
          ...(answer.name === 'yearLevel' && levels.length
            ? {
                type: 'select' as const,
                options: levelOptions(levels, details.yearLevel),
              }
            : {}),
          ...(answer.name === 'message'
            ? {
                description:
                  'Leave out health details. You can give those privately once enrolled.',
              }
            : {}),
          validate: (
            value: unknown,
            values: Readonly<Record<string, unknown>>,
          ) =>
            answerError(
              answer,
              formText(value),
              Boolean(formText(values['signedName']).trim()),
            ),
        })),
        ...questions.map((question) => ({
          name: question.questionId,
          label: question.prompt,
          initialValue: question.answer ?? '',
          ...(question.required ? {} : { description: 'Optional.' }),
          ...(question.kind === 'long' ? { type: 'textarea' as const } : {}),
          ...(question.kind === 'choice'
            ? {
                type: 'select' as const,
                options: [
                  { value: '', label: 'Choose one' },
                  ...question.options.map((option) => ({
                    value: option,
                    label: option,
                  })),
                ],
              }
            : {}),
          validate: (
            value: unknown,
            values: Readonly<Record<string, unknown>>,
          ) =>
            questionError(
              question,
              formText(value),
              Boolean(formText(values['signedName']).trim()),
            ),
        })),
        ...(details.maySign
          ? [
              {
                name: 'signedName',
                label: 'Your full name, as your signature',
                description: `${details.statement} Leave this empty to save without signing. Changing the details later removes the signature.`,
                initialValue: details.signedName ?? '',
                validate: (value: unknown) =>
                  formText(value).trim().length > 160
                    ? 'Use 160 characters or fewer.'
                    : undefined,
              },
            ]
          : []),
      ]}
      // Addresses, phone numbers, the school's own questions and the signature
      // are not kept: they can be private, and the device may be shared.
      recover={{
        key: draftKey(details.applicationId),
        fields: ['yearLevel', 'previousSchool', 'message'],
      }}
      submitLabel="Save details"
      successLabel="Details saved."
      refresh={[...refresh, checklist.refetch]}
      onSubmit={async (values) => {
        const answer = (name: string) => formText(values[name]).trim() || null;
        const body: ApplicationDetailsBody = {
          expectedRevision: details.revision,
          yearLevel: answer('yearLevel'),
          previousSchool: answer('previousSchool'),
          homeAddress: answer('homeAddress'),
          contactPhone: answer('contactPhone'),
          emergencyName: answer('emergencyName'),
          emergencyPhone: answer('emergencyPhone'),
          message: answer('message'),
          signedName: answer('signedName'),
          ...(questions.length
            ? {
                answers: questions.map(({ questionId }) => ({
                  questionId,
                  answer: answer(questionId),
                })),
              }
            : {}),
        };
        return unwrap(
          await client.PUT('/api/v1/applications/{applicationId}/details', {
            headers,
            params: { path: { applicationId: details.applicationId } },
            body,
          }),
        );
      }}
    />
  );
}
