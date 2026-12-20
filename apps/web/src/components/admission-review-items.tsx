import {
  DirectoryTable,
  EmptyState,
  Panel,
  Stack,
  StatusBadge,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import {
  useAdmissionReviewItems,
  type AdmissionReviewItem,
} from '../lib/admission-queries.js';
import {
  admissionStatus,
  canCancelReviewItem,
  reviewItemKind,
  staffReviewActions,
} from '../lib/admission-workflow.js';
import { formatDateTime } from '../lib/format.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { OperationForm, formText } from './operation-form.js';

const columns: DirectoryColumn<AdmissionReviewItem>[] = [
  { id: 'kind', title: 'Item', render: reviewItemKind },
  { id: 'body', title: 'Message', render: (item) => item.body },
  {
    id: 'state',
    title: 'Status',
    render: (item) => {
      const status = admissionStatus(item.state);
      return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
    },
  },
  {
    id: 'created',
    title: 'Recorded',
    render: (item) => formatDateTime(item.createdAt),
  },
  {
    id: 'satisfied',
    title: 'Answered',
    render: (item) =>
      item.itemKind === 'information_request'
        ? formatDateTime(item.satisfiedAt, { empty: 'Not answered' })
        : '—',
  },
];

const shortText = (value: unknown) =>
  formText(value).trim().length > 200
    ? 'Use 200 characters or fewer.'
    : undefined;

/**
 * Information requests and review notes on one application. Staff see every
 * item; applicants and their representatives see only shared items. A
 * request returns the application to the applicant as a draft, and
 * resubmitting it answers every open request.
 */
export function AdmissionReviewItems({
  applicationId,
  applicationState,
  staff,
  refresh,
}: {
  applicationId: string;
  applicationState: string;
  staff: boolean;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const items = useAdmissionReviewItems(applicationId);
  const command = useCommandConfirmation();
  const allowed = staffReviewActions(applicationState);
  const rows = items.data?.items ?? [];
  return (
    <Panel
      title={staff ? 'Review requests and notes' : 'Requests from the school'}
      description={
        staff
          ? 'Information requests go to the applicant; internal notes stay with registrars.'
          : 'Information the school asked for and notes it shared with you.'
      }
    >
      <Stack>
        <DirectoryTable
          label="Review requests and notes"
          caption="Recorded on this application."
          rows={items.error ? [] : rows}
          columns={columns}
          rowKey={(item) => item.itemId}
          rowLabel={reviewItemKind}
          {...(staff
            ? {
                rowActions: [
                  {
                    id: 'cancel',
                    label: 'Cancel request',
                    destructive: true,
                    allowed: canCancelReviewItem,
                    onClick: (row: AdmissionReviewItem) =>
                      command.open({
                        title: 'Cancel information request',
                        description:
                          'The applicant will no longer be asked for this information. The application stays in its current state.',
                        confirmLabel: 'Cancel request',
                        destructive: true,
                        accepted: 'Information request cancelled.',
                        run: async () =>
                          unwrap(
                            await client.POST(
                              '/api/v1/admission-application-review-items/{requestId}/cancellation',
                              {
                                headers,
                                params: { path: { requestId: row.itemId } },
                              },
                            ),
                          ),
                        refresh: [items.refetch, refresh],
                        children: <p>{row.body}</p>,
                      }),
                  },
                ],
              }
            : {})}
          loading={items.loading ? 'Loading review items.' : false}
          {...(items.error
            ? { error: 'Review items could not be loaded.' }
            : {})}
          onRetry={() => void items.refetch()}
          empty={
            <EmptyState
              title={staff ? 'No requests or notes' : 'Nothing requested'}
              description={
                staff
                  ? 'Requests and notes recorded during review appear here.'
                  : 'The school has not asked for more information.'
              }
            />
          }
        />
        {command.element}
        {staff && allowed.requestInformation ? (
          <OperationForm
            compact
            fields={[
              {
                name: 'message',
                label: 'Information needed',
                type: 'textarea',
                required: true,
                description:
                  'Sent to the applicant. The application returns to them as a draft until they resubmit.',
                validate: shortText,
              },
            ]}
            submitLabel="Request information"
            successLabel="Information requested. The application is back with the applicant."
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/applications/{applicationId}/information-requests',
                  {
                    headers,
                    params: { path: { applicationId } },
                    body: {
                      message: formText(values.message).trim(),
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              )
            }
            refresh={[items.refetch, refresh]}
          />
        ) : null}
        {staff && allowed.recordNote ? (
          <OperationForm
            compact
            fields={[
              {
                name: 'audience',
                label: 'Visible to',
                type: 'select',
                required: true,
                initialValue: 'registrar_internal',
                options: [
                  { value: 'registrar_internal', label: 'Registrars only' },
                  { value: 'applicant', label: 'Applicant and family' },
                ],
              },
              {
                name: 'body',
                label: 'Review note',
                type: 'textarea',
                required: true,
                validate: shortText,
              },
            ]}
            submitLabel="Record note"
            successLabel="Review note recorded."
            onSubmit={async (values) => {
              const audience = formText(values.audience);
              if (audience !== 'applicant' && audience !== 'registrar_internal')
                throw new Error('Choose who can see this note.');
              return unwrap(
                await client.POST(
                  '/api/v1/applications/{applicationId}/review-notes',
                  {
                    headers,
                    params: { path: { applicationId } },
                    body: {
                      audience,
                      body: formText(values.body).trim(),
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              );
            }}
            refresh={[items.refetch]}
          />
        ) : null}
      </Stack>
    </Panel>
  );
}
