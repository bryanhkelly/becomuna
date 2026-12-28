import {
  Notice,
  Panel,
  QueryState,
  RecordFacts,
  Stack,
} from '@becomuna/brentwood';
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
} from '../lib/application-record-queries.js';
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
  return (
    <Panel
      title="Application details"
      description="What the school needs to know to consider this application."
    >
      <QueryState
        state={queryView(query, 'Loading application details.')}
        onRetry={() => void query.refetch()}
      >
        {query.data ? (
          <Stack>
            <Signature details={query.data} />
            {query.data.editable ? (
              <DetailsForm details={query.data} refresh={query.refetch} />
            ) : (
              <RecordFacts
                columns={2}
                items={applicationAnswers.map(({ name, label }) => ({
                  label,
                  value: query.data?.[name] ?? 'Not given',
                }))}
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
  refresh,
}: {
  details: ApplicationDetails;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const checklist = useApplicationChecklist(details.applicationId);
  const levels = checklist.data?.levels ?? [];
  return (
    <OperationForm<string>
      draftKey={`${details.applicationId}:${details.revision}:${levels.join()}`}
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
      submitLabel="Save details"
      successLabel="Details saved."
      refresh={[refresh, checklist.refetch]}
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
