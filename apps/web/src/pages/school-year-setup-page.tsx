import { Stack } from '@becomuna/brentwood';
import { SchoolYearSetupPage as SchoolYearView } from '@becomuna/brentwood/pages';
import {
  ClassCreditsPanel,
  GradePointsPanel,
} from '../components/grade-average.js';
import { GraduationRequirementsPanel } from '../components/graduation.js';
import { OperationForm, formText } from '../components/operation-form.js';
import { dateField } from '../components/school-operations.js';
import { ExitCodes, StudentsWhoLeft } from '../components/school-exits.js';
import { YearRollover } from '../components/year-rollover.js';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { schoolCalendarRange } from '../lib/school-calendar.js';

export function SchoolYearSetupPage() {
  const { client, headers, scopeKey, session, operationId } = useScopedSdk();
  const issuesRecords =
    session?.workspace.capabilities.includes('issue_academic_record') === true;
  const enrolls =
    session?.workspace.capabilities.includes('write_enrollment') === true;
  const setsUp =
    session?.workspace.capabilities.includes('write_catalog') === true;
  const activation = useSdkMutation<unknown>();
  const years = useSdkQuery(
    `${scopeKey}:academic-year-studio:${operationId ?? 'none'}`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return unwrap(
        await client.GET('/api/v1/academic-year-studio', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      );
    },
  );
  const schoolRange = schoolCalendarRange();
  const calendar = useSdkQuery(
    `${scopeKey}:school-calendar-studio:${operationId ?? 'none'}:${schoolRange.from}`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return unwrap(
        await client.GET('/api/v1/school-calendar', {
          headers,
          signal,
          params: {
            query: {
              operationId,
              ...schoolRange,
            },
          },
        }),
      );
    },
  );
  const yearOptions = (years.data?.items ?? []).map((year) => ({
    value: year.id,
    label: year.name,
  }));
  const termOptions = (calendar.data?.items ?? [])
    .filter((item) => item.kind === 'term')
    .map((item) => ({ value: item.id, label: item.name }));
  return (
    <SchoolYearView
      frameId="main-content"
      studio={{
        years: queryView(years, 'Loading academic years.'),
        items: (years.data?.items ?? []).map((year) => ({
          id: year.id,
          name: year.name,
          dates: `${formatDate(year.startsOn)} to ${formatDate(year.endsOn)}`,
          state: year.state,
          termCount: String(year.termCount),
          gradingPeriodCount: String(year.gradingPeriodCount),
          canActivate: year.state !== 'active' && year.state !== 'closed',
        })),
        onRetry: () => void years.refetch(),
        command: commandState(activation, 'Academic year activated.'),
        onActivate: (id) =>
          void activation.execute(
            async () =>
              unwrap(
                await client.POST(
                  '/api/v1/academic-years/{yearId}/activation',
                  {
                    headers,
                    params: { path: { yearId: id } },
                    body: {},
                  },
                ),
              ),
            { refresh: [years.refetch, calendar.refetch] },
          ),
        commands: (
          <Stack>
            <OperationForm
              fields={[
                { name: 'name', label: 'Academic year', required: true },
                dateField('startsOn', 'First day', true),
                dateField('endsOn', 'Last day', true),
              ]}
              submitLabel="Create academic year"
              successLabel="Academic year created."
              refresh={[years.refetch, calendar.refetch]}
              onSubmit={async (values) => {
                if (!operationId)
                  throw new Error('Select an operation workspace first.');
                return unwrap(
                  await client.POST('/api/v1/academic-years', {
                    headers,
                    body: {
                      operationId,
                      name: formText(values['name']).trim(),
                      startsOn: formText(values['startsOn']).trim(),
                      endsOn: formText(values['endsOn']).trim(),
                      idempotencyKey: String(values.idempotencyKey),
                    },
                  }),
                );
              }}
            />
            <OperationForm
              fields={[
                {
                  name: 'academicYearId',
                  label: 'Academic year',
                  required: true,
                  type: 'select',
                  options: yearOptions,
                },
                { name: 'name', label: 'Term', required: true },
                dateField('startsOn', 'Term starts', true),
                dateField('endsOn', 'Term ends', true),
              ]}
              submitLabel="Create term"
              successLabel="Term created."
              refresh={[years.refetch, calendar.refetch]}
              onSubmit={async (values) =>
                unwrap(
                  await client.POST('/api/v1/academic-terms', {
                    headers,
                    body: {
                      academicYearId: formText(values['academicYearId']).trim(),
                      name: formText(values['name']).trim(),
                      startsOn: formText(values['startsOn']).trim(),
                      endsOn: formText(values['endsOn']).trim(),
                      idempotencyKey: String(values.idempotencyKey),
                    },
                  }),
                )
              }
            />
            <OperationForm
              fields={[
                {
                  name: 'termId',
                  label: 'Term',
                  required: true,
                  type: 'select',
                  options: termOptions,
                },
                { name: 'code', label: 'Code', required: true },
                { name: 'title', label: 'Grading period', required: true },
                dateField('startsOn', 'Period starts', true),
                dateField('endsOn', 'Period ends', true),
              ]}
              submitLabel="Create grading period"
              successLabel="Grading period created."
              refresh={[years.refetch, calendar.refetch]}
              onSubmit={async (values) => {
                if (!operationId)
                  throw new Error('Select an operation workspace first.');
                return unwrap(
                  await client.POST('/api/v1/school-grading-periods', {
                    headers,
                    body: {
                      operationId,
                      termId: formText(values['termId']).trim(),
                      code: formText(values['code']).trim(),
                      title: formText(values['title']).trim(),
                      startsOn: formText(values['startsOn']).trim(),
                      endsOn: formText(values['endsOn']).trim(),
                      idempotencyKey: String(values.idempotencyKey),
                    },
                  }),
                );
              }}
            />
            {operationId && enrolls && years.data ? (
              <YearRollover
                operationId={operationId}
                years={years.data.items}
              />
            ) : null}
            {operationId && enrolls ? (
              <StudentsWhoLeft operationId={operationId} />
            ) : null}
            {operationId && setsUp ? (
              <ExitCodes operationId={operationId} />
            ) : null}
            {operationId && issuesRecords ? (
              <>
                <GradePointsPanel operationId={operationId} />
                <ClassCreditsPanel operationId={operationId} />
                <GraduationRequirementsPanel operationId={operationId} />
              </>
            ) : null}
          </Stack>
        ),
      }}
    />
  );
}
