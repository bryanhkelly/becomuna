import {
  Button,
  CheckboxField,
  Field,
  Grid,
  Input,
  Notice,
  Panel,
  Select,
  Stack,
  Typography,
} from '@becomuna/brentwood';
import { useEffect, useRef, useState } from 'react';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { timeZoneLabel, today } from '../lib/calendar-time.js';
import { clashText } from '../lib/class-clashes.js';
import {
  acceptedClashes,
  chosenIds,
  countOf,
  dateChoices,
  dateKey,
  datesSummary,
  isClosed,
  moveRequest,
  NO_PLAN,
  placeText,
  problemText,
  setupRequest,
  weekdayOptions,
  weeklyTimes,
  weeklyTimesProblem,
  type ClassDate,
  type DateRequest,
  type DateSetup,
  type UpcomingSession,
  type WeeklyTime,
} from '../lib/class-dates.js';
import { deliveryModes } from '../lib/curriculum-plan-import.js';
import { formatDate, formatDateTime, formatTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import {
  useClassDateSetup,
  useOpenTerms,
} from '../lib/use-class-date-setup.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { choiceField } from './record-choice.js';
import {
  formText,
  OperationForm,
  type OperationField,
} from './operation-form.js';

interface Shown {
  key: string;
  request: DateRequest;
  items: readonly ClassDate[];
  refetch: () => Promise<void>;
}

/** Sets up the dates of a class, and changes or cancels those that remain. */
export function ClassDates({
  classId,
  organizationId,
  operationId,
  timeZone,
  refresh,
}: {
  classId: string;
  organizationId: string;
  operationId: string | undefined;
  timeZone: string;
  refresh: () => Promise<void>;
}) {
  const setup = useClassDateSetup(classId);
  const { data } = setup;
  if (!data)
    return setup.error ? (
      <Notice tone="danger">
        {requestErrorMessage(
          setup.error,
          'The dates of this class could not be loaded.',
        )}
      </Notice>
    ) : (
      <Typography as="p" role="status">
        Loading the dates of this class.
      </Typography>
    );
  const shared = {
    classId,
    setup: data,
    timeZone,
    refresh: [refresh, setup.refetch],
  };
  const sessions = data.upcoming.filter((session) => session.changeable);
  return (
    <Stack>
      <SetUpDates
        {...shared}
        organizationId={organizationId}
        operationId={operationId}
      />
      {!data.upcomingComplete ? (
        <Notice tone="attention">
          Only the next {data.upcoming.length} sessions are listed.
        </Notice>
      ) : null}
      {sessions.length ? <MoveDates {...shared} sessions={sessions} /> : null}
      {sessions.length || data.upcoming.some((session) => session.planned) ? (
        <CancelDates {...shared} sessions={sessions} />
      ) : null}
    </Stack>
  );
}

interface Shared {
  classId: string;
  setup: DateSetup;
  timeZone: string;
  refresh: readonly (() => Promise<void>)[];
}

const waiting = (plan: DateSetup['plans'][number]) =>
  plan.sessions.filter((session) => !session.startsAt);

function SetUpDates({
  classId,
  setup,
  timeZone,
  refresh,
  organizationId,
  operationId,
}: Shared & { organizationId: string; operationId: string | undefined }) {
  const { client, context } = useApiContext();
  // The dates on screen: only what a person has seen is asked for.
  const shown = useRef<Shown | null>(null);
  const terms = useOpenTerms(operationId, today(timeZone)).data ?? [];
  const plans = setup.plans.filter((plan) => waiting(plan).length);
  const suggested =
    plans.find((plan) => plan.mode === setup.deliveryMode) ?? plans[0];
  const blended = setup.deliveryMode === 'blended';
  const termOf = (values: Readonly<Record<string, unknown>>) =>
    terms.find((term) => term.id === formText(values['termId']));
  // A plan whose sessions all have dates by now is no longer a choice.
  const planIn = (values: Readonly<Record<string, unknown>>) =>
    plans.find((plan) => plan.key === formText(values['planKey']));
  const requestOf = (values: Readonly<Record<string, unknown>>) =>
    setupRequest(
      { ...values, planKey: planIn(values)?.key ?? NO_PLAN },
      timeZone,
      termOf(values),
    );
  const fields: OperationField[] = [
    ...(plans.length
      ? [
          {
            name: 'planKey',
            label: 'Sessions',
            required: true,
            wide: true,
            type: 'select' as const,
            initialValue: suggested?.key ?? NO_PLAN,
            description:
              'With a plan, each date gets the next session of the course with its title, length and lessons.',
            options: [
              ...plans.map((plan) => ({
                value: plan.key,
                label: `Plan of the course, ${(deliveryModes[plan.mode] ?? plan.mode).toLowerCase()}: ${countOf(waiting(plan).length, 'session')} without a date`,
              })),
              { value: NO_PLAN, label: 'No plan' },
            ],
          },
        ]
      : []),
    ...(terms.length
      ? [
          {
            name: 'termId',
            label: 'Within a term (optional)',
            type: 'select' as const,
            options: terms.map((term) => ({
              value: term.id,
              label: `${term.name}, ${formatDate(term.startsOn)} – ${formatDate(term.endsOn)}`,
            })),
          },
        ]
      : []),
    {
      name: 'firstDate',
      label: 'First day',
      required: true,
      type: 'date',
      validate: (value, values) => {
        const term = termOf(values);
        return term &&
          (formText(value) < term.startsOn || formText(value) > term.endsOn)
          ? 'Choose a day in the term.'
          : undefined;
      },
    },
    weeklyTimesField({ blended, timeZone, needsEnd: (v) => !planIn(v) }),
    {
      name: 'sessions',
      label: 'Number of sessions (optional)',
      type: 'number',
      description: plans.length
        ? 'Left empty, every planned session gets a date.'
        : 'Fill in this or the last day.',
      validate: (value, values) => {
        if (value === '')
          return planIn(values) ||
            formText(values['lastDate']) ||
            formText(values['termId'])
            ? undefined
            : 'Fill in the number of sessions or the last day.';
        const amount = Number(value);
        return Number.isInteger(amount) && amount >= 1 && amount <= 200
          ? undefined
          : 'Enter a whole number from 1 to 200.';
      },
    },
    {
      name: 'lastDate',
      label: 'Last day (optional)',
      type: 'date',
      validate: (value, values) =>
        !value || formText(value) >= formText(values['firstDate'])
          ? undefined
          : 'Choose a day after the first one.',
    },
    ...(setup.deliveryMode === 'online_live'
      ? []
      : [
          choiceField(
            { name: 'spaceId', label: 'Room (optional)' },
            organizationId,
            'class_room',
            { relatedId: classId },
          ),
        ]),
    {
      name: 'title',
      label: 'Title without a plan (optional)',
      description: 'Left empty, the sessions are called like the class.',
    },
    datesField({
      classId,
      timeZone,
      requestOf,
      wantedOf: (values) => {
        const plan = planIn(values);
        return plan ? { planned: waiting(plan).length } : {};
      },
      onShown: (next) => {
        shown.current = next;
      },
      resetOn: [
        'planKey',
        'termId',
        'firstDate',
        'lastDate',
        'sessions',
        'times',
        'spaceId',
      ],
    }),
  ];
  return (
    <Panel
      title="Set up dates"
      description="Choose the days and times, look over every date, then create the sessions together. Closed days are left out."
    >
      <OperationForm
        fields={fields}
        submitLabel="Create sessions"
        successLabel="Sessions created."
        onSubmit={async (values) => {
          const preview = onScreen(shown.current, requestOf(values), values);
          const dates = preview.items
            .filter((item) => item.chosen)
            .map(({ date, startTime, plannedSession }) => ({
              date,
              startTime,
              ...(plannedSession ? { plannedSession } : {}),
            }));
          if (!dates.length) throw new Error('Choose at least one date.');
          const { slots, planKey, spaceId } = preview.request;
          const title = formText(values['title']).trim();
          const result = await client.PUT(
            '/api/v1/classes/{classId}/session-patterns/{patternId}',
            {
              params: { path: { classId, patternId: values.idempotencyKey } },
              headers: apiHeaders(context),
              body: {
                slots,
                dates,
                timezone: timeZone,
                ...(title ? { title } : {}),
                ...(planKey ? { planKey } : {}),
                ...(spaceId ? { spaceId } : {}),
                acceptedClashes: acceptedClashes(preview.items),
              },
            },
          );
          // Something changed since it was shown: show it as it is now.
          if (result.error) void preview.refetch().catch(() => undefined);
          return unwrap(result);
        }}
        renderResult={(result) => (
          <p>{countOf(result.sessions, 'session')} added to the calendar.</p>
        )}
        refresh={[...refresh, async () => shown.current?.refetch()]}
      />
    </Panel>
  );
}

function MoveDates({
  classId,
  setup,
  timeZone,
  refresh,
  sessions,
}: Shared & { sessions: readonly UpcomingSession[] }) {
  const { client, context } = useApiContext();
  const shown = useRef<Shown | null>(null);
  const requestOf = (values: Readonly<Record<string, unknown>>) =>
    moveRequest(values, timeZone);
  return (
    <Panel
      title="Move the sessions that remain"
      description="Sessions keep their order, lessons and room. Everyone in the class gets one notice."
    >
      <OperationForm
        fields={[
          sessionsField(sessions, timeZone),
          {
            name: 'firstDate',
            label: 'New first day',
            required: true,
            type: 'date',
          },
          weeklyTimesField({
            blended: setup.deliveryMode === 'blended',
            timeZone,
            needsEnd: () => false,
            label: 'New days and times',
            endHint: 'Left empty, a session stays as long as it is.',
            noPlace: 'As it is',
          }),
          datesField({
            classId,
            timeZone,
            requestOf,
            wantedOf: (values) => ({
              moving: chosenIds(values['sessionIds']).length,
            }),
            onShown: (next) => {
              shown.current = next;
            },
            resetOn: ['sessionIds', 'firstDate', 'times'],
          }),
        ]}
        submitLabel="Move sessions"
        successLabel="Sessions moved."
        onSubmit={async (values) => {
          const preview = onScreen(shown.current, requestOf(values), values);
          const moves = preview.items.flatMap((item) =>
            item.chosen && item.sessionId && item.movesFrom && item.movesFromEnd
              ? [
                  {
                    sessionId: item.sessionId,
                    date: item.date,
                    startTime: item.startTime,
                    expectedStart: item.movesFrom,
                    expectedEnd: item.movesFromEnd,
                  },
                ]
              : [],
          );
          if (moves.length !== preview.request.sessionIds?.length)
            throw new Error(
              'Not every session has a new date. Choose another day or time.',
            );
          const result = await client.POST(
            '/api/v1/classes/{classId}/date-changes',
            {
              params: { path: { classId } },
              headers: apiHeaders(context),
              body: {
                slots: preview.request.slots,
                sessions: moves,
                timezone: timeZone,
                acceptedClashes: acceptedClashes(preview.items),
              },
            },
          );
          if (result.error) void preview.refetch().catch(() => undefined);
          return unwrap(result);
        }}
        renderResult={(result) => (
          <p>{countOf(result.changed, 'session')} changed.</p>
        )}
        refresh={refresh}
      />
    </Panel>
  );
}

function CancelDates({
  classId,
  setup,
  timeZone,
  refresh,
  sessions,
}: Shared & { sessions: readonly UpcomingSession[] }) {
  const { client, context } = useApiContext();
  const planned = setup.plans.some((plan) =>
    plan.sessions.some((session) => session.startsAt),
  );
  return (
    <Panel
      title="Cancel sessions"
      description="Cancelled sessions leave the calendar and give their room back. Everyone in the class gets one notice."
    >
      <OperationForm
        fields={[
          { ...sessionsField(sessions, timeZone), required: false },
          ...(planned
            ? [
                {
                  name: 'moveLessons',
                  label:
                    'Move the planned lessons along to the sessions that remain',
                  type: 'checkbox' as const,
                  wide: true,
                  description:
                    'Without this, every other session keeps its lessons. You can also choose only this, such as after a closed day.',
                },
              ]
            : []),
        ]}
        after={({ values }) =>
          values['moveLessons'] ? (
            <LessonOrder
              classId={classId}
              cancelled={chosenIds(values['sessionIds'])}
              timeZone={timeZone}
            />
          ) : null
        }
        submitLabel="Cancel sessions"
        submitTone="danger"
        confirm={(values) => {
          const chosen = chosenIds(values['sessionIds']).length;
          return chosen
            ? {
                title: `Cancel ${countOf(chosen, 'session')}?`,
                description:
                  'They leave the calendar, give their room back, and everyone in the class is told. A cancelled session cannot be brought back; you would plan a new one.',
              }
            : undefined;
        }}
        successLabel="Changes saved."
        onSubmit={async (values) => {
          const cancelled = new Set(chosenIds(values['sessionIds']));
          const moveLessons = Boolean(values['moveLessons']);
          if (!cancelled.size && !moveLessons)
            throw new Error('Choose at least one session.');
          return unwrap(
            await client.POST('/api/v1/classes/{classId}/date-cancellations', {
              params: { path: { classId } },
              headers: apiHeaders(context),
              body: {
                moveLessons,
                sessions: sessions
                  .filter((session) => cancelled.has(session.sessionId))
                  .map((session) => ({
                    sessionId: session.sessionId,
                    expectedStart: session.startsAt,
                    expectedEnd: session.endsAt,
                  })),
              },
            }),
          );
        }}
        renderResult={(result) => (
          <p>
            {[
              `${countOf(result.cancelled, 'session')} cancelled.`,
              result.lessonsMoved
                ? `Lessons moved in ${countOf(result.lessonsMoved, 'session')}.`
                : '',
              result.withoutDate
                ? `${countOf(result.withoutDate, 'planned session')} without a date. Give them one under Set up dates.`
                : '',
            ]
              .filter(Boolean)
              .join(' ')}
          </p>
        )}
        refresh={refresh}
      />
    </Panel>
  );
}

/** Where each planned session goes when lessons move along. */
function LessonOrder({
  classId,
  cancelled,
  timeZone,
}: {
  classId: string;
  cancelled: readonly string[];
  timeZone: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const order = useSdkQuery(
    `${scopeKey}:class:${classId}:lesson-order:${cancelled.join()}`,
    async (signal) =>
      unwrap(
        await client.POST('/api/v1/classes/{classId}/lesson-order-checks', {
          headers,
          signal,
          params: { path: { classId } },
          body: { cancelSessionIds: [...cancelled] },
        }),
      ),
  );
  if (!order.data)
    return order.error ? (
      <Notice tone="danger">
        {requestErrorMessage(order.error, 'The new order could not be loaded.')}
      </Notice>
    ) : (
      <Typography as="p" role="status">
        Looking up the new order.
      </Typography>
    );
  return (
    <Notice tone="info">
      <ul aria-label="Lessons after this change">
        {order.data.items.map((item) => (
          <li key={item.plannedSession}>
            {item.title}:{' '}
            {item.startsAt
              ? `${formatDateTime(item.startsAt, { timeZone })}${item.moves ? '' : ' (stays)'}`
              : 'no date left'}
          </li>
        ))}
      </ul>
    </Notice>
  );
}

/** The dates on screen, when they are the ones the form asks for. */
function onScreen(
  shown: Shown | null,
  request: DateRequest | undefined,
  values: Readonly<Record<string, unknown>>,
): Shown {
  if (
    !request ||
    !shown ||
    shown.key !==
      JSON.stringify({ ...request, ...dateChoices(values['dates']) })
  )
    throw new Error('Wait until the dates are shown.');
  return shown;
}

function sessionsField(
  sessions: readonly UpcomingSession[],
  timeZone: string,
): OperationField<'sessionIds'> {
  return {
    name: 'sessionIds',
    label: 'Which sessions',
    required: true,
    wide: true,
    initialValue: [],
    validate: (value) =>
      chosenIds(value).length ? undefined : 'Choose at least one session.',
    renderControl: ({ id, value, onChange, disabled }) => {
      const chosen = chosenIds(value);
      return (
        <fieldset id={id} disabled={disabled}>
          <Stack>
            <Select
              aria-label="Choose every session from a day on"
              value=""
              disabled={disabled}
              onChange={(event) => {
                const from = sessions.findIndex(
                  (session) => session.sessionId === event.target.value,
                );
                if (from >= 0)
                  onChange(
                    sessions.slice(from).map((session) => session.sessionId),
                  );
              }}
            >
              <option value="">Choose every session from…</option>
              {sessions.map((session) => (
                <option key={session.sessionId} value={session.sessionId}>
                  {formatDateTime(session.startsAt, { timeZone })}
                </option>
              ))}
            </Select>
            {sessions.map((session) => (
              <CheckboxField
                key={session.sessionId}
                label={`${formatDateTime(session.startsAt, { timeZone })} – ${formatTime(session.endsAt, { timeZone })}: ${session.title}`}
                description={[
                  placeText(session.place),
                  session.room,
                  session.lessons.join(', '),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                checked={chosen.includes(session.sessionId)}
                disabled={disabled}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...chosen, session.sessionId]
                      : chosen.filter((item) => item !== session.sessionId),
                  )
                }
              />
            ))}
          </Stack>
        </fieldset>
      );
    },
  };
}

function weeklyTimesField({
  blended,
  timeZone,
  needsEnd,
  label = 'Days and times',
  endHint = 'Left empty, a session is as long as the course plans it.',
  noPlace = 'Not said',
}: {
  blended: boolean;
  timeZone: string;
  needsEnd: (values: Readonly<Record<string, unknown>>) => boolean;
  label?: string;
  endHint?: string;
  noPlace?: string;
}): OperationField<'times'> {
  return {
    name: 'times',
    label,
    required: true,
    wide: true,
    description: `In ${timeZoneLabel(timeZone)}. A day can have more than one session.`,
    initialValue: [{ weekday: 1, startTime: '', endTime: '', place: '' }],
    validate: (value, values) => weeklyTimesProblem(value, needsEnd(values)),
    renderControl: ({ id, value, onChange, disabled, values }) => {
      const times = weeklyTimes(value);
      const change = (place: number, next: Partial<WeeklyTime>) =>
        onChange(
          times.map((time, index) =>
            index === place ? { ...time, ...next } : time,
          ),
        );
      const last = times.at(-1);
      const optionalEnd = !needsEnd(values);
      return (
        <fieldset id={id} disabled={disabled}>
          <Stack>
            {times.map((time, place) => (
              <Grid key={place} columns={blended ? 4 : 3}>
                <Field label="Day">
                  <Select
                    id={`${id}-day-${place}`}
                    value={String(time.weekday)}
                    onChange={(event) =>
                      change(place, { weekday: Number(event.target.value) })
                    }
                  >
                    {weekdayOptions.map((day) => (
                      <option key={day.value} value={day.value}>
                        {day.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Starts at">
                  <Input
                    id={`${id}-start-${place}`}
                    type="time"
                    value={time.startTime}
                    onChange={(event) =>
                      change(place, { startTime: event.target.value })
                    }
                  />
                </Field>
                <Field
                  label={optionalEnd ? 'Ends at (optional)' : 'Ends at'}
                  {...(optionalEnd && place === 0
                    ? { description: endHint }
                    : {})}
                >
                  <Input
                    id={`${id}-end-${place}`}
                    type="time"
                    value={time.endTime}
                    onChange={(event) =>
                      change(place, { endTime: event.target.value })
                    }
                  />
                </Field>
                {blended ? (
                  <Field label="Where">
                    <Select
                      id={`${id}-place-${place}`}
                      value={time.place}
                      onChange={(event) =>
                        change(place, { place: event.target.value })
                      }
                    >
                      <option value="">{noPlace}</option>
                      <option value="in_person">In person</option>
                      <option value="online">Online</option>
                    </Select>
                  </Field>
                ) : null}
              </Grid>
            ))}
            <div className="action-row">
              <Button
                type="button"
                variant="outline"
                disabled={disabled || times.length >= 28}
                onClick={() =>
                  onChange([
                    ...times,
                    {
                      startTime: '',
                      endTime: '',
                      place: '',
                      ...last,
                      weekday: ((last?.weekday ?? 0) % 7) + 1,
                    },
                  ])
                }
              >
                Add a time
              </Button>
              {times.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => onChange(times.slice(0, -1))}
                >
                  Remove the last time
                </Button>
              ) : null}
            </div>
          </Stack>
        </fieldset>
      );
    },
  };
}

function datesField({
  classId,
  timeZone,
  requestOf,
  wantedOf,
  onShown,
  resetOn,
}: {
  classId: string;
  timeZone: string;
  requestOf: (
    values: Readonly<Record<string, unknown>>,
  ) => DateRequest | undefined;
  wantedOf: (values: Readonly<Record<string, unknown>>) => {
    planned?: number;
    moving?: number;
  };
  onShown: (shown: Shown | null) => void;
  resetOn: readonly string[];
}): OperationField<'dates'> {
  return {
    name: 'dates',
    label: 'Dates',
    wide: true,
    resetOn,
    renderControl: ({ id, value, onChange, disabled, values }) => {
      const request = requestOf(values);
      return request ? (
        <Dates
          key={JSON.stringify(request)}
          id={id}
          classId={classId}
          timeZone={timeZone}
          request={request}
          wanted={wantedOf(values)}
          choices={value}
          onChange={onChange}
          disabled={disabled}
          onShown={onShown}
        />
      ) : (
        <p id={id}>Fill in the days and times to see every date.</p>
      );
    },
  };
}

function Dates({
  id,
  classId,
  timeZone,
  request,
  wanted,
  choices,
  onChange,
  disabled,
  onShown,
}: {
  id: string;
  classId: string;
  timeZone: string;
  request: DateRequest;
  wanted: { planned?: number; moving?: number };
  choices: unknown;
  onChange: (value: unknown) => void;
  disabled: boolean;
  onShown: (shown: Shown | null) => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  // A date somebody leaves out passes its planned session to the next one, so
  // the server answers again with every choice.
  const body = { ...request, ...dateChoices(choices) };
  const key = JSON.stringify(body);
  const dates = useSdkQuery(
    `${scopeKey}:class:${classId}:dates:${key}`,
    async (signal) =>
      unwrap(
        await client.POST('/api/v1/classes/{classId}/date-checks', {
          headers,
          signal,
          params: { path: { classId } },
          body,
        }),
      ),
  );
  const { data, refetch } = dates;
  // The list stays in place while it is looked up again.
  const [kept, setKept] = useState(data);
  if (data && data !== kept) setKept(data);
  useEffect(() => {
    onShown(data ? { key, request, items: data.items, refetch } : null);
    return () => onShown(null);
  });
  if (dates.error)
    return (
      <Notice tone="danger">
        {requestErrorMessage(dates.error, 'The dates could not be loaded.')}
      </Notice>
    );
  const items = (data ?? kept)?.items;
  if (!items) return <p id={id}>Looking up the dates.</p>;
  return (
    <fieldset id={id} disabled={disabled}>
      <Stack>
        <Typography as="p" role="status">
          {data ? datesSummary(items, wanted) : 'Looking up the dates.'}
        </Typography>
        {items.map((item) => {
          const about = item.chosen
            ? [item.title, placeText(item.place), item.lessons.join(', ')]
                .filter(Boolean)
                .join(' · ')
            : '';
          const notes = [
            about ? `${about}.` : undefined,
            item.chosen && item.movesFrom
              ? `Now ${formatDateTime(item.movesFrom, { timeZone })}.`
              : undefined,
            item.chosen && item.minutes && item.minutes !== minutesOf(item)
              ? `The course plans ${item.minutes} minutes.`
              : undefined,
            problemText(item),
            ...item.clashes.map((clash) => clashText(clash, timeZone)),
            isClosed(item) && !item.chosen
              ? 'Choose this date to hold class anyway.'
              : undefined,
          ].filter(Boolean);
          return (
            <CheckboxField
              key={dateKey(item)}
              label={`${formatDateTime(item.startsAt, { timeZone, dateStyle: 'full' })} – ${formatTime(item.endsAt, { timeZone })}`}
              {...(notes.length ? { description: notes.join(' ') } : {})}
              checked={item.chosen}
              disabled={disabled || item.problem !== null}
              onChange={(event) =>
                onChange({
                  ...(typeof choices === 'object' ? choices : {}),
                  [dateKey(item)]: event.target.checked,
                })
              }
            />
          );
        })}
      </Stack>
    </fieldset>
  );
}

const minutesOf = (item: ClassDate) =>
  (Date.parse(item.endsAt) - Date.parse(item.startsAt)) / 60_000;
