import {
  Button,
  EmptyState,
  Inline,
  Notice,
  Panel,
  QueryState,
  RecordFacts,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import {
  labelKey,
  labelOptions,
  recommendationLabels,
  referenceStatus,
  relationshipLabels,
  type ApplicationReference,
} from '../lib/admission-questions.js';
import { unwrap } from '../lib/api.js';
import {
  useApplicationChecklist,
  useApplicationReferences,
} from '../lib/application-record-queries.js';
import { formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { OperationForm, formText } from './operation-form.js';

const referencePath =
  '/api/v1/applications/{applicationId}/references/{referenceId}' as const;

/** People asked to write about an applicant. The family sees who answered;
 * only enrollment staff read what they wrote. */
export function ApplicationReferences({
  applicationId,
  staff,
}: {
  applicationId: string;
  staff: boolean;
}) {
  const { client, headers } = useScopedSdk();
  const query = useApplicationReferences(applicationId);
  const checklist = useApplicationChecklist(applicationId);
  const command = useCommandConfirmation();
  const refresh = [query.refetch, checklist.refetch];
  const target = (referenceId: string) => ({
    headers,
    params: { path: { applicationId, referenceId } },
  });
  const data = query.data;
  // Most programs ask for none.
  if (data && !data.referencesRequired && !data.items.length) return null;
  return (
    <Panel
      title="References"
      description={
        staff
          ? 'People who know the applicant. Only enrollment staff read what they write.'
          : `This program asks for ${data?.referencesRequired ?? 'some'}. We email each person a private link. The school reads what they write; you see only whether they answered.`
      }
    >
      <QueryState
        state={queryView(query, 'Loading references.')}
        onRetry={() => void query.refetch()}
      >
        <Stack>
          <RecordList
            label="References"
            presentation="plain"
            empty={<EmptyState title="Nobody asked yet" kind="records" />}
          >
            {(data?.items ?? []).map((item) => (
              <RecordRow
                key={item.referenceId}
                title={item.name}
                context={`${relationshipLabels[item.relationship]}, ${item.email}`}
                detail={
                  item.respondedAt
                    ? `Answered ${formatDateTime(item.respondedAt)}`
                    : `Asked ${formatDateTime(item.requestedAt)}`
                }
                status={
                  <StatusBadge tone={referenceStatus(item).tone}>
                    {referenceStatus(item).label}
                  </StatusBadge>
                }
                actions={
                  item.state === 'requested' ? (
                    <Inline>
                      {item.mayRemind ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Send ${item.name} a reminder`}
                          onClick={() =>
                            command.open({
                              title: `Send ${item.name} a reminder?`,
                              description: 'They get the same link again.',
                              confirmLabel: 'Send reminder',
                              accepted: 'Reminder on its way.',
                              run: async () =>
                                unwrap(
                                  await client.POST(
                                    `${referencePath}/reminder`,
                                    target(item.referenceId),
                                  ),
                                ),
                              refresh,
                            })
                          }
                        >
                          Send reminder
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Take back the request to ${item.name}`}
                        onClick={() =>
                          command.open({
                            title: `Take back the request to ${item.name}?`,
                            description:
                              'Their link stops working. You can then ask someone else.',
                            confirmLabel: 'Take back request',
                            destructive: true,
                            accepted: 'Request taken back.',
                            run: async () =>
                              unwrap(
                                await client.POST(
                                  `${referencePath}/withdrawal`,
                                  target(item.referenceId),
                                ),
                              ),
                            refresh,
                          })
                        }
                      >
                        Take back
                      </Button>
                    </Inline>
                  ) : undefined
                }
              />
            ))}
          </RecordList>
          {command.element}
          {(data?.items ?? []).map((item) =>
            item.response ? (
              <Reply key={item.referenceId} response={item.response} />
            ) : null,
          )}
          {data?.mayRequest ? (
            <OperationForm
              compact
              draftKey={String(data.items.length)}
              fields={[
                {
                  name: 'name',
                  label: 'Their name',
                  required: true,
                  validate: (value) =>
                    formText(value).trim().length > 160
                      ? 'Use 160 characters or fewer.'
                      : undefined,
                },
                {
                  name: 'email',
                  label: 'Their email',
                  required: true,
                  placeholder: 'name@example.com',
                },
                {
                  name: 'relationship',
                  label: 'Who they are',
                  type: 'select',
                  options: labelOptions(relationshipLabels),
                  initialValue: 'pastor',
                },
              ]}
              submitLabel="Ask for a reference"
              successLabel="Email on its way."
              renderResult={() => null}
              refresh={refresh}
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/applications/{applicationId}/references',
                    {
                      headers,
                      params: { path: { applicationId } },
                      body: {
                        name: formText(values['name']).trim(),
                        email: formText(values['email']).trim(),
                        relationship:
                          labelKey(
                            relationshipLabels,
                            formText(values['relationship']),
                          ) ?? 'other',
                        idempotencyKey: values.idempotencyKey,
                      },
                    },
                  ),
                )
              }
            />
          ) : null}
        </Stack>
      </QueryState>
    </Panel>
  );
}

function Reply({
  response,
}: {
  response: NonNullable<ApplicationReference['response']>;
}) {
  return (
    <Notice
      tone={
        response.recommendation === 'no' ||
        response.recommendation === 'with_reservations'
          ? 'attention'
          : 'info'
      }
    >
      <RecordFacts
        columns={2}
        items={[
          { label: 'From', value: `${response.name}, ${response.role}` },
          { label: 'Has known the applicant', value: response.knownFor },
          {
            label: 'Recommends them',
            value: recommendationLabels[response.recommendation],
          },
          { label: 'In their words', value: response.statement },
        ]}
      />
    </Notice>
  );
}
