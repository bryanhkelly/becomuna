import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Select,
  StatusBadge,
  Notice,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { gradeCategoryFields } from './grade-category-fields.js';
import { OperationForm, formText } from './operation-form.js';
import { ScopeSelector } from './record-selectors.js';
import { createApi, unwrap, unwrapOptional } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { schoolCalendarRange } from '../lib/school-calendar.js';
import { useSession } from '../lib/session.js';
import { formatDateTime } from '../lib/format.js';
import {
  gradeBandsText,
  gradingSettingsFields,
  gradingSettingsFrom,
  gradingSettingsText,
  type GradingSettingsView,
  parseGradeBands,
} from '../lib/grading.js';
import { useClassPlannedWork } from '../lib/planned-work.js';
import { siteIsPartOfProgram } from '../lib/workspace-reach.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';

type Period =
  paths['/api/v1/grading-periods']['get']['responses'][200]['content']['application/json']['items'][number];
type Checkpoint =
  paths['/api/v1/classes/{classId}/grade-checkpoints']['get']['responses'][200]['content']['application/json']['items'][number];
type Preview =
  paths['/api/v1/classes/{classId}/report-cards/{checkpointId}/preview']['get']['responses'][200]['content']['application/json']['items'][number];
const columns: DirectoryColumn<Preview>[] = [
  { id: 'learner', title: 'Learner', render: (row) => row.learnerName },
  {
    id: 'grade',
    title: 'Finalized grade',
    render: (row) => {
      const grade =
        row.result?.['grade'] ??
        row.result?.['letterGrade'] ??
        row.result?.['percentage'];
      return typeof grade === 'string' || typeof grade === 'number'
        ? String(grade)
        : 'Not finalized';
    },
  },
  {
    id: 'state',
    title: 'Publication status',
    render: (row) => (
      <StatusBadge>{row.state.replaceAll('_', ' ')}</StatusBadge>
    ),
  },
];

function PublicationPreview({
  operationId,
  classId,
  checkpoint,
}: {
  operationId: string;
  classId: string;
  checkpoint: Checkpoint;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const path = { classId, checkpointId: checkpoint.id };
  const [selected, setSelected] = useState<string[]>([]);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();
  const preview = useSdkQuery(
    `${scopeKey}:report-card-preview:${classId}:${checkpoint.id}`,
    (signal) =>
      iterateCollection<Preview>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/report-cards/{checkpointId}/preview',
              {
                headers,
                signal,
                params: {
                  path,
                  query: {
                    operationId,
                    limit: 50,
                    ...(cursor ? { cursor } : {}),
                  },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
  const items = preview.data?.items ?? [];
  const ready = items.filter(
    (row) => row.state === 'ready' || row.state === 'correction_ready',
  );
  const selectedRows = ready.filter((row) => selected.includes(row.id));
  const changeSelection = (ids: string[]) => {
    setSelected(ids);
    setKey(crypto.randomUUID());
    setMessage(undefined);
    setError(undefined);
  };
  const visibleColumns: DirectoryColumn<Preview>[] = [
    ...columns,
    {
      id: 'select',
      title: 'Select',
      render: (row) =>
        row.state === 'ready' || row.state === 'correction_ready' ? (
          <Button
            size="sm"
            type="button"
            variant={selected.includes(row.id) ? 'secondary' : 'outline'}
            disabled={pending}
            onClick={() =>
              changeSelection(
                selected.includes(row.id)
                  ? selected.filter((id) => id !== row.id)
                  : [...selected, row.id],
              )
            }
          >
            {selected.includes(row.id) ? 'Remove' : 'Select'}
          </Button>
        ) : (
          'Unavailable'
        ),
    },
  ];
  async function publish() {
    if (pending || !selectedRows.length || selectedRows.length > 100) return;
    setPending(true);
    setError(undefined);
    setMessage(undefined);
    try {
      const rows = selectedRows.map((row) => {
        if (!row.studentRecordId || !row.outcomeId)
          throw new Error('Refresh the preview before publishing.');
        return {
          enrollmentId: row.id,
          studentRecordId: row.studentRecordId,
          outcomeId: row.outcomeId,
          priorGradeId: row.priorGradeId,
        };
      });
      const result = unwrap(
        await client.POST(
          '/api/v1/classes/{classId}/report-cards/{checkpointId}/publication',
          {
            headers,
            params: { path },
            body: { operationId, rows, idempotencyKey: key },
          },
        ),
      );
      setMessage(
        `${result.published.length} official grade records published.`,
      );
      setSelected([]);
      setKey(crypto.randomUUID());
      await preview.refetch();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Publication failed. No partial publication is accepted.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Panel
      title={checkpoint.title}
      description="Review current finalized learning outcomes and blockers before creating official academic records. Corrections retain the prior grade."
    >
      {preview.data && !preview.data.complete ? (
        <Notice tone="attention">
          Additional rows may exist. Only explicitly selected rows will be
          published.
        </Notice>
      ) : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {message ? <Notice tone="success">{message}</Notice> : null}
      <DirectoryTable
        label="Report card preview"
        caption="Learner readiness and publication history"
        rows={items}
        columns={visibleColumns}
        rowKey={(row) => row.id}
        loading={preview.loading ? 'Checking period grades.' : false}
        {...(preview.error instanceof Error
          ? { error: preview.error.message }
          : {})}
        onRetry={() => void preview.refetch()}
        empty={
          <EmptyState title="No academic placements for this checkpoint" />
        }
      />
      <div className="action-row">
        <Button
          type="button"
          variant="outline"
          disabled={pending || ready.length === 0}
          onClick={() =>
            changeSelection(ready.slice(0, 100).map((row) => row.id))
          }
        >
          Select up to 100 ready rows
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending || selected.length === 0}
          onClick={() => changeSelection([])}
        >
          Clear selection
        </Button>
        <Button
          type="button"
          disabled={
            pending ||
            preview.loading ||
            selectedRows.length === 0 ||
            selectedRows.length > 100
          }
          loading={pending}
          onClick={() => void publish()}
        >
          Publish selected ({selectedRows.length})
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => {
            changeSelection([]);
            void preview.refetch();
          }}
        >
          Refresh preview
        </Button>
      </div>
      <p>
        Only reviewed and finalized Class outcomes can be published. Missing
        records or unfinished grades are never converted into provisional
        academic grades.
      </p>
    </Panel>
  );
}

type Policy =
  paths['/api/v1/classes/{classId}/period-grading-policies']['get']['responses'][200]['content']['application/json']['items'][number];

/** What a period policy means unless the institution chooses otherwise. */
const strictSettings = {
  method: 'total_points',
  categories: [],
  missing: 'block',
  missingPercent: null,
  missingGraceDays: 0,
  ungraded: 'block',
  undated: 'block',
} satisfies GradingSettingsView;

function ClassGradingPolicies({
  operationId,
  classId,
}: {
  operationId: string;
  classId: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const policies = useSdkQuery(
    `${scopeKey}:period-grading-policies:${classId}`,
    (signal) =>
      iterateCollection<Policy>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/period-grading-policies',
              {
                headers,
                signal,
                params: {
                  path: { classId },
                  query: {
                    operationId,
                    limit: 50,
                    ...(cursor ? { cursor } : {}),
                  },
                },
              },
            ),
          ),
        { maxPages: 20, signal },
      ),
  );
  const planned = useClassPlannedWork(classId);
  const grading = planned.data?.grading;
  const settings = grading?.settings ?? strictSettings;
  return (
    <Panel
      title="Class grading policies"
      description="Choose the institution's grade thresholds and the interval they govern. Published policies and completed grade decisions retain their history."
    >
      <DirectoryTable
        label="Grading policies"
        caption="Versioned Class policy bindings"
        rows={policies.data?.items ?? []}
        rowKey={(row) => row.id}
        columns={[
          { id: 'name', title: 'Policy', render: (row) => row.name },
          {
            id: 'method',
            title: 'Method',
            render: (row) => row.method ?? 'Unspecified',
          },
          {
            id: 'bands',
            title: 'Grade thresholds',
            render: (row) =>
              row.bands
                .map((band) => `${band.label}: ${band.minPercent}%`)
                .join(' · ') || 'Not configured',
          },
          {
            id: 'settings',
            title: 'Missing and waiting work',
            render: (row) =>
              row.settings
                ? gradingSettingsText(row.settings)
                : 'Not readable; publish a new policy',
          },
          {
            id: 'start',
            title: 'Effective from',
            render: (row) =>
              row.validFrom ? formatDateTime(row.validFrom) : 'Unspecified',
          },
          {
            id: 'end',
            title: 'Effective until',
            render: (row) =>
              row.validTo ? formatDateTime(row.validTo) : 'Open-ended',
          },
        ]}
        loading={policies.loading ? 'Loading grading policies.' : false}
        {...(policies.error instanceof Error
          ? { error: policies.error.message }
          : {})}
        onRetry={() => void policies.refetch()}
        empty={<EmptyState title="No configured Class grading policy" />}
      />
      {policies.data && !policies.data.complete ? (
        <Notice tone="attention">
          Additional historical policies may exist.
        </Notice>
      ) : null}
      <Notice tone="info">
        A grade uses scored, released work. Excused work is always left out. The
        policy interval must cover each entire grading checkpoint.
      </Notice>
      {grading ? (
        <Notice tone="info">
          The thresholds and rules below start from what the class’s course
          plans. Change them where your institution’s rules differ.
        </Notice>
      ) : null}
      <OperationForm
        key={grading ? 'planned' : 'blank'}
        fields={[
          { name: 'name', label: 'Institutional policy name', required: true },
          {
            name: 'validFrom',
            label: 'Effective from',
            type: 'datetime-local',
            required: true,
          },
          {
            name: 'validTo',
            label: 'Effective until (exclusive)',
            type: 'datetime-local',
            required: true,
          },
          {
            name: 'bands',
            label: 'Approved grade thresholds',
            description:
              'One label and minimum percentage per line, separated by a colon. Include a zero-percent threshold. Use your institution’s approved scale.',
            type: 'textarea',
            required: true,
            ...(grading?.bands.length
              ? { initialValue: gradeBandsText(grading.bands) }
              : {}),
          },
          {
            name: 'rules',
            label: 'Rules for categories, missing and waiting work',
            type: 'select',
            required: true,
            options: [
              {
                value: 'default',
                label: 'Use the program or organization rules',
              },
              { value: 'own', label: 'Use the choices below' },
            ],
            initialValue: grading ? 'own' : 'default',
            description:
              'The remaining choices only count with "Use the choices below".',
          },
          ...gradingSettingsFields(settings),
          ...gradeCategoryFields(settings),
        ]}
        submitLabel="Publish Class grading policy"
        onSubmit={async (values) => {
          const bands = parseGradeBands(formText(values['bands']));
          return unwrap(
            await client.POST(
              '/api/v1/classes/{classId}/period-grading-policies',
              {
                headers,
                params: { path: { classId } },
                body: {
                  operationId,
                  name: formText(values['name']),
                  bands,
                  validFrom: localDateTimeInstant(
                    formText(values['validFrom']),
                  ),
                  validTo: localDateTimeInstant(formText(values['validTo'])),
                  ...(values['rules'] === 'own'
                    ? { settings: gradingSettingsFrom(values) }
                    : {}),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              },
            ),
          );
        }}
        onSuccess={async () => {
          await Promise.all([policies.refetch(), planned.refetch()]);
        }}
        renderResult={() => <p>Institutional grading policy published.</p>}
      />
    </Panel>
  );
}

function ClassCheckpoints({
  operationId,
  classId,
  periods,
}: {
  operationId: string;
  classId: string;
  periods: Period[];
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [chosen, setChosen] = useState('');
  const checkpoints = useSdkQuery(
    `${scopeKey}:report-card-checkpoints:${classId}`,
    (signal) =>
      iterateCollection<Checkpoint>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/grade-checkpoints', {
              headers,
              signal,
              params: {
                path: { classId },
                query: {
                  operationId,
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 20, signal },
      ),
  );
  const items = checkpoints.data?.items ?? [];
  const checkpoint = items.find((row) => row.id === chosen);
  return (
    <>
      <ClassGradingPolicies
        key={classId}
        operationId={operationId}
        classId={classId}
      />
      <Panel title="Class report card checkpoints">
        {checkpoints.error instanceof Error ? (
          <Notice tone="danger">{checkpoints.error.message}</Notice>
        ) : null}
        {checkpoints.data && !checkpoints.data.complete ? (
          <Notice tone="attention">Additional checkpoints may exist.</Notice>
        ) : null}
        <Field label="Select grading checkpoint">
          <Select
            value={checkpoint?.id ?? ''}
            onChange={(event) => setChosen(event.target.value)}
          >
            <option value="">Choose checkpoint</option>
            {items.map((row) => (
              <option key={row.id} value={row.id}>
                {row.periodTitle} · {row.title}
              </option>
            ))}
          </Select>
        </Field>
        <OperationForm
          fields={[
            {
              name: 'periodId',
              label: 'Grading period',
              type: 'select',
              required: true,
              options: periods.map((row) => ({
                value: row.id,
                label: `${row.yearName} · ${row.termName} · ${row.title}`,
              })),
            },
            { name: 'code', label: 'Checkpoint code', required: true },
            { name: 'title', label: 'Checkpoint title', required: true },
            {
              name: 'kind',
              label: 'Checkpoint type',
              type: 'select',
              required: true,
              options: [
                { value: 'interim', label: 'Interim' },
                { value: 'final', label: 'Final' },
              ],
            },
            {
              name: 'timezone',
              label: 'Local grading timezone',
              required: true,
              placeholder: 'America/Los_Angeles',
            },
          ]}
          submitLabel="Create Class checkpoint"
          onSubmit={async (values) => {
            const kind = formText(values['kind']);
            if (kind !== 'interim' && kind !== 'final')
              throw new Error('Choose a checkpoint type.');
            return unwrap(
              await client.POST('/api/v1/classes/{classId}/grade-checkpoints', {
                headers,
                params: { path: { classId } },
                body: {
                  operationId,
                  periodId: formText(values['periodId']),
                  code: formText(values['code']),
                  title: formText(values['title']),
                  kind,
                  timezone: formText(values['timezone']),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              }),
            );
          }}
          onSuccess={() => checkpoints.refetch()}
        />
      </Panel>
      {checkpoint ? (
        <PublicationPreview
          key={checkpoint.id}
          operationId={operationId}
          classId={classId}
          checkpoint={checkpoint}
        />
      ) : null}
    </>
  );
}

/** The program does not keep official student records. */
class OfficialRecordsOff extends Error {}

export function ReportCardAdministration({
  operationId,
  organizationId,
}: {
  operationId: string;
  organizationId: string;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey, session } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [classId, setClassId] = useState('');
  const allowed = Boolean(
    operationId &&
    !siteIsPartOfProgram(session?.workspace) &&
    session?.workspace.capabilities.includes('issue_academic_record'),
  );
  const schoolRange = schoolCalendarRange();
  const terms = useSdkQuery(
    `${scopeKey}:academic-terms:${allowed ? operationId : 'none'}:${schoolRange.from}`,
    async (signal) =>
      allowed && operationId
        ? unwrap(
            await client.GET('/api/v1/school-calendar', {
              headers,
              signal,
              params: { query: { operationId, ...schoolRange } },
            }),
          ).items.filter((item) => item.kind === 'term')
        : [],
  );
  const periods = useSdkQuery(
    `${scopeKey}:grading-periods:${operationId}`,
    (signal) => {
      if (!allowed)
        return Promise.resolve({ items: [] as Period[], complete: true });
      return iterateCollection<Period>(
        async (cursor) => {
          const page = unwrapOptional(
            await client.GET('/api/v1/grading-periods', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          );
          // Nothing to find: official records are off for this program.
          if (!page) throw new OfficialRecordsOff();
          return page;
        },
        { maxPages: 20, signal },
      );
    },
  );
  if (!allowed) return null;
  if (periods.error instanceof OfficialRecordsOff)
    return (
      <Panel title="Report card grading calendar">
        <EmptyState
          title="Official records are off"
          description="Report cards need official student records. An organization administrator can turn them on in the organization settings."
        />
      </Panel>
    );
  const rows = periods.data?.items ?? [];
  const optionalInstant = (value: unknown) =>
    formText(value) ? localDateTimeInstant(formText(value)) : null;
  return (
    <div className="page-stack">
      <Panel title="Report card grading calendar">
        <DirectoryTable
          label="Grading periods"
          caption="Academic periods in this operation"
          rows={rows}
          rowKey={(row) => row.id}
          columns={[
            { id: 'period', title: 'Period', render: (row) => row.title },
            {
              id: 'term',
              title: 'Academic term',
              render: (row) => `${row.yearName} · ${row.termName}`,
            },
            {
              id: 'dates',
              title: 'Dates',
              render: (row) => `${row.startsOn} – ${row.endsOn}`,
            },
          ]}
          loading={periods.loading ? 'Loading grading periods.' : false}
          {...(periods.error instanceof Error
            ? { error: periods.error.message }
            : {})}
          onRetry={() => void periods.refetch()}
          empty={<EmptyState title="No grading periods" />}
        />
        <OperationForm
          fields={[
            {
              name: 'termId',
              label: 'Academic term',
              required: true,
              type: 'select',
              options: (terms.data ?? []).map((term) => ({
                value: term.id,
                label: term.name,
              })),
            },
            { name: 'code', label: 'Period code', required: true },
            { name: 'title', label: 'Period title', required: true },
            {
              name: 'startsOn',
              label: 'Start date (YYYY-MM-DD)',
              required: true,
            },
            { name: 'endsOn', label: 'End date (YYYY-MM-DD)', required: true },
            {
              name: 'postingOpensAt',
              label: 'Posting opens',
              type: 'datetime-local',
            },
            {
              name: 'postingClosesAt',
              label: 'Posting closes',
              type: 'datetime-local',
            },
          ]}
          submitLabel="Create grading period"
          onSubmit={async (values) =>
            unwrap(
              await client.POST('/api/v1/grading-periods', {
                headers,
                body: {
                  operationId,
                  termId: formText(values['termId']),
                  code: formText(values['code']),
                  title: formText(values['title']),
                  startsOn: formText(values['startsOn']),
                  endsOn: formText(values['endsOn']),
                  postingOpensAt: optionalInstant(values['postingOpensAt']),
                  postingClosesAt: optionalInstant(values['postingClosesAt']),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              }),
            )
          }
          onSuccess={() => periods.refetch()}
        />
        <Field label="Class">
          <ScopeSelector
            id="report-card-class"
            disabled={false}
            value={classId}
            onChange={setClassId}
            organizationId={organizationId}
            scopeKind="class"
          />
        </Field>
      </Panel>
      {classId ? (
        <ClassCheckpoints
          key={classId}
          operationId={operationId}
          classId={classId}
          periods={rows}
        />
      ) : null}
    </div>
  );
}
