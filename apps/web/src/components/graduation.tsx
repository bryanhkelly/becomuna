import {
  Notice,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useAcademicTranscripts } from '../lib/academic-record-queries.js';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import {
  formatGraduationRequirements,
  parseGraduationRequirements,
} from '../lib/graduation-requirements.js';
import {
  representedRecords,
  returnedSupersededTranscripts,
} from '../lib/learner-records.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { GradeAverage } from './grade-average.js';
import { OperationForm, formText } from './operation-form.js';
import { RecordFileButton } from './record-file-button.js';
import { RecordAction } from './school-operations.js';

const requirementsPath =
  '/api/v1/operations/{operationId}/graduation-requirements' as const;
const progressPath =
  '/api/v1/operations/{operationId}/academic-students/{studentRecordId}/graduation' as const;

/** What a program's students need to graduate, for staff who issue records. */
export function GraduationRequirementsPanel({
  operationId,
}: {
  operationId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const params = { path: { operationId } };
  const query = useSdkQuery(
    `${scopeKey}:graduation-requirements:${operationId}`,
    async (signal) =>
      unwrap(await client.GET(requirementsPath, { headers, signal, params })),
  );
  const published = query.data?.items.find(
    (item) => item.state === 'published',
  );
  const current = formatGraduationRequirements(published?.requirements ?? []);
  return (
    <Panel
      title="Graduation requirements"
      description="What every student in this program needs before graduation can be approved."
    >
      <QueryState
        state={queryView(query, 'Loading requirements.')}
        onRetry={() => void query.refetch()}
      >
        <Stack>
          <p>
            {published
              ? `Version ${published.revision}, published ${formatDate(published.createdAt)}. Publishing again replaces it. Graduations already approved stay as they are.`
              : 'Nothing is published yet, so no student can be approved to graduate.'}
          </p>
          <OperationForm
            compact
            draftKey={published?.id ?? 'none'}
            fields={[
              {
                name: 'requirements',
                label: 'Requirements',
                description:
                  'One on each line. "English, 4" needs 4 credits in English. "Total credits, 24" counts every credit. A line without a number, such as "Service hours", is confirmed by staff.',
                type: 'textarea',
                required: true,
                initialValue: current,
                validate: (value) => {
                  const parsed = parseGraduationRequirements(formText(value));
                  return 'error' in parsed ? parsed.error : undefined;
                },
              },
            ]}
            submitLabel="Publish requirements"
            successLabel="Requirements published."
            refresh={[query.refetch]}
            onSubmit={async (values) => {
              const parsed = parseGraduationRequirements(
                formText(values['requirements']),
              );
              if ('error' in parsed) throw new Error(parsed.error);
              return unwrap(
                await client.POST(requirementsPath, {
                  headers,
                  params,
                  body: {
                    requirements: parsed.items,
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              );
            }}
          />
        </Stack>
      </QueryState>
    </Panel>
  );
}

/** One student against the published requirements. */
export function GraduationProgress({
  operationId,
  studentRecordId,
  canConfirm = false,
}: {
  operationId: string;
  studentRecordId: string;
  /** Staff who issue records may confirm what credits do not show. */
  canConfirm?: boolean;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const params = { path: { operationId, studentRecordId } };
  const query = useSdkQuery(
    `${scopeKey}:graduation:${operationId}:${studentRecordId}`,
    async (signal) =>
      unwrap(await client.GET(progressPath, { headers, signal, params })),
  );
  const items = query.data?.requirements ?? [];
  const met = items.filter((item) => item.met).length;
  const open = items.filter((item) => !item.met);
  return (
    <QueryState
      state={queryView(query, 'Loading graduation progress.')}
      onRetry={() => void query.refetch()}
    >
      {items.length === 0 ? (
        <p>This program has not published graduation requirements.</p>
      ) : (
        <Stack>
          <p>
            {met} of {items.length} requirements met.
          </p>
          <RecordList label="Graduation requirements" presentation="plain">
            {items.map((item) => (
              <RecordRow
                key={item.id}
                title={item.title}
                context={
                  item.creditsRequired
                    ? `${item.creditsEarned} of ${item.creditsRequired} credits`
                    : 'Confirmed by staff'
                }
                {...(item.confirmation
                  ? {
                      detail: `Confirmed ${formatDate(item.confirmation.confirmedAt)}: ${item.confirmation.note}`,
                    }
                  : {})}
                status={
                  <StatusBadge tone={item.met ? 'success' : 'neutral'}>
                    {item.met ? 'Met' : 'Not met yet'}
                  </StatusBadge>
                }
                {...(canConfirm && item.confirmation
                  ? {
                      actions: (
                        <RecordAction
                          key={item.confirmation.id}
                          secondary
                          label={`Take back ${item.title}`}
                          accepted="Confirmation taken back."
                          refresh={[query.refetch]}
                          run={async () =>
                            unwrap(
                              await client.POST(
                                '/api/v1/graduation-confirmations/{confirmationId}/withdrawal',
                                {
                                  headers,
                                  params: {
                                    path: {
                                      confirmationId:
                                        item.confirmation?.id ?? '',
                                    },
                                  },
                                  body: {},
                                },
                              ),
                            )
                          }
                        />
                      ),
                    }
                  : {})}
              />
            ))}
          </RecordList>
          {canConfirm && open.length ? (
            <OperationForm
              compact
              draftKey={open.map((item) => item.id).join()}
              fields={[
                {
                  name: 'requirementId',
                  label: 'Requirement',
                  required: true,
                  type: 'select',
                  options: open.map((item) => ({
                    value: item.id,
                    label: item.title,
                  })),
                },
                {
                  name: 'note',
                  label: 'How the student met it',
                  description:
                    'For example, credits from another school. The student and family can read this.',
                  required: true,
                },
              ]}
              submitLabel="Confirm requirement"
              successLabel="Requirement confirmed."
              refresh={[query.refetch]}
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(`${progressPath}/confirmations`, {
                    headers,
                    params,
                    body: {
                      requirementId: formText(values['requirementId']),
                      note: formText(values['note']).trim(),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  }),
                )
              }
            />
          ) : null}
          {canConfirm && !open.length ? (
            <Notice tone="success">
              Every requirement is met. Record the graduation decision under
              Graduation.
            </Notice>
          ) : null}
        </Stack>
      )}
    </QueryState>
  );
}

/** Each issued transcript as a file, newest first. */
export function TranscriptFiles({
  operationId,
  learnerId,
}: {
  operationId: string;
  learnerId: string;
}) {
  const transcripts = useAcademicTranscripts(operationId, 50, learnerId);
  const items = representedRecords(transcripts.data?.items ?? [], learnerId)
    .filter((item) => item.issuedAt)
    .sort((a, b) => (b.issuedAt ?? '').localeCompare(a.issuedAt ?? ''));
  const superseded = returnedSupersededTranscripts(items);
  return (
    <QueryState
      state={queryView(transcripts, 'Loading transcripts.')}
      onRetry={() => void transcripts.refetch()}
    >
      <Stack>
        {items.length ? null : <p>No transcripts issued yet.</p>}
        {items.map((item) => (
          <Stack key={item.id}>
            <p>
              Transcript issued {item.issuedAt ? formatDate(item.issuedAt) : ''}
              {superseded.has(item.id) ? '. A newer one replaces it.' : ''}
            </p>
            <RecordFileButton
              issuanceId={item.id}
              label="Download transcript"
            />
          </Stack>
        ))}
      </Stack>
    </QueryState>
  );
}

/** A learner's own progress and diplomas, or those of a guardian's child. */
export function LearnerGraduation({
  operationId,
  learnerId,
}: {
  operationId: string;
  learnerId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const records = useSdkQuery(
    `${scopeKey}:my-graduation:${operationId}:${learnerId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/operations/{operationId}/my-official-records',
          { headers, signal, params: { path: { operationId } } },
        ),
      ).items.find((item) => item.learnerId === learnerId) ?? null,
  );
  const student = records.data;
  return (
    <QueryState
      state={queryView(records, 'Loading graduation.')}
      onRetry={() => void records.refetch()}
    >
      <Stack>
        {student?.diplomas.map((item) => (
          <Stack key={item.id}>
            <p>
              Diploma issued {formatDate(item.issuedAt)}
              {item.state === 'revoked'
                ? '. The school has since withdrawn it.'
                : ''}
            </p>
            {item.state === 'issued' ? (
              <RecordFileButton issuanceId={item.id} label="Download diploma" />
            ) : null}
          </Stack>
        ))}
        {student ? (
          <>
            <GradeAverage
              operationId={operationId}
              studentRecordId={student.studentRecordId}
            />
            <GraduationProgress
              operationId={operationId}
              studentRecordId={student.studentRecordId}
            />
          </>
        ) : (
          <p>This school has not started an official record yet.</p>
        )}
      </Stack>
    </QueryState>
  );
}
