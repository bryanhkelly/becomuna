import {
  ActionDialog,
  Button,
  EmptyState,
  Input,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  QueryState,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { formText, OperationForm } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { viewerTimeZone } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import {
  closureKindLabel,
  schoolCalendarRange,
  schoolDateLabel,
  schoolPeriodLabel,
} from '../lib/school-calendar.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useSession } from '../lib/session.js';

const closureKinds = [
  { value: 'holiday', label: 'Holiday' },
  { value: 'weather', label: 'Weather or emergency' },
  { value: 'staff_day', label: 'Staff day' },
  { value: 'other', label: 'Other' },
] as const;

function dateControl({
  id,
  value,
  onChange,
  disabled,
}: {
  id: string;
  value: unknown;
  onChange: (value: unknown) => void;
  disabled: boolean;
}) {
  return (
    <Input
      id={id}
      type="date"
      required
      disabled={disabled}
      value={formText(value)}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function SchoolCalendarPage() {
  const { client, scopeKey } = useScopedSdk();
  const { session } = useSession();
  const operationId = session?.workspace.operationId;
  const canManage =
    session?.workspace.capabilities.includes('write_catalog') ?? false;
  const timezone = viewerTimeZone();
  const range = schoolCalendarRange();
  const calendar = useSdkQuery(
    `${scopeKey}:school-calendar:${operationId ?? 'none'}:${range.from}`,
    async (signal) => {
      if (!operationId) return { items: [] };
      return unwrap(
        await client.GET('/api/v1/school-calendar', {
          signal,
          params: { query: { operationId, ...range } },
        }),
      );
    },
  );
  const withdrawal = useSdkMutation<{ closureId: string }>();
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const items = calendar.data?.items ?? [];
  const years = items.filter((item) => item.kind === 'year');
  const periods = items.filter((item) => item.kind !== 'closure');
  const closures = items.filter((item) => item.kind === 'closure');

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        eyebrow="Workspace"
        title="School calendar"
        subtitle="Academic years, terms, grading periods and days with no classes for this operation."
        actions={
          <Button
            type="button"
            variant="secondary"
            onClick={() => void calendar.refetch()}
          >
            Refresh
          </Button>
        }
      />
      {!operationId ? (
        <Notice tone="info">Choose an operation to see its calendar.</Notice>
      ) : (
        <QueryState
          loading={
            calendar.loading ? 'Loading the school calendar.' : undefined
          }
          error={
            calendar.error instanceof Error ? calendar.error.message : undefined
          }
          onRetry={() => void calendar.refetch()}
        >
          <section className="page-stack">
            <h2>Years and terms</h2>
            {periods.length ? (
              <ul className="workspace-list">
                {periods.map((item) => (
                  <li key={item.id}>
                    <strong>{item.name}</strong>
                    <StatusBadge>{schoolPeriodLabel(item.kind)}</StatusBadge>
                    <small>{schoolDateLabel(item.startsOn, item.endsOn)}</small>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                title="No academic years or terms"
                description="Add an academic year, then its terms."
              />
            )}
            <h2>Days with no classes</h2>
            {closures.length ? (
              <ul className="workspace-list">
                {closures.map((item) => (
                  <li key={item.id}>
                    <strong>{item.name}</strong>
                    <StatusBadge>
                      {item.withdrawnAt
                        ? 'Withdrawn'
                        : closureKindLabel(item.closureKind)}
                    </StatusBadge>
                    <small>
                      {schoolDateLabel(item.startsOn, item.endsOn)}
                      {item.cancelledSessions
                        ? ` · ${item.cancelledSessions} class sessions cancelled`
                        : ''}
                    </small>
                    {canManage && !item.withdrawnAt ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setWithdrawing(item.id)}
                      >
                        Withdraw
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No days without classes" />
            )}
          </section>
        </QueryState>
      )}
      {operationId && canManage ? (
        <>
          <Panel
            title="Add days with no classes"
            description={`Class sessions that start on these days and have not begun are cancelled, and learners and guardians are notified. Dates use your time zone, ${timezone}.`}
          >
            <OperationForm
              fields={[
                { name: 'name', label: 'Name', required: true },
                {
                  name: 'kind',
                  label: 'Reason',
                  type: 'select',
                  initialValue: 'holiday',
                  options: closureKinds,
                },
                {
                  name: 'startsOn',
                  label: 'First day',
                  required: true,
                  renderControl: dateControl,
                },
                {
                  name: 'endsOn',
                  label: 'Last day',
                  required: true,
                  renderControl: dateControl,
                },
              ]}
              submitLabel="Add days"
              successLabel="Days with no classes added."
              onSubmit={async (values) => {
                const kind = formText(values.kind);
                return unwrap(
                  await client.PUT('/api/v1/school-closures/{closureId}', {
                    params: {
                      path: { closureId: formText(values.idempotencyKey) },
                    },
                    body: {
                      operationId,
                      name: formText(values.name),
                      kind:
                        kind === 'weather' ||
                        kind === 'staff_day' ||
                        kind === 'other'
                          ? kind
                          : 'holiday',
                      startsOn: formText(values.startsOn),
                      endsOn: formText(values.endsOn),
                      timezone,
                    },
                  }),
                );
              }}
              onSuccess={() => void calendar.refetch()}
            />
          </Panel>
          <Panel title="Add an academic year">
            <OperationForm
              fields={[
                { name: 'name', label: 'Name', required: true },
                {
                  name: 'startsOn',
                  label: 'First day',
                  required: true,
                  renderControl: dateControl,
                },
                {
                  name: 'endsOn',
                  label: 'Last day',
                  required: true,
                  renderControl: dateControl,
                },
              ]}
              submitLabel="Add year"
              successLabel="Academic year added."
              onSubmit={async (values) =>
                unwrap(
                  await client.POST('/api/v1/academic-years', {
                    body: {
                      operationId,
                      name: formText(values.name),
                      startsOn: formText(values.startsOn),
                      endsOn: formText(values.endsOn),
                      idempotencyKey: formText(values.idempotencyKey),
                    },
                  }),
                )
              }
              onSuccess={() => void calendar.refetch()}
            />
          </Panel>
          {years.length ? (
            <Panel title="Add a term">
              <OperationForm
                fields={[
                  {
                    name: 'year',
                    label: 'Academic year',
                    type: 'select',
                    required: true,
                    initialValue: years[0]?.id ?? '',
                    options: years.map((year) => ({
                      value: year.id,
                      label: year.name,
                    })),
                  },
                  { name: 'name', label: 'Name', required: true },
                  {
                    name: 'startsOn',
                    label: 'First day',
                    required: true,
                    renderControl: dateControl,
                  },
                  {
                    name: 'endsOn',
                    label: 'Last day',
                    required: true,
                    renderControl: dateControl,
                  },
                ]}
                submitLabel="Add term"
                successLabel="Term added."
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST('/api/v1/academic-terms', {
                      body: {
                        academicYearId: formText(values.year),
                        name: formText(values.name),
                        startsOn: formText(values.startsOn),
                        endsOn: formText(values.endsOn),
                        idempotencyKey: formText(values.idempotencyKey),
                      },
                    }),
                  )
                }
                onSuccess={() => void calendar.refetch()}
              />
            </Panel>
          ) : null}
        </>
      ) : null}
      <ActionDialog
        open={withdrawing !== null}
        title="Withdraw these days?"
        description="The days come off everyone's calendar. Class sessions already cancelled stay cancelled; reschedule them from each class."
        confirmLabel="Withdraw"
        destructive
        pending={withdrawal.pending}
        onConfirm={() => {
          const closureId = withdrawing;
          if (!closureId) return;
          void withdrawal.execute(
            async () =>
              unwrap(
                await client.POST(
                  '/api/v1/school-closures/{closureId}/withdrawal',
                  { params: { path: { closureId } } },
                ),
              ),
            {
              intent: `${closureId}:withdraw`,
              refresh: [calendar.refetch],
              onAccepted: () => setWithdrawing(null),
            },
          );
        }}
        onClose={() => setWithdrawing(null)}
      >
        {withdrawal.error instanceof Error ? (
          <Notice tone="danger">{withdrawal.error.message}</Notice>
        ) : null}
      </ActionDialog>
    </PageFrame>
  );
}
