import {
  Button,
  DirectoryTable,
  EmptyState,
  Notice,
  Panel,
  QueryState,
  ReportChart,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  progressReasons,
  progressSteps,
  useApplicationProgress,
  useProgressPeople,
  type ProgressPerson,
  type ProgressStop,
} from '../lib/admission-follow-up.js';
import { queryView } from '../lib/page-state.js';
import { recordPath } from '../lib/record-routes.js';
import { CursorPages, useCursorPages } from './cursor-pages.js';
import { formatDay } from './enrollment-deferral.js';
import { LearnerName } from './learner-name.js';
import { OperationForm, formText } from './operation-form.js';
import { dateField } from './school-operations.js';

const stepName = (step: number) => progressSteps[step - 1]?.label ?? '';
const people = (count: number) =>
  count === 1 ? '1 person' : `${count} people`;

/** How far applicants came, and who stopped where. Counted, never estimated. */
export function ApplicationProgressPanel({
  operationId,
}: {
  operationId: string;
}) {
  const [period, setPeriod] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [selected, setSelected] = useState<ProgressStop>();
  const query = useApplicationProgress(operationId, period);
  const data = query.data;
  const columns: DirectoryColumn<ProgressStop>[] = [
    {
      id: 'step',
      title: 'Furthest step',
      render: (item) => stepName(item.step),
    },
    {
      id: 'reason',
      title: 'Where they are now',
      render: (item) => progressReasons[item.reason],
    },
    { id: 'people', title: 'People', render: (item) => item.people },
    {
      id: 'open',
      title: 'Follow up',
      render: (item) => (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          aria-label={`Show who: ${progressReasons[item.reason]}`}
          onClick={() => setSelected(item)}
        >
          Show who
        </Button>
      ),
    },
  ];
  return (
    <Panel
      title="From application to class"
      description="How far people came who started an application in this period."
    >
      <Stack gap="relaxed">
        <QueryState
          state={queryView(query, 'Counting applications.')}
          onRetry={() => void query.refetch()}
        >
          {data ? (
            <Stack gap="relaxed">
              <OperationForm
                compact
                draftKey={`${data.from}:${data.to}`}
                fields={[
                  {
                    ...dateField('from', 'From', true),
                    initialValue: data.from,
                  },
                  {
                    ...dateField('to', 'To', true),
                    initialValue: data.to,
                    validate: (value, values) =>
                      formText(value) < formText(values['from'])
                        ? 'Choose a day after the first.'
                        : undefined,
                  },
                ]}
                submitLabel="Show this period"
                renderResult={() => null}
                onSubmit={(values) => {
                  setSelected(undefined);
                  setPeriod({
                    from: formText(values.from),
                    to: formText(values.to),
                  });
                  return Promise.resolve(null);
                }}
              />
              {data.reached[0] ? (
                <ReportChart
                  headingLevel="h3"
                  spec={{
                    kind: 'funnel',
                    title: 'People who reached each step',
                    description: `Applications started ${formatDay(data.from)} to ${formatDay(data.to)}.`,
                    valueLabel: 'People',
                    format: 'count',
                    population: `${people(data.reached[0])} who started an application`,
                    nestedCohort: true,
                    points: progressSteps.map((step, index) => ({
                      id: String(index + 1),
                      label: step.short,
                      value: data.reached[index] ?? 0,
                    })),
                  }}
                />
              ) : (
                <EmptyState
                  title="Nobody started an application in this period"
                  kind="records"
                />
              )}
              <Notice tone="info">
                Each person counts once, at the furthest step they reached in
                any program, also if they left later. Taking part means marked
                present, late or there for part of the time, or having studied a
                self-paced class. Questions from your website are not included.{' '}
                {data.enrolledWithoutApplication
                  ? `${people(data.enrolledWithoutApplication)} joined a class in this period without an application and ${data.enrolledWithoutApplication === 1 ? 'is' : 'are'} not counted here.`
                  : 'Nobody joined a class in this period without an application.'}
              </Notice>
              {data.stopped.length ? (
                <DirectoryTable
                  label="Where people are now"
                  caption="Each person once, at the furthest step they reached."
                  rows={data.stopped}
                  columns={columns}
                  rowKey={(item) => `${item.step}:${item.reason}`}
                  rowLabel={(item) => progressReasons[item.reason]}
                />
              ) : null}
              {selected ? (
                <ProgressPeople
                  key={`${data.from}:${data.to}:${selected.step}:${selected.reason}`}
                  operationId={operationId}
                  period={{ from: data.from, to: data.to }}
                  stop={selected}
                />
              ) : null}
            </Stack>
          ) : null}
        </QueryState>
      </Stack>
    </Panel>
  );
}

const personColumns: DirectoryColumn<ProgressPerson>[] = [
  {
    id: 'person',
    title: 'Person',
    render: (item) => <LearnerName id={item.personId} name={item.personName} />,
  },
  { id: 'program', title: 'Program', render: (item) => item.deploymentName },
  {
    id: 'application',
    title: 'Application',
    render: (item) => (
      <Link
        to={recordPath({
          kind: 'application',
          applicationId: item.applicationId,
        })}
        aria-label={`Open the application of ${item.personName}`}
      >
        Open application
      </Link>
    ),
  },
];

function ProgressPeople({
  operationId,
  period,
  stop,
}: {
  operationId: string;
  period: { from: string; to: string };
  stop: ProgressStop;
}) {
  const pages = useCursorPages();
  const query = useProgressPeople(operationId, period, stop, pages.cursor);
  return (
    <Panel
      title={progressReasons[stop.reason]}
      description={`${people(stop.people)}. Furthest step: ${stepName(stop.step)}. You can write to them from the application.`}
    >
      <Stack>
        <DirectoryTable
          label={progressReasons[stop.reason]}
          caption={`People at “${stepName(stop.step)}”`}
          rows={query.error ? [] : (query.data?.items ?? [])}
          columns={personColumns}
          rowKey={(item) => item.personId}
          rowLabel={(item) => item.personName}
          loading={query.loading ? 'Loading people.' : false}
          {...(query.error ? { error: 'People could not be loaded.' } : {})}
          onRetry={() => void query.refetch()}
          empty={<EmptyState title="Nobody is here now" kind="records" />}
        />
        <CursorPages
          pages={pages}
          nextCursor={query.data?.nextCursor}
          loading={query.loading}
        />
      </Stack>
    </Panel>
  );
}
