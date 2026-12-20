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
  useAdmissionOfferConditions,
  type AdmissionOfferCondition,
} from '../lib/admission-queries.js';
import {
  admissionStatus,
  conditionTransitionLabel,
  conditionTransitions,
  futureInstant,
  offerEditable,
  type ConditionState,
} from '../lib/admission-workflow.js';
import { formatDateTime } from '../lib/format.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { OperationForm, formText } from './operation-form.js';

const columns: DirectoryColumn<AdmissionOfferCondition>[] = [
  { id: 'condition', title: 'Condition', render: (item) => item.description },
  {
    id: 'due',
    title: 'Due',
    render: (item) => formatDateTime(item.dueAt, { empty: 'No due date' }),
  },
  {
    id: 'state',
    title: 'Status',
    render: (item) => {
      const status = admissionStatus(item.state);
      return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
    },
  },
  {
    id: 'met',
    title: 'Met',
    render: (item) => formatDateTime(item.satisfiedAt, { empty: 'Not met' }),
  },
];

/**
 * Conditions of one admission offer. Staff add, waive, expire or cancel
 * them and extend the offer; the applicant or their representative may
 * report a condition met. The offer is accepted only once none is open.
 */
export function AdmissionOfferConditions({
  offerId,
  offerState,
  staff,
  refresh,
}: {
  offerId: string;
  offerState: string | null;
  staff: boolean;
  /** Re-reads the offer itself after a change to it. */
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const conditions = useAdmissionOfferConditions(offerId);
  const command = useCommandConfirmation();
  const rows = conditions.data?.items ?? [];
  const actions = (['satisfied', 'waived', 'expired', 'cancelled'] as const)
    .filter((next) => staff || next === 'satisfied')
    .map((next) => ({
      id: next,
      label: conditionTransitionLabel(next),
      destructive: next === 'cancelled' || next === 'expired',
      allowed: (row: AdmissionOfferCondition) =>
        conditionTransitions(row, offerState, staff).includes(next),
      onClick: (row: AdmissionOfferCondition) => transition(row, next),
    }));

  function transition(row: AdmissionOfferCondition, next: ConditionState) {
    command.open({
      title: conditionTransitionLabel(next),
      description:
        next === 'satisfied' && !staff
          ? 'Tell the school this condition is met. The school can review it before your enrollment is activated.'
          : 'This records the condition outcome. It does not accept the offer or enroll the learner.',
      confirmLabel: conditionTransitionLabel(next),
      ...(next === 'cancelled' ? { destructive: true } : {}),
      accepted: `Condition ${admissionStatus(next).label.toLowerCase()}.`,
      run: async () =>
        unwrap(
          await client.POST(
            '/api/v1/admission-offer-conditions/{conditionId}/transitions',
            {
              headers,
              params: { path: { conditionId: row.conditionId } },
              body: { expectedState: row.state, nextState: next },
            },
          ),
        ),
      refresh: [conditions.refetch],
      children: <p>{row.description}</p>,
    });
  }

  return (
    <Panel
      title="Offer conditions"
      description="What must be met or waived before the offer can be accepted."
    >
      <Stack>
        <DirectoryTable
          label="Offer conditions"
          caption="Conditions recorded on this admission offer."
          rows={conditions.error ? [] : rows}
          columns={columns}
          rowKey={(item) => item.conditionId}
          rowLabel={(item) => item.description}
          rowActions={actions}
          loading={conditions.loading ? 'Loading offer conditions.' : false}
          {...(conditions.error
            ? { error: 'Offer conditions could not be loaded.' }
            : {})}
          onRetry={() => void conditions.refetch()}
          empty={
            <EmptyState
              title="No offer conditions"
              description="This offer has no conditions to meet."
            />
          }
        />
        {command.element}
        {staff && offerEditable(offerState) ? (
          <>
            <OperationForm
              compact
              fields={[
                {
                  name: 'description',
                  label: 'Condition',
                  type: 'textarea',
                  required: true,
                  description: 'Up to 200 characters, shared with the family.',
                  validate: (value) =>
                    formText(value).trim().length > 200
                      ? 'Use 200 characters or fewer.'
                      : undefined,
                },
                {
                  name: 'dueAt',
                  label: 'Due (optional, local time)',
                  type: 'datetime-local',
                },
              ]}
              submitLabel="Add condition"
              successLabel="Condition added to the offer."
              onSubmit={async (values) => {
                const due = formText(values.dueAt);
                const instant = due ? futureInstant(due, Date.now()) : null;
                if (instant && 'error' in instant)
                  throw new Error(instant.error);
                return unwrap(
                  await client.POST(
                    '/api/v1/admission-offers/{offerId}/conditions',
                    {
                      headers,
                      params: { path: { offerId } },
                      body: {
                        description: formText(values.description).trim(),
                        ...(instant ? { dueAt: instant.instant } : {}),
                        idempotencyKey: values.idempotencyKey,
                      },
                    },
                  ),
                );
              }}
              refresh={[conditions.refetch]}
            />
            <OperationForm
              compact
              fields={[
                {
                  name: 'expiresAt',
                  label: 'New offer expiry (local time)',
                  type: 'datetime-local',
                  required: true,
                },
              ]}
              submitLabel="Extend offer"
              successLabel="Offer expiry extended."
              onSubmit={async (values) => {
                const instant = futureInstant(
                  formText(values.expiresAt),
                  Date.now(),
                );
                if ('error' in instant) throw new Error(instant.error);
                return unwrap(
                  await client.POST(
                    '/api/v1/admission-offers/{offerId}/expiry-extensions',
                    {
                      headers,
                      params: { path: { offerId } },
                      body: { expiresAt: instant.instant },
                    },
                  ),
                );
              }}
              refresh={[refresh]}
            />
          </>
        ) : null}
      </Stack>
    </Panel>
  );
}
