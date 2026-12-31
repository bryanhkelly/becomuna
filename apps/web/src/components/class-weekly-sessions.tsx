import {
  CheckboxField,
  Notice,
  Panel,
  Stack,
  Typography,
} from '@becomuna/brentwood';
import { useEffect, useRef } from 'react';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { timeZoneLabel } from '../lib/calendar-time.js';
import { clashText } from '../lib/class-clashes.js';
import {
  chosenWeekdays,
  dateChosen,
  patternQuery,
  patternSelection,
  problemText,
  weekdayOptions,
  type PatternDate,
  type PatternQuery,
} from '../lib/class-pattern.js';
import { formatDateTime, formatTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { choiceField } from './record-choice.js';
import { formText, OperationForm } from './operation-form.js';

interface Preview {
  key: string;
  items: readonly PatternDate[];
  refetch: () => Promise<void>;
}

/** Places a class on a weekly pattern, after every date has been shown. */
export function ClassWeeklySessions({
  classId,
  organizationId,
  timeZone,
  refresh,
}: {
  classId: string;
  organizationId: string;
  timeZone: string;
  refresh: () => Promise<void>;
}) {
  const { client, context } = useApiContext();
  // The dates on screen: only what a person has seen is asked for.
  const shown = useRef<Preview | null>(null);
  const place = `In ${timeZoneLabel(timeZone)}.`;
  return (
    <Panel
      title="Add weekly sessions"
      description="Choose the days and times, look over every date, then create the sessions together."
    >
      <OperationForm
        fields={[
          choiceField(
            { name: 'calendarId', label: 'Calendar', required: true },
            organizationId,
            'class_calendar',
            { relatedId: classId },
          ),
          { name: 'title', label: 'Session title', required: true },
          {
            name: 'weekdays',
            label: 'Days of the week',
            required: true,
            wide: true,
            initialValue: [],
            validate: (value) =>
              chosenWeekdays(value).length ? undefined : 'Choose a day.',
            renderControl: ({ id, value, onChange, disabled }) => {
              const chosen = chosenWeekdays(value);
              return (
                <fieldset id={id} disabled={disabled} className="action-row">
                  {weekdayOptions.map((day) => (
                    <CheckboxField
                      key={day.value}
                      label={day.label}
                      checked={chosen.includes(day.value)}
                      onChange={(event) =>
                        onChange(
                          event.target.checked
                            ? [...chosen, day.value]
                            : chosen.filter((item) => item !== day.value),
                        )
                      }
                    />
                  ))}
                </fieldset>
              );
            },
          },
          { name: 'firstDate', label: 'From', required: true, type: 'date' },
          {
            name: 'lastDate',
            label: 'Through',
            required: true,
            type: 'date',
            validate: (value, values) =>
              formText(value) >= formText(values['firstDate'])
                ? undefined
                : 'Choose a day after the first one.',
          },
          {
            name: 'startTime',
            label: 'Starts at',
            required: true,
            type: 'time',
            description: place,
          },
          {
            name: 'endTime',
            label: 'Ends at',
            required: true,
            type: 'time',
            description: place,
            validate: (value, values) =>
              formText(value) > formText(values['startTime'])
                ? undefined
                : 'Choose a time after the start.',
          },
          {
            name: 'dates',
            label: 'Dates',
            wide: true,
            resetOn: [
              'weekdays',
              'firstDate',
              'lastDate',
              'startTime',
              'endTime',
            ],
            renderControl: ({ id, value, onChange, disabled, values }) => (
              <PatternDates
                id={id}
                classId={classId}
                query={patternQuery(values, timeZone)}
                timeZone={timeZone}
                choices={value}
                onChange={onChange}
                disabled={disabled}
                onShown={(preview) => {
                  shown.current = preview;
                }}
              />
            ),
          },
        ]}
        submitLabel="Create sessions"
        onSubmit={async (values) => {
          const query = patternQuery(values, timeZone);
          const preview = shown.current;
          if (!query || preview?.key !== JSON.stringify(query))
            throw new Error('Wait until the dates are shown.');
          const { count, skipDates, acceptedClashes } = patternSelection(
            preview.items,
            values['dates'],
          );
          if (!count) throw new Error('Choose at least one date.');
          const result = await client.PUT(
            '/api/v1/classes/{classId}/session-patterns/{patternId}',
            {
              params: {
                path: { classId, patternId: values.idempotencyKey },
              },
              headers: apiHeaders(context),
              body: {
                ...query,
                weekdays: chosenWeekdays(values['weekdays']),
                calendarId: formText(values['calendarId']),
                title: formText(values['title']),
                skipDates,
                acceptedClashes,
              },
            },
          );
          // A date changed since it was shown: show it as it is now.
          if (result.error) void preview.refetch().catch(() => undefined);
          return unwrap(result);
        }}
        renderResult={(result) => (
          <p>
            {result.sessions === 1
              ? '1 session created.'
              : `${result.sessions} sessions created.`}
          </p>
        )}
        refresh={[refresh, async () => shown.current?.refetch()]}
      />
    </Panel>
  );
}

function PatternDates({
  id,
  classId,
  query,
  timeZone,
  choices,
  onChange,
  disabled,
  onShown,
}: {
  id: string;
  classId: string;
  query: PatternQuery | undefined;
  timeZone: string;
  choices: unknown;
  onChange: (value: unknown) => void;
  disabled: boolean;
  onShown: (preview: Preview | null) => void;
}) {
  return query ? (
    <LookedUpDates
      key={JSON.stringify(query)}
      {...{
        id,
        classId,
        query,
        timeZone,
        choices,
        onChange,
        disabled,
        onShown,
      }}
    />
  ) : (
    <p id={id}>Fill in the days, dates and times to see every session.</p>
  );
}

function LookedUpDates({
  id,
  classId,
  query,
  timeZone,
  choices,
  onChange,
  disabled,
  onShown,
}: Parameters<typeof PatternDates>[0] & { query: PatternQuery }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const key = JSON.stringify(query);
  const dates = useSdkQuery(
    `${scopeKey}:class:${classId}:pattern:${key}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/session-pattern-check', {
          headers,
          signal,
          params: { path: { classId }, query },
        }),
      ),
  );
  const { data, refetch } = dates;
  useEffect(() => {
    onShown(data ? { key, items: data.items, refetch } : null);
    return () => onShown(null);
  });
  if (!data)
    return dates.error ? (
      <Notice tone="danger">
        {requestErrorMessage(dates.error, 'The dates could not be loaded.')}
      </Notice>
    ) : (
      <p id={id}>Looking up the dates.</p>
    );
  const { count } = patternSelection(data.items, choices);
  return (
    <fieldset id={id} disabled={disabled}>
      <Stack>
        <Typography as="p" role="status">
          {data.items.length
            ? `${count} of ${data.items.length} dates will get a session.`
            : 'No date falls on those days.'}
        </Typography>
        {data.items.map((item) => {
          const closed = item.clashes.some((clash) => clash.kind === 'closure');
          const notes = [
            problemText(item),
            ...item.clashes.map((clash) => clashText(clash, timeZone)),
            closed ? 'Choose this date to hold class anyway.' : undefined,
          ].filter(Boolean);
          return (
            <CheckboxField
              key={item.date}
              label={`${formatDateTime(item.startsAt, { timeZone, dateStyle: 'full' })} – ${formatTime(item.endsAt, { timeZone })}`}
              {...(notes.length ? { description: notes.join(' ') } : {})}
              checked={dateChosen(item, choices)}
              disabled={disabled || item.problem !== null}
              onChange={(event) =>
                onChange({
                  ...(typeof choices === 'object' ? choices : {}),
                  [item.date]: event.target.checked,
                })
              }
            />
          );
        })}
      </Stack>
    </fieldset>
  );
}
