import { Notice, Panel, RecordFacts, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  refreshClassGradebook,
  refreshGradePreviews,
} from '../lib/class-grade-queries.js';
import { gradeCategoriesText } from '../lib/grade-categories.js';
import {
  gradeBandsText,
  gradingSettingsFrom,
  missingWorkText,
  parseGradeBands,
  waitingWorkFields,
} from '../lib/grading.js';
import {
  localDateTimeInput,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import {
  classPlannedWorkKey,
  useClassPlannedWork,
} from '../lib/planned-work.js';
import { invalidateSdkQuery, useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { gradeCategoryFields } from './grade-category-fields.js';
import { MissingWorkSettings } from './missing-work-settings.js';
import { formText, OperationForm } from './operation-form.js';

const path = '/api/v1/classes/{classId}/class-result';

/** How the class works out a result for noncredit learners. It is never an
 * official academic grade. */
export function ClassResultSetup({
  classId,
  onSaved,
}: {
  classId: string;
  onSaved: () => Promise<void>;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const setup = useSdkQuery(
    `${scopeKey}:class-result:${classId}`,
    async (signal) =>
      unwrap(
        await client.GET(path, {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
  );
  const refreshGrades = async () => {
    await Promise.all([
      refreshClassGradebook(scopeKey, classId),
      refreshGradePreviews(scopeKey, classId),
      invalidateSdkQuery(classPlannedWorkKey(scopeKey, classId)),
    ]);
  };
  const planned = useClassPlannedWork(classId);
  const data = setup.data;
  if (setup.error instanceof Error)
    return <Notice tone="danger">{setup.error.message}</Notice>;
  // Only the first read of the plan holds the form back. A later one runs when
  // the form is saved, and hiding the form then would lose its confirmation.
  if (!data || (planned.loading && !planned.data && !planned.error))
    return <p>Loading the class result.</p>;
  // A class that has no result yet starts from what its course plans.
  const grading = data.checkpointId ? null : planned.data?.grading;
  const bands = data.bands.length ? data.bands : (grading?.bands ?? []);
  const settings =
    data.settings ??
    (data.defaultsLocked ? undefined : grading?.settings) ??
    data.defaultSettings;
  const missingWork = (
    <MissingWorkSettings
      classId={classId}
      result={data}
      refresh={async () => {
        await Promise.all([setup.refetch(), refreshGrades()]);
      }}
    />
  );
  if (data.institutionManaged)
    return (
      <Stack>
        <Notice tone="info">
          Your institution sets how this class is graded.
        </Notice>
        {missingWork}
      </Stack>
    );
  return (
    <Stack>
      <Panel
        title="Class result"
        description="How this class works out a result for learners who are not taking it for credit. It is not an official academic grade."
      >
        {grading && !data.defaultsLocked ? (
          <Notice tone="info">
            These choices start from what the class’s course plans. Saving also
            sets its rule for missing work, which you can change below.{' '}
            {missingWorkText(settings)}.
          </Notice>
        ) : null}
        {data.finalized ? (
          <>
            <RecordFacts
              columns={3}
              items={[
                { label: 'Name', value: data.title ?? 'Class result' },
                {
                  label: 'Work counted',
                  value:
                    data.startsAt && data.endsAt
                      ? `${formatDateTime(data.startsAt)} to ${formatDateTime(data.endsAt)}`
                      : 'Not set',
                },
                {
                  label: 'Results',
                  value: data.bands
                    .map((band) => `${band.label}: ${band.minPercent}%`)
                    .join(' · '),
                },
                {
                  label: 'How the grade adds up',
                  value: gradeCategoriesText(settings),
                },
              ]}
            />
            <Notice tone="info">
              A learner has a final result, so these rules can no longer change.
            </Notice>
          </>
        ) : (
          <OperationForm
            fields={[
              {
                name: 'title',
                label: 'Name of the result',
                required: true,
                initialValue: data.title ?? 'Class result',
              },
              {
                name: 'bands',
                label: 'Results and their lowest percentage',
                description:
                  'One per line, such as "Pass: 70". Include one that starts at 0.',
                type: 'textarea',
                required: true,
                initialValue: bands.length
                  ? gradeBandsText(bands)
                  : 'Pass: 70\nNot yet: 0',
              },
              {
                name: 'startsAt',
                label: 'Count work due from',
                type: 'datetime-local',
                required: true,
                ...(data.startsAt
                  ? { initialValue: localDateTimeInput(data.startsAt) }
                  : {}),
              },
              {
                name: 'endsAt',
                label: 'Count work due before',
                type: 'datetime-local',
                required: true,
                ...(data.endsAt
                  ? { initialValue: localDateTimeInput(data.endsAt) }
                  : {}),
              },
              ...(data.defaultsLocked
                ? []
                : [
                    ...waitingWorkFields(settings),
                    ...gradeCategoryFields(settings),
                  ]),
            ]}
            submitLabel="Save class result"
            successLabel="Class result saved."
            renderResult={() => null}
            refresh={[setup.refetch, onSaved, refreshGrades]}
            onSubmit={async (values) =>
              unwrap(
                await client.POST(path, {
                  headers,
                  params: { path: { classId } },
                  body: {
                    title: formText(values['title']).trim(),
                    bands: parseGradeBands(formText(values['bands'])),
                    startsAt: localDateTimeInstant(values['startsAt']),
                    endsAt: localDateTimeInstant(values['endsAt']),
                    ...(data.defaultsLocked
                      ? {}
                      : {
                          settings: gradingSettingsFrom({
                            ...settings,
                            ...values,
                          }),
                        }),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              )
            }
          />
        )}
        {data.defaultsLocked && !data.finalized ? (
          <Notice tone="info">
            Your organization or program sets how the grade adds up, and how
            work without a grade or a due date counts.{' '}
            {gradeCategoriesText(settings)}.
          </Notice>
        ) : null}
      </Panel>
      {missingWork}
    </Stack>
  );
}
