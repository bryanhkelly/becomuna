import { Notice, Panel, Stack } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  gradingSettingsFrom,
  missingWorkFields,
  missingWorkText,
  recordingDays,
} from '../lib/grading.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

type ClassResult =
  paths['/api/v1/classes/{classId}/class-result']['get']['responses'][200]['content']['application/json'];

/** Why this class cannot choose how missing work counts, if it cannot. */
function countingFixed(result: ClassResult): string | undefined {
  if (result.institutionManaged)
    return 'Your institution sets how missing work counts in this class.';
  if (result.finalized)
    return 'A learner has a final result, so how missing work counts can no longer change.';
  if (result.defaultsLocked)
    return 'Your organization or program sets how missing work counts.';
  if (!result.checkpointId)
    return 'Save the class result above to choose how missing work counts.';
  return undefined;
}

/** When work becomes missing, whether that is recorded, and how it counts. */
export function MissingWorkSettings({
  classId,
  result,
  refresh,
}: {
  classId: string;
  result: ClassResult;
  refresh: () => Promise<void>;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const params = { path: { classId } };
  const rule = useSdkQuery(
    `${scopeKey}:missing-work-rule:${classId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/missing-work-rule', {
          headers,
          signal,
          params,
        }),
      ),
  );
  if (rule.error instanceof Error)
    return <Notice tone="danger">{rule.error.message}</Notice>;
  if (!rule.data) return <p>Loading missing work settings.</p>;
  const { active, afterHours, since, setByName } = rule.data;
  const settings = result.settings ?? result.defaultSettings;
  const fixed = countingFixed(result);
  const recordedAfter = recordingDays(afterHours);
  const differs =
    active &&
    !fixed &&
    settings.missing !== 'block' &&
    recordedAfter !== settings.missingGraceDays;
  const { startsAt, endsAt } = result;
  return (
    <Panel
      title="Missing work"
      description="When work with nothing handed in becomes missing, whether that is recorded for you, and how it counts. You can always excuse, score or reopen it."
    >
      <Stack>
        {fixed ? (
          <Notice tone="info">
            {fixed}
            {result.institutionManaged ? '' : ` ${missingWorkText(settings)}.`}
          </Notice>
        ) : null}
        {active && since ? (
          <p>
            Recorded automatically since {formatDateTime(since)}
            {setByName ? `, in the name of ${setByName}` : ''}.
          </p>
        ) : null}
        {differs ? (
          <Notice tone="attention">
            Work is recorded as missing after {recordedAfter} days but counts as
            missing after {settings.missingGraceDays}. Saving uses one number
            for both.
          </Notice>
        ) : null}
        <OperationForm
          draftKey={fixed ? 'recording' : 'recording-and-counting'}
          fields={[
            ...missingWorkFields(
              {
                ...settings,
                missingGraceDays: active
                  ? recordedAfter
                  : settings.missingGraceDays,
              },
              !fixed,
            ),
            {
              name: 'record',
              label: 'Record missing assignments automatically',
              type: 'checkbox',
              initialValue: active,
              description:
                'Covers assignments due after you turn this on. Each is recorded in your name, and the learner and their guardians are notified.',
            },
          ]}
          submitLabel="Save missing work settings"
          successLabel="Missing work settings saved."
          renderResult={() => null}
          refresh={[rule.refetch, refresh]}
          onSubmit={async (values) => {
            const record = values['record'] === true;
            const days = Number(values['missingGraceDays'] ?? 0);
            // Turning it off keeps the last wait, which no longer applies.
            const recording = {
              active: record,
              afterHours: record ? days * 24 : afterHours,
            };
            if (fixed || !startsAt || !endsAt)
              return unwrap(
                await client.PUT(
                  '/api/v1/classes/{classId}/missing-work-rule',
                  {
                    headers,
                    params,
                    body: recording,
                  },
                ),
              );
            return unwrap(
              await client.POST('/api/v1/classes/{classId}/class-result', {
                headers,
                params,
                body: {
                  title: result.title ?? 'Class result',
                  bands: result.bands,
                  startsAt,
                  endsAt,
                  settings: gradingSettingsFrom({ ...settings, ...values }),
                  // Entries are recorded in the name of whoever last changed
                  // this, so an unchanged choice is left alone.
                  ...(record === active && recording.afterHours === afterHours
                    ? {}
                    : { recordMissing: recording }),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              }),
            );
          }}
        />
      </Stack>
    </Panel>
  );
}
