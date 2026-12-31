import { Stack } from '@becomuna/brentwood';
import { useSearchParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { enrollmentQueuePath } from '../lib/enrollment-queues.js';
import { formatDateTime } from '../lib/format.js';
import {
  courseChangeNextStep,
  decisionLabels,
  requestStatus,
  transferStatus,
} from '../lib/request-status.js';
import { RequestSummary } from './request-summary.js';
import { useSdkQuery } from '../lib/query.js';
import { healthSummary } from '../lib/school-operations.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { recordKindLabel } from './credential-release-list.js';
import { RecordFileButton } from './record-file-button.js';
import { OperationForm, formText } from './operation-form.js';
import { RequestScope } from './request-scope.js';
import { RecordAction, RecordList } from './school-operations.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';

const changeKinds: Record<string, string> = {
  add: 'Add',
  drop: 'Drop',
  withdraw: 'Withdraw from',
};
const creditModes = [
  { value: 'credit', label: 'For credit' },
  { value: 'noncredit', label: 'Not for credit' },
  { value: 'audit', label: 'Audit' },
];

/** The request a Work queue item names, and the list narrowed to it. */
function useRequested<T extends { id: string }>(
  items: readonly T[] | undefined,
) {
  const [params] = useSearchParams();
  const requested = params.get('request');
  return {
    requested,
    shown: requested ? items?.filter((item) => item.id === requested) : items,
  };
}

export function CourseChangeReviewPanel({
  operationId,
}: {
  operationId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const requests = useSdkQuery(
    `${scopeKey}:course-changes:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/course-change-requests', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      ),
  );
  const { requested, shown } = useRequested(requests.data?.items);
  return (
    <RequestScope
      requested={requested}
      ready={Boolean(requests.data)}
      found={Boolean(shown?.length)}
      allHref={enrollmentQueuePath('course-changes')}
      allLabel="Show all class changes"
    >
      <RecordList
        query={requests}
        items={shown}
        empty={requested ? '' : 'No course-change requests.'}
      >
        {(item) => (
          <Stack key={item.id}>
            <p>
              {item.givenName} {item.familyName}:{' '}
              {changeKinds[item.kind] ?? item.kind} {item.classTitle}
            </p>
            <RequestSummary
              status={requestStatus(item.state)}
              askedAt={item.createdAt}
              next={courseChangeNextStep(item)}
            />
            {item.state === 'open' &&
            ['approved', 'not_required'].includes(item.guardianState) ? (
              <OperationForm
                compact
                fields={[
                  {
                    name: 'decision',
                    label: 'Decision',
                    required: true,
                    type: 'select' as const,
                    options: [
                      { value: 'approved', label: decisionLabels.approve },
                      { value: 'declined', label: decisionLabels.decline },
                    ],
                  },
                  ...(item.kind === 'add'
                    ? [
                        {
                          name: 'creditMode' as const,
                          label: 'Credit',
                          description:
                            'For credit needs an accepted admission offer.',
                          required: true,
                          type: 'select' as const,
                          options: creditModes,
                        },
                      ]
                    : []),
                  { name: 'reason', label: 'Reason' },
                ]}
                submitLabel="Record decision"
                successLabel="Decision recorded."
                refresh={[requests.refetch]}
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/course-change-requests/{requestId}/decision',
                      {
                        headers,
                        params: { path: { requestId: item.id } },
                        body: {
                          decision: formText(values['decision']) as
                            'approved' | 'declined',
                          reason: formText(values['reason']).trim() || null,
                          ...(item.kind === 'add'
                            ? {
                                creditMode: formText(values['creditMode']) as
                                  'credit' | 'noncredit' | 'audit',
                              }
                            : {}),
                          idempotencyKey: String(values.idempotencyKey),
                        },
                      },
                    ),
                  )
                }
              />
            ) : null}
          </Stack>
        )}
      </RecordList>
    </RequestScope>
  );
}

export function RecordsTransferPanel({
  operationId,
  learnerId,
}: {
  operationId: string;
  learnerId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const transfers = useSdkQuery(
    `${scopeKey}:records-transfers:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/records-transfer-requests', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      ),
  );
  const { requested, shown } = useRequested(
    transfers.data?.items.filter((item) => item.learnerId === learnerId),
  );
  return (
    <RequestScope
      requested={requested}
      ready={Boolean(transfers.data)}
      found={Boolean(shown?.length)}
      allHref={`/registrar?learnerId=${encodeURIComponent(learnerId)}`}
      allLabel="Show all transfers for this student"
    >
      <RecordList
        query={transfers}
        items={shown}
        empty={requested ? '' : 'No records-transfer requests.'}
      >
        {(item) => (
          <Stack key={item.id}>
            <p>
              {item.givenName} {item.familyName} to {item.destinationName}
              {item.destinationEmail ? `, ${item.destinationEmail}` : ''}
            </p>
            <RequestSummary
              status={transferStatus(item.state)}
              askedAt={item.createdAt}
              next={transferStatus(item.state).next}
            />
            {!['open', 'handoff'].includes(item.state) ? null : item.transcripts
                .length ? (
              <OperationForm
                compact
                fields={[
                  {
                    name: 'transcriptId',
                    label: 'Issued transcript',
                    required: true,
                    type: 'select',
                    options: item.transcripts.map((transcript) => ({
                      value: transcript.id,
                      label: `Issued ${formatDateTime(transcript.issuedAt)}`,
                    })),
                  },
                  {
                    name: 'deliveryMethod',
                    label: 'Delivery method',
                    required: true,
                  },
                  {
                    name: 'receipt',
                    label: 'Receipt reference',
                    required: true,
                  },
                ]}
                submitLabel="Record handoff"
                successLabel="Records handoff recorded."
                refresh={[transfers.refetch]}
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/records-transfer-requests/{requestId}/handoff',
                      {
                        headers,
                        params: { path: { requestId: item.id } },
                        body: {
                          transcriptId: formText(values['transcriptId']),
                          deliveryMethod: formText(
                            values['deliveryMethod'],
                          ).trim(),
                          receipt: formText(values['receipt']).trim(),
                        },
                      },
                    ),
                  )
                }
              />
            ) : (
              <p>
                Issue a transcript for this learner before recording the
                handoff.
              </p>
            )}
          </Stack>
        )}
      </RecordList>
    </RequestScope>
  );
}

export function CredentialReleasePanel({
  operationId,
  learnerId,
}: {
  operationId: string;
  learnerId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const query = { headers, params: { query: { operationId } } };
  const releases = useSdkQuery(
    `${scopeKey}:credential-releases:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/credential-releases', { ...query, signal }),
      ),
  );
  const records = useSdkQuery(
    `${scopeKey}:releasable-records:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/releasable-records', { ...query, signal }),
      ),
  );
  // Each record names its learner among the people it can be released to.
  const own = (records.data?.items ?? []).filter((record) =>
    record.recipients.some(
      (recipient) =>
        recipient.purpose === 'learner' && recipient.personId === learnerId,
    ),
  );
  const issuances = new Set(own.map((record) => record.issuanceId));
  const choices = own.flatMap((record) =>
    record.recipients.map((recipient) => ({
      value: `${record.issuanceId}:${recipient.personId}:${recipient.purpose}`,
      label: `${recordKindLabel(record.kind)}, ${formatDateTime(record.issuedAt)}, to ${recipient.name} (${recipient.purpose})`,
    })),
  );
  return (
    <Stack>
      <RecordList
        query={records}
        items={choices.length ? [choices] : []}
        empty="No current issued record can be released."
      >
        {(options) => (
          <OperationForm
            key="authorize"
            fields={[
              {
                name: 'record',
                label: 'Issued record and recipient',
                required: true,
                type: 'select',
                options,
              },
              {
                name: 'expiresAt',
                label: 'Available until',
                description: 'At most 30 days from now.',
                required: true,
                type: 'datetime-local',
              },
            ]}
            submitLabel="Authorize release"
            successLabel="Credential release authorized."
            refresh={[releases.refetch]}
            onSubmit={async (values) => {
              const [issuanceId = '', recipientId = '', purpose] = formText(
                values['record'],
              ).split(':');
              return unwrap(
                await client.POST('/api/v1/credential-releases', {
                  headers,
                  body: {
                    issuanceId,
                    recipientId,
                    purpose: purpose as 'learner' | 'guardian',
                    expiresAt: localDateTimeInstant(
                      formText(values['expiresAt']),
                    ),
                    idempotencyKey: String(values.idempotencyKey),
                  },
                }),
              );
            }}
          />
        )}
      </RecordList>
      <RecordList
        query={releases}
        items={releases.data?.items.filter((item) =>
          issuances.has(item.issuanceId),
        )}
        empty="No records released."
      >
        {(item) => (
          <Stack key={item.id}>
            <p>
              {recordKindLabel(item.kind)} for {item.learnerName} to{' '}
              {item.recipientName} ({item.state})
            </p>
            {item.state === 'authorized' ? (
              <RecordAction
                label={`Revoke release to ${item.recipientName}`}
                accepted="Release revoked."
                secondary
                refresh={[releases.refetch]}
                run={async () =>
                  unwrap(
                    await client.POST(
                      '/api/v1/credential-releases/{releaseId}/revocation',
                      {
                        headers,
                        params: { path: { releaseId: item.id } },
                        body: {},
                      },
                    ),
                  )
                }
              />
            ) : null}
            <ReleaseAccess releaseId={item.id} />
          </Stack>
        )}
      </RecordList>
    </Stack>
  );
}

function ReleaseAccess({ releaseId }: { releaseId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const access = useSdkQuery(
    `${scopeKey}:credential-access:${releaseId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/credential-releases/{releaseId}/access', {
          headers,
          signal,
          params: { path: { releaseId } },
        }),
      ),
  );
  return (
    <RecordList query={access} items={access.data?.items} empty="Not opened.">
      {(item) => (
        <p key={item.id}>
          {item.action === 'downloaded' ? 'Opened' : 'Revoked'} by{' '}
          {item.actorName}
          {item.createdAt ? `, ${formatDateTime(item.createdAt)}` : ''}
        </p>
      )}
    </RecordList>
  );
}

export function HealthReviewPanel({ operationId }: { operationId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const updates = useSdkQuery(
    `${scopeKey}:health-updates:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/guardian-health-updates', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      ),
  );
  const { requested, shown } = useRequested(updates.data?.items);
  return (
    <RequestScope
      requested={requested}
      ready={Boolean(updates.data)}
      found={Boolean(shown?.length)}
      allHref={enrollmentQueuePath('health')}
      allLabel="Show all health updates"
    >
      <RecordList
        query={updates}
        items={shown}
        empty={requested ? '' : 'No health updates to review.'}
      >
        {(item) => (
          <Stack key={item.id}>
            <p>
              {item.givenName} {item.familyName}: {healthSummary(item.details)}
            </p>
            <RequestSummary
              status={requestStatus(item.state)}
              askedAt={item.createdAt}
              reason={item.decisionNote}
            />
            {item.state === 'pending' ? (
              <OperationForm
                compact
                fields={[
                  {
                    name: 'decision',
                    label: 'Decision',
                    required: true,
                    type: 'select',
                    options: [
                      { value: 'accepted', label: 'Add to the health profile' },
                      { value: 'returned', label: decisionLabels.changes },
                    ],
                  },
                  { name: 'note', label: 'Note to the family' },
                ]}
                submitLabel="Record health review"
                successLabel="Health review recorded."
                refresh={[updates.refetch]}
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/guardian-health-updates/{updateId}/decision',
                      {
                        headers,
                        params: { path: { updateId: item.id } },
                        body: {
                          decision: formText(values['decision']) as
                            'accepted' | 'returned',
                          note: formText(values['note']).trim() || null,
                        },
                      },
                    ),
                  )
                }
              />
            ) : null}
          </Stack>
        )}
      </RecordList>
    </RequestScope>
  );
}

export function DiplomaPanel({
  operationId,
  studentRecordIds,
}: {
  operationId: string;
  studentRecordIds: readonly string[];
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const query = { headers, params: { query: { operationId } } };
  const diplomas = useSdkQuery(
    `${scopeKey}:diplomas:${operationId}`,
    async (signal) =>
      unwrap(await client.GET('/api/v1/diplomas', { ...query, signal })),
  );
  const candidates = useSdkQuery(
    `${scopeKey}:diploma-candidates:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/diploma-candidates', { ...query, signal }),
      ),
  );
  const refresh = [diplomas.refetch, candidates.refetch];
  const own = <T extends { studentRecordId: string }>(items?: readonly T[]) =>
    items?.filter((item) => studentRecordIds.includes(item.studentRecordId));
  const waiting = own(candidates.data?.items);
  return (
    <Stack>
      <RecordList
        query={candidates}
        items={waiting?.length ? [waiting] : undefined}
        empty="No approved graduation decision is waiting for a diploma."
      >
        {(graduates) => (
          <OperationForm
            key="issue"
            fields={[
              {
                name: 'decisionId',
                label: 'Approved graduate',
                required: true,
                type: 'select',
                options: graduates.map((item) => ({
                  value: item.decisionId,
                  label: `${item.studentName}, ${item.studentNumber}, approved ${formatDateTime(item.decidedAt)}`,
                })),
              },
            ]}
            submitLabel="Issue diploma"
            successLabel="Diploma issued."
            refresh={refresh}
            onSubmit={async (values) => {
              const graduate = graduates.find(
                (item) => item.decisionId === values['decisionId'],
              );
              if (!graduate) throw new Error('Choose an approved graduate.');
              return unwrap(
                await client.POST('/api/v1/diplomas', {
                  headers,
                  body: {
                    studentRecordId: graduate.studentRecordId,
                    decisionId: graduate.decisionId,
                    idempotencyKey: String(values.idempotencyKey),
                  },
                }),
              );
            }}
          />
        )}
      </RecordList>
      <RecordList
        query={diplomas}
        items={own(diplomas.data?.items)}
        empty="No diplomas issued."
      >
        {(item) => (
          <Stack key={item.id}>
            <p>
              {item.studentName}, {item.studentNumber}: {item.state}
              {item.issuedAt ? `, issued ${formatDateTime(item.issuedAt)}` : ''}
            </p>
            {item.state !== 'revoked' ? (
              <>
                <RecordFileButton
                  issuanceId={item.id}
                  label="Download diploma"
                />
                <OperationForm
                  compact
                  fields={[
                    {
                      name: 'reason',
                      label: 'Revocation reason',
                      required: true,
                    },
                  ]}
                  submitLabel="Revoke diploma"
                  submitTone="danger"
                  successLabel="Diploma revoked."
                  refresh={refresh}
                  onSubmit={async (values) =>
                    unwrap(
                      await client.POST(
                        '/api/v1/diplomas/{issuanceId}/revocation',
                        {
                          headers,
                          params: { path: { issuanceId: item.id } },
                          body: {
                            reason: formText(values['reason']).trim(),
                            idempotencyKey: String(values.idempotencyKey),
                          },
                        },
                      ),
                    )
                  }
                />
              </>
            ) : null}
          </Stack>
        )}
      </RecordList>
    </Stack>
  );
}

export function WebsiteInquiryPanel({ operationId }: { operationId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const inquiries = useSdkQuery(
    `${scopeKey}:website-inquiries:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/website-inquiries', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      ),
  );
  return (
    <RecordList
      query={inquiries}
      items={inquiries.data?.items}
      empty="No website inquiries."
    >
      {(item) => (
        <Stack key={item.id}>
          <p>
            {item.name}, {item.email}
            {item.submittedAt ? `, ${formatDateTime(item.submittedAt)}` : ''}
          </p>
          <p>{item.message}</p>
        </Stack>
      )}
    </RecordList>
  );
}
