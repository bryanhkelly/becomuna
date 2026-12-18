import {
  SchoolCalendarPage as SchoolCalendarView,
  type SchoolClosureKind,
} from '@becomuna/brentwood';
import { formText } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { viewerTimeZone } from '../lib/format.js';
import type { OperationField } from '../lib/operation-draft.js';
import { usePageForm } from '../lib/page-form.js';
import { commandState, queryView } from '../lib/page-state.js';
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

const closureFields: OperationField<'name' | 'kind' | 'startsOn' | 'endsOn'>[] =
  [
    { name: 'name', label: 'Name', required: true },
    { name: 'kind', label: 'Reason', type: 'select', initialValue: 'holiday' },
    { name: 'startsOn', label: 'First day', required: true },
    { name: 'endsOn', label: 'Last day', required: true },
  ];

const yearFields: OperationField<'name' | 'startsOn' | 'endsOn'>[] = [
  { name: 'name', label: 'Name', required: true },
  { name: 'startsOn', label: 'First day', required: true },
  { name: 'endsOn', label: 'Last day', required: true },
];

function closureKind(value: unknown): SchoolClosureKind {
  return value === 'weather' || value === 'staff_day' || value === 'other'
    ? value
    : 'holiday';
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
  const closure = useSdkMutation<unknown>();
  const year = useSdkMutation<unknown>();
  const term = useSdkMutation<unknown>();
  const items = calendar.data?.items ?? [];
  const years = items.filter((item) => item.kind === 'year');
  const periods = items.filter((item) => item.kind !== 'closure');
  const closures = items.filter((item) => item.kind === 'closure');
  const termFields: OperationField<'year' | 'name' | 'startsOn' | 'endsOn'>[] =
    [
      {
        name: 'year',
        label: 'Academic year',
        type: 'select',
        required: true,
        initialValue: years[0]?.id ?? '',
        options: years.map((item) => ({ value: item.id, label: item.name })),
      },
      ...yearFields,
    ];
  const closureForm = usePageForm(closureFields, closure);
  const yearForm = usePageForm(yearFields, year);
  // The first year becomes the default once the calendar has loaded.
  const termForm = usePageForm(termFields, term, years[0]?.id ?? '');
  const refresh = { onAccepted: () => void calendar.refetch() };

  const withdrawalState = commandState(withdrawal, 'Days withdrawn.');

  return (
    <SchoolCalendarView
      frameId="main-content"
      hasOperation={Boolean(operationId)}
      onRefresh={() => void calendar.refetch()}
      calendar={queryView(calendar, 'Loading the school calendar.')}
      onRetry={() => void calendar.refetch()}
      periods={periods.map((item) => ({
        id: item.id,
        name: item.name,
        kindLabel: schoolPeriodLabel(item.kind),
        dateLabel: schoolDateLabel(item.startsOn, item.endsOn),
      }))}
      closures={closures.map((item) => ({
        id: item.id,
        name: item.name,
        kindLabel: closureKindLabel(item.closureKind),
        dateLabel: schoolDateLabel(item.startsOn, item.endsOn),
        withdrawn: Boolean(item.withdrawnAt),
        ...(item.cancelledSessions
          ? { cancelledSessions: item.cancelledSessions }
          : {}),
      }))}
      canManage={canManage}
      timezone={timezone}
      years={years.map((item) => ({ id: item.id, name: item.name }))}
      closureForm={{
        draft: {
          name: formText(closureForm.values.name),
          kind: closureKind(closureForm.values.kind),
          startsOn: formText(closureForm.values.startsOn),
          endsOn: formText(closureForm.values.endsOn),
        },
        onDraftChange: (next) => closureForm.update(next),
        errors: closureForm.errors,
        dirty: closureForm.dirty,
        command: commandState(closure, 'Days with no classes added.'),
        onSubmit: () => {
          if (closure.pending || !operationId || !closureForm.validate())
            return;
          const values = closureForm.values;
          void closure.execute(
            async (idempotencyKey) =>
              unwrap(
                await client.PUT('/api/v1/school-closures/{closureId}', {
                  params: { path: { closureId: idempotencyKey } },
                  body: {
                    operationId,
                    name: formText(values.name),
                    kind: closureKind(values.kind),
                    startsOn: formText(values.startsOn),
                    endsOn: formText(values.endsOn),
                    timezone,
                  },
                }),
              ),
            refresh,
          );
        },
      }}
      yearForm={{
        draft: {
          name: formText(yearForm.values.name),
          startsOn: formText(yearForm.values.startsOn),
          endsOn: formText(yearForm.values.endsOn),
        },
        onDraftChange: (next) => yearForm.update(next),
        errors: yearForm.errors,
        dirty: yearForm.dirty,
        command: commandState(year, 'Academic year added.'),
        onSubmit: () => {
          if (year.pending || !operationId || !yearForm.validate()) return;
          const values = yearForm.values;
          void year.execute(
            async (idempotencyKey) =>
              unwrap(
                await client.POST('/api/v1/academic-years', {
                  body: {
                    operationId,
                    name: formText(values.name),
                    startsOn: formText(values.startsOn),
                    endsOn: formText(values.endsOn),
                    idempotencyKey,
                  },
                }),
              ),
            refresh,
          );
        },
      }}
      termForm={{
        draft: {
          yearId: formText(termForm.values.year),
          name: formText(termForm.values.name),
          startsOn: formText(termForm.values.startsOn),
          endsOn: formText(termForm.values.endsOn),
        },
        onDraftChange: ({ yearId, ...next }) =>
          termForm.update({ ...next, year: yearId }),
        errors: {
          ...termForm.errors,
          ...(termForm.errors.year ? { yearId: termForm.errors.year } : {}),
        },
        dirty: termForm.dirty,
        command: commandState(term, 'Term added.'),
        onSubmit: () => {
          if (term.pending || !termForm.validate()) return;
          const values = termForm.values;
          void term.execute(
            async (idempotencyKey) =>
              unwrap(
                await client.POST('/api/v1/academic-terms', {
                  body: {
                    academicYearId: formText(values.year),
                    name: formText(values.name),
                    startsOn: formText(values.startsOn),
                    endsOn: formText(values.endsOn),
                    idempotencyKey,
                  },
                }),
              ),
            refresh,
          );
        },
      }}
      withdrawal={
        withdrawalState.kind === 'failed' && withdrawal.error instanceof Error
          ? { kind: 'failed', detail: withdrawal.error.message }
          : withdrawalState
      }
      onWithdraw={(closureId) =>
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
          },
        )
      }
    />
  );
}
