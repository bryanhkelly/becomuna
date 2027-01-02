import {
  addDays,
  clockAt,
  dayLabel,
  dayOf,
  isDay,
  monthStart,
  timeZoneLabel,
  today,
  workspaceTimeZone,
} from '../lib/calendar-time.js';
import { useAddressNames } from '../lib/use-address-name.js';
import {
  type QueryViewState,
  type ScheduleColor,
  type ScheduleEntry,
} from '@becomuna/brentwood';
import {
  type CalendarCreateForm,
  type NewPersonalAppointmentDraft,
  type OrganizationEventDraft,
  type SchoolClosureKind,
  CalendarPage as CalendarSurface,
  type CalendarCreateOption,
  type CalendarEntryDetail,
  type CalendarSource,
  type CalendarView,
} from '@becomuna/brentwood/pages';
import {
  hasWorkspaceExperience,
  iterateCollection,
  loadPersonalCalendar,
  type PersonalCalendarEvent,
  type PersonalCalendarSource,
} from '@becomuna/sdk';
import { useEffect, useRef, useState } from 'react';
import {
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
  type Location,
} from 'react-router-dom';
import { calendarFeedAddress } from '../lib/calendar-feed.js';
import { formText } from '../components/operation-form.js';
import { AppointmentInvitees } from '../components/appointment-invitees.js';
import { useAppointmentCreate } from '../components/appointment-create.js';
import { useMeetingLaunch } from '../components/meeting-launch-button.js';
import {
  accountCalendarKey,
  appointmentResponseLabel,
  useAppointmentEditor,
  type AppointmentReply,
} from '../lib/appointment-editor.js';
import { seriesLabel } from '../lib/calendar-series.js';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import {
  calendarOccurrence,
  downloadCalendar,
} from '../lib/calendar-download.js';
import {
  calendarEntryKey,
  calendarEntryPath,
  calendarEventDestination,
  calendarRelatedLinks,
  findCalendarEntry,
  workspaceCalendarEntry,
} from '../lib/calendar-navigation.js';
import { workspaceCalendarSourceLabel } from '../lib/calendar-projections.js';
import { calendarSources } from '../lib/calendar-sources.js';
import { webConfiguration } from '../lib/config.js';
import { formatDateTime, viewerTimeZone } from '../lib/format.js';
import type { OperationField } from '../lib/operation-draft.js';
import {
  eventPurposes,
  eventVisibilities,
  organizationCalendarEntry,
} from '../lib/organization-events.js';
import { usePageDraft } from '../lib/page-draft.js';
import { usePageForm } from '../lib/page-form.js';
import { commandState, queryView } from '../lib/page-state.js';
import {
  accountCalendarDestination,
  accountCalendarEntry,
  type AccountCalendarSource,
  calendarTimeErrors,
  defaultAppointmentStart,
  localDateTimeInstant,
  monthCalendarGrid,
  personalCalendarMonth,
  personalCalendarWeek,
  proposedAppointment,
  proposedChange,
} from '../lib/personal-calendar.js';
import {
  meetingAvailability,
  type MeetingAvailability,
} from '../lib/meeting-availability.js';
import { roomNotOpen } from '../lib/online-class.js';
import { classroomJoinPathForRun } from '../lib/classroom-code.js';
import { useOnlineRun } from '../lib/online-join.js';
import { useSessionMeeting } from '../lib/session-meeting.js';
import { recordPath } from '../lib/record-routes.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import {
  closureKindLabel,
  schoolCalendarRange,
  schoolPeriodLabel,
} from '../lib/school-calendar.js';
import { urlChoice } from '../lib/url-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import {
  MeetingHostPicker,
  type MeetingHost,
} from '../components/meeting-host-picker.js';
import { wholeBetween } from '../lib/whole-number.js';

/** The calendars a person can show or hide, in the order the sidebar lists them. */
const sourceCatalog = [
  { id: 'classes', label: 'Classes', color: 'learning' },
  { id: 'teaching', label: 'Teaching', color: 'service' },
  { id: 'due', label: 'Due dates', color: 'assessment' },
  { id: 'conferences', label: 'Conferences', color: 'conference' },
  { id: 'events', label: 'Community events', color: 'community' },
  { id: 'organization', label: 'Organization events', color: 'study' },
  { id: 'personal', label: 'Personal', color: 'personal' },
  { id: 'observances', label: 'School calendar', color: 'observance' },
] as const satisfies readonly {
  id: string;
  label: string;
  color: ScheduleColor;
}[];

type SourceGroup = (typeof sourceCatalog)[number]['id'];

const sourceGroup: Record<
  AccountCalendarSource | PersonalCalendarSource,
  SourceGroup
> = {
  learning: 'classes',
  family: 'classes',
  teaching: 'teaching',
  facilitation: 'teaching',
  supervision: 'teaching',
  due: 'due',
  conference: 'conferences',
  event: 'events',
  personal: 'personal',
  closure: 'observances',
};

const accountSources: readonly AccountCalendarSource[] = [
  'learning',
  'teaching',
  'event',
  'conference',
  'supervision',
  'personal',
  'closure',
  'due',
  'family',
];

const views: readonly CalendarView[] = ['month', 'week', 'day', 'agenda'];

const purposeOptions = eventPurposes.map(([value, label]) => ({
  value,
  label,
}));
const visibilityOptions = eventVisibilities.map(([value, label]) => ({
  value,
  label,
}));

const emptyEventDraft: OrganizationEventDraft = {
  title: '',
  purpose: 'community',
  visibility: 'public',
  description: '',
  start: '',
  end: '',
  repeat: 'none',
  interval: '1',
  count: '6',
};

const eventFields: readonly OperationField[] = [
  { name: 'title', label: 'Title', required: true },
  {
    name: 'purpose',
    label: 'Kind',
    type: 'select',
    required: true,
    options: purposeOptions,
  },
  {
    name: 'visibility',
    label: 'Who can see it',
    type: 'select',
    required: true,
    options: visibilityOptions,
  },
  { name: 'description', label: 'Description', type: 'textarea' },
  {
    name: 'start',
    label: 'Start (local time)',
    type: 'datetime-local',
    required: true,
    validate: (value) => calendarTimeErrors(value).start,
  },
  {
    name: 'end',
    label: 'End (local time)',
    type: 'datetime-local',
    required: true,
    validate: (value, values) => calendarTimeErrors(values['start'], value).end,
  },
  {
    name: 'repeat',
    label: 'Repeats',
    type: 'select',
    options: [
      { value: 'none', label: 'Does not repeat' },
      { value: 'daily', label: 'Daily' },
      { value: 'weekly', label: 'Weekly' },
      { value: 'monthly', label: 'Monthly' },
    ],
  },
  {
    name: 'interval',
    label: 'Every',
    type: 'number',
    validate: (value, values) =>
      values['repeat'] === 'none' || wholeBetween(value, 1, 12)
        ? undefined
        : 'Enter a whole number from 1 to 12.',
  },
  {
    name: 'count',
    label: 'Number of events',
    type: 'number',
    validate: (value, values) =>
      values['repeat'] === 'none' || wholeBetween(value, 2, 52)
        ? undefined
        : 'Enter a whole number from 2 to 52.',
  },
];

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

/** Each calendar date from `startsOn` to `endsOn` inside the visible range. */
function daysWithin(
  startsOn: string,
  endsOn: string,
  from: string,
  to: string,
) {
  const days: string[] = [];
  let day = startsOn < from ? from : startsOn;
  while (day <= endsOn && day < to && days.length < 62) {
    days.push(day);
    day = addDays(day, 1);
  }
  return days;
}

/** Several reads as one calendar state: any failure is shown, never an empty calendar. */
function combinedState(
  queries: readonly { loading: boolean; error: unknown; data: unknown }[],
): QueryViewState {
  const failed = queries.find(
    (query) => query.error != null && query.data === undefined,
  );
  if (failed)
    return queryView(
      failed,
      'Loading your calendar.',
      'The calendar could not be loaded.',
    );
  return queries.some((query) => query.loading && query.data === undefined)
    ? { kind: 'loading', message: 'Loading your calendar.' }
    : { kind: 'ready' };
}

/** What the calendar knows about an entry beyond its schedule row. */
type EntryRecord =
  | {
      kind: 'account';
      destination?: { href: string; label: string };
      organizationName: string | null;
      invitation?: { eventId: string; response: string };
      /** A personal appointment, or an event the person was invited to: it opens with its guests and commands. */
      appointmentId?: string;
      /** The organization event a member may register for, or has registered for. */
      organizationEventId?: string;
    }
  | {
      kind: 'workspace';
      event: PersonalCalendarEvent;
      destination?: { href: string; label: string };
    }
  | { kind: 'organization'; eventId: string }
  | {
      kind: 'closure';
      closureId: string;
      reason: string;
      withdrawn: boolean;
      cancelledSessions?: number;
    }
  | { kind: 'period'; label: string };

interface Exportable {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  state: string;
}

/**
 * The one calendar: everything scheduled, planned or available to the person
 * in one place, from each source they may read. `/calendar/:source/:eventId`
 * is the same calendar with that entry open, and `/calendar/new` with the new
 * appointment form open.
 */
/** Keep the calendar on the day named by an open create form. */
function keepCreateDateVisible(
  form: CalendarCreateForm | undefined,
  selectedDate: string,
  onDate: (date: string) => void,
): CalendarCreateForm | undefined {
  if (!form) return undefined;
  if (form.kind === 'appointment') {
    return {
      ...form,
      form: {
        ...form.form,
        onDraftChange: (next: NewPersonalAppointmentDraft) => {
          form.form.onDraftChange(next);
          const day = next.start.slice(0, 10);
          if (day && day !== selectedDate) onDate(day);
        },
      },
    };
  }
  if (form.kind === 'organization-event') {
    return {
      ...form,
      form: {
        ...form.form,
        onDraftChange: (next: OrganizationEventDraft) => {
          form.form.onDraftChange(next);
          const day = next.start.slice(0, 10);
          if (day && day !== selectedDate) onDate(day);
        },
      },
    };
  }
  return form;
}

export function CalendarPage() {
  const { client, session, scopeKey, context, headers } = useScopedSdk();
  const navigate = useGuardedNavigate();
  const leaveAccepted = useNavigate();
  const { pathname, state: entryState } = useLocation() as Location<unknown>;
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const timezone = viewerTimeZone();
  // A closure or an organization's event is on the clock of its workspace.
  const placeZone = workspaceTimeZone(session?.workspace);
  const personal = isPersonalContext(session);
  // An appointment belongs to the person, so it needs no organization.
  const canAddAppointment = personal;
  const organizationId = session?.workspace.organizationId;
  const operationId = session?.workspace.operationId;
  const capabilities = session?.workspace.capabilities ?? [];
  const workspaceSources =
    organizationId && operationId
      ? calendarSources(capabilities, session?.workspace.roles ?? [])
      : [];
  const canManageEvents =
    Boolean(operationId) &&
    (capabilities.includes('manage_organization') ||
      capabilities.includes('write_event'));
  // Conference times are offered, and booked ones answered, on their own page.
  const canOfferConferences =
    personal &&
    Boolean(operationId) &&
    capabilities.includes('write_conference');
  const canManageSchool =
    Boolean(operationId) && capabilities.includes('write_catalog');

  const requestedDate = search.get('date') ?? '';
  const selectedDate = isDay(requestedDate) ? requestedDate : today();
  const view = urlChoice(search.get('view'), views, 'month');
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState<CalendarCreateForm['kind']>();
  // Who hosts a new organization event's meeting; forgotten when the panel closes.
  const [meetingHost, setMeetingHost] = useState<MeetingHost | null>(null);
  if (creating !== 'organization-event' && meetingHost) setMeetingHost(null);

  function setLocation(next: { date?: string; view?: CalendarView }) {
    setSearch(
      (current) => {
        const updated = new URLSearchParams(current);
        if (next.date) updated.set('date', next.date);
        if (next.view) {
          if (next.view === 'month') updated.delete('view');
          else updated.set('view', next.view);
        }
        return updated;
      },
      // A proposed appointment stays in the form when its day changes.
      { replace: true, state: entryState },
    );
  }

  const grid = monthCalendarGrid(selectedDate);
  const week = personalCalendarWeek(selectedDate);
  const month = personalCalendarMonth(selectedDate);
  const range = {
    startsAt: month.startsAt < week.startsAt ? month.startsAt : week.startsAt,
    endsAt: month.endsAt > week.endsAt ? month.endsAt : week.endsAt,
  };
  const from = dayOf(range.startsAt);
  const to = dayOf(range.endsAt);
  const period =
    view === 'week'
      ? week.label
      : view === 'day'
        ? dayLabel(selectedDate)
        : month.label;

  const account = useSdkQuery(
    accountCalendarKey(scopeKey, personal, from, to),
    async (signal) => {
      if (!personal) return { items: [], complete: true };
      return iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/calendar', {
              signal,
              params: {
                query: {
                  startsAt: range.startsAt,
                  endsAt: range.endsAt,
                  limit: 99,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { signal, maxPages: 20 },
      );
    },
  );
  const workspace = useSdkQuery(
    `${scopeKey}:calendar:workspace:${workspaceSources.join(',')}:${from}:${to}`,
    async () => {
      if (!organizationId || !operationId || !workspaceSources.length) {
        return { items: [], complete: true };
      }
      return loadPersonalCalendar(
        {
          baseUrl: context.baseUrl.replace(/\/$/, ''),
          accessToken: () => context.accessToken || undefined,
        },
        { organizationId, operationId },
        workspaceSources,
        range,
      );
    },
  );
  const organization = useSdkQuery(
    `${scopeKey}:calendar:organization-events:${canManageEvents ? operationId : 'none'}`,
    async (signal) => {
      if (!canManageEvents || !operationId) {
        return { items: [], complete: true };
      }
      return iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/organization-events', {
              signal,
              params: {
                query: {
                  operationId,
                  limit: 99,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { signal, maxPages: 10 },
      );
    },
  );
  // Organization events only; personal appointments are never named.
  useAddressNames(organization.data?.items);
  const schoolRange = schoolCalendarRange();
  const school = useSdkQuery(
    `${scopeKey}:calendar:school:${operationId ?? 'none'}:${schoolRange.from}`,
    async (signal) => {
      if (!operationId) return { items: [] };
      return unwrap(
        await client.GET('/api/v1/school-calendar', {
          signal,
          params: { query: { operationId, ...schoolRange } },
        }),
      );
    },
  );

  const reads = [account, workspace, organization, school];
  const calendar = combinedState(reads);
  const refetchAll = () => {
    for (const read of reads) void read.refetch().catch(() => undefined);
  };

  const records = new Map<string, EntryRecord>();
  const exportable: Exportable[] = [];
  const all: ScheduleEntry[] = [];
  const seen = new Set<string>();
  const groupOf = new Map<string, SourceGroup>();
  const colorOf = (group: SourceGroup) =>
    sourceCatalog.find((source) => source.id === group)?.color;
  const add = (
    entry: ScheduleEntry,
    group: SourceGroup,
    record: EntryRecord,
    raw?: Exportable,
  ) => {
    // One event can arrive from several reads (organization events, the
    // person's calendar and the workspace feed) under different source prefixes.
    // The workspace feed identifies a session by its own id, not its event's.
    const event =
      (record.kind === 'workspace' ? record.event.eventId : undefined) ??
      entry.id.slice(entry.id.indexOf(':') + 1);
    if (seen.has(event)) return;
    seen.add(event);
    const color = colorOf(group);
    all.push({ ...entry, ...(color ? { color } : {}) });
    records.set(entry.id, record);
    groupOf.set(entry.id, group);
    if (raw) exportable.push(raw);
  };
  // Days with no classes in this operation come from the school calendar, which
  // also carries years, terms and withdrawals.
  const schoolLoaded = Boolean(operationId && school.data);

  // An organization event comes first, so a manager opens the organization's
  // own record of it.
  // A cancelled organization event leaves the calendar, as in common
  // calendars; its page and the events list still show it.
  for (const event of organization.data?.items ?? []) {
    if (event.state === 'cancelled') continue;
    const entry = organizationCalendarEntry(event);
    if ((entry.endDate ?? entry.date) < from || entry.date >= to) continue;
    add(
      { ...entry, id: `organization:${event.id}` },
      'organization',
      { kind: 'organization', eventId: event.id },
      event,
    );
  }
  // The workspace feed goes next: it knows how a class session is delivered.
  for (const event of workspace.data?.items ?? []) {
    if (event.source === 'closure' && schoolLoaded) continue;
    const destination = calendarEventDestination(event);
    add(
      workspaceCalendarEntry(event, workspaceCalendarSourceLabel(event.source)),
      sourceGroup[event.source],
      { kind: 'workspace', event, ...(destination ? { destination } : {}) },
      event,
    );
  }
  for (const item of account.data?.items ?? []) {
    if (
      item.source === 'closure' &&
      schoolLoaded &&
      item.operationId === operationId
    )
      continue;
    // The person's calendar lists the organization events they take part in.
    if (item.source === 'event' && item.state === 'cancelled') continue;
    const id = `${item.source}:${item.id}`;
    const destination = accountCalendarDestination(item);
    const invited =
      item.participantId &&
      item.responseState &&
      item.responseState !== 'accepted' &&
      item.organizerPersonId !== session?.actor.personId;
    add(
      { ...accountCalendarEntry(item), id },
      sourceGroup[item.source],
      {
        kind: 'account',
        ...(destination ? { destination } : {}),
        organizationName: item.organizationName,
        ...(invited
          ? { invitation: { eventId: item.id, response: item.responseState! } }
          : {}),
        ...(item.source === 'personal' ||
        (item.source === 'event' && item.participantId)
          ? { appointmentId: item.id }
          : {}),
        ...(item.source === 'event' && item.sourceId
          ? { organizationEventId: item.sourceId }
          : {}),
      },
      item,
    );
  }
  const schoolItems = school.data?.items ?? [];
  for (const item of schoolItems) {
    if (item.kind === 'closure') {
      for (const day of daysWithin(item.startsOn, item.endsOn, from, to)) {
        add(
          {
            id: `observance:${item.id}@${day}`,
            date: day,
            title: item.name,
            timeLabel: 'All day',
            allDay: true,
            sourceLabel: closureKindLabel(item.closureKind),
            record: { kind: 'observance', id: item.id, occurrenceId: day },
            activity: 'observance',
            ...(item.withdrawnAt ? { status: 'Withdrawn' } : {}),
          },
          'observances',
          {
            kind: 'closure',
            closureId: item.id,
            reason: closureKindLabel(item.closureKind),
            withdrawn: Boolean(item.withdrawnAt),
            ...(item.cancelledSessions
              ? { cancelledSessions: item.cancelledSessions }
              : {}),
          },
        );
      }
      continue;
    }
    const label = schoolPeriodLabel(item.kind);
    for (const [day, edge] of [
      [item.startsOn, 'begins'],
      [item.endsOn, 'ends'],
    ] as const) {
      if (day < from || day >= to) continue;
      add(
        {
          id: `observance:${item.id}@${day}`,
          date: day,
          title: `${item.name} ${edge}`,
          timeLabel: 'All day',
          allDay: true,
          sourceLabel: label,
          record: { kind: 'observance', id: item.id, occurrenceId: day },
          activity: 'observance',
        },
        'observances',
        { kind: 'period', label },
      );
    }
  }

  const available = new Set<SourceGroup>();
  if (personal)
    for (const source of accountSources) available.add(sourceGroup[source]);
  for (const source of workspaceSources) available.add(sourceGroup[source]);
  if (canManageEvents) available.add('organization');
  if (operationId) available.add('observances');
  for (const group of groupOf.values()) available.add(group);
  const sources: CalendarSource[] = sourceCatalog
    .filter((source) => available.has(source.id))
    .map((source) => ({
      id: source.id,
      label: source.label,
      color: source.color,
      checked: !hidden.has(source.id),
    }));

  const needle = query.trim().toLowerCase();
  const entries = all
    .filter((entry) => !hidden.has(groupOf.get(entry.id) ?? ''))
    .filter(
      (entry) =>
        !needle ||
        [entry.title, entry.description, entry.sourceLabel].some((text) =>
          text?.toLowerCase().includes(needle),
        ),
    )
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        Number(!a.allDay) - Number(!b.allDay) ||
        (a.startMinute ?? 0) - (b.startMinute ?? 0) ||
        a.title.localeCompare(b.title),
    );

  const routeKey = params['source']
    ? calendarEntryKey(params['source'], params['eventId'])
    : undefined;
  const found = findCalendarEntry(all, routeKey, selectedDate);
  const incomplete =
    account.data?.complete === false ||
    workspace.data?.complete === false ||
    organization.data?.complete === false;
  const opened: ScheduleEntry | 'unavailable' | undefined = params['source']
    ? (found ??
      (calendar.kind === 'ready' && !incomplete ? 'unavailable' : undefined))
    : undefined;

  // The opened appointment, read in full for its guests, changes and reply.
  const openedRecord =
    opened && opened !== 'unavailable' ? records.get(opened.id) : undefined;
  const openedAppointmentId =
    openedRecord?.kind === 'account'
      ? (openedRecord.appointmentId ?? null)
      : null;
  const appointmentEditor = useAppointmentEditor(openedAppointmentId);
  // A learner's own online class session, while its time is open.
  const openedOnlineClass =
    openedRecord?.kind === 'workspace' &&
    openedRecord.event.source === 'learning' &&
    (openedRecord.event.deliveryMode === 'online_live' ||
      openedRecord.event.deliveryMode === 'blended') &&
    meetingAvailability(openedRecord.event, Date.now(), 'learner').canJoin
      ? openedRecord.event
      : undefined;
  const classMeeting = useSessionMeeting(
    openedOnlineClass?.id,
    openedOnlineClass,
  );
  const classRun = useOnlineRun(openedOnlineClass?.id, openedOnlineClass);
  const openedOrganizationEventId =
    openedRecord?.kind === 'account'
      ? (openedRecord.organizationEventId ?? null)
      : null;
  const eventRegistration = useSdkQuery(
    `${scopeKey}:calendar-event-registration:${openedOrganizationEventId ?? 'none'}`,
    async (signal) => {
      if (!openedOrganizationEventId) return null;
      const result = await client.GET(
        '/api/v1/organization-events/{eventId}/registration',
        {
          signal,
          params: { path: { eventId: openedOrganizationEventId } },
        },
      );
      if (result.response.status === 404 || result.response.status === 422)
        return null;
      return unwrap(result);
    },
  );
  const registrationChange = useSdkMutation<unknown>();
  function registrationDetail(): CalendarEntryDetail {
    const eventId = openedOrganizationEventId;
    const state = eventRegistration.data?.state;
    const canRegister = eventRegistration.data?.canRegister === true;
    if (!eventId || !state || (!canRegister && state !== 'registered'))
      return {};
    const registered = state === 'registered';
    return {
      actionsLabel: registered ? 'Your registration' : 'Registration',
      actions: [
        {
          id: registered ? 'cancel-registration' : 'register',
          label: registered ? 'Cancel registration' : 'Register',
          disabled: registrationChange.pending,
          onSelect: () =>
            void registrationChange.execute(
              async () =>
                unwrap(
                  registered
                    ? await client.DELETE(
                        '/api/v1/organization-events/{eventId}/registration',
                        { params: { path: { eventId } } },
                      )
                    : await client.POST(
                        '/api/v1/organization-events/{eventId}/registration',
                        { params: { path: { eventId } } },
                      ),
                ),
              {
                intent: `${eventId}:${registered ? 'cancel' : 'register'}`,
                refresh: [eventRegistration.refetch, account.refetch],
              },
            ),
        },
      ],
      command: commandState(
        registrationChange,
        registered
          ? 'Registration cancelled.'
          : 'You are registered for this event.',
      ),
    };
  }
  const [editingAppointment, setEditingAppointment] = useState<string>();
  const editingOpened =
    openedAppointmentId !== null &&
    editingAppointment === openedAppointmentId &&
    !appointmentEditor.change.accepted;
  // A change proposed elsewhere opens the appointment in its form, once.
  const proposed = proposedChange(entryState);
  const proposedFor = useRef<unknown>(undefined);
  const canApplyProposed =
    proposed !== undefined &&
    proposed.eventId === openedAppointmentId &&
    appointmentEditor.canManage;
  useEffect(() => {
    if (!canApplyProposed || proposedFor.current === entryState) return;
    proposedFor.current = entryState;
    appointmentEditor.change.reset();
    setEditingAppointment(proposed.eventId);
    if (proposed.to) appointmentEditor.form.update(proposed.to);
  });

  /** Guests, Edit, Cancel and the reply for the opened appointment, once it is read. */
  function appointmentDetail(eventId: string): CalendarEntryDetail | undefined {
    const editor = appointmentEditor;
    const event = editor.event;
    if (eventId !== openedAppointmentId || !event) return undefined;
    const counts = { accepted: 0, tentative: 0, declined: 0, awaiting: 0 };
    const people = event.participants.map((participant) => {
      const response =
        participant.responseState === 'accepted' ||
        participant.responseState === 'tentative' ||
        participant.responseState === 'declined'
          ? participant.responseState
          : ('awaiting' as const);
      counts[response] += 1;
      const you = participant.personId === session?.actor.personId;
      return {
        id: participant.id,
        name: you ? `${participant.personName} (you)` : participant.personName,
        ...(participant.role === 'organizer' ? { roleLabel: 'Organizer' } : {}),
        response,
        responseLabel: appointmentResponseLabel(participant.responseState),
      };
    });
    const guests = people.length;
    const summary = [
      counts.accepted && `${counts.accepted} accepted`,
      counts.tentative && `${counts.tentative} maybe`,
      counts.declined && `${counts.declined} declined`,
      counts.awaiting && `${counts.awaiting} awaiting`,
    ]
      .filter(Boolean)
      .join(', ');
    const change = commandState(editor.change, 'Appointment updated.');
    const cancelled = commandState(
      editor.cancellation,
      'Appointment cancelled.',
    );
    const replied = commandState(editor.reply, 'Your reply was sent.');
    const command =
      editor.cancellation.pending ||
      editor.cancellation.accepted ||
      editor.cancellation.error
        ? cancelled
        : editor.reply.pending || editor.reply.accepted || editor.reply.error
          ? replied
          : change.kind === 'accepted'
            ? change
            : undefined;
    return {
      people: {
        summary: `${guests} ${guests === 1 ? 'guest' : 'guests'}${summary ? ` · ${summary}` : ''}`,
        items: people,
      },
      ...(editor.series.data
        ? { repeatLabel: seriesLabel(editor.series.data) }
        : {}),
      ...(event.state !== 'scheduled'
        ? { facts: [{ label: 'Status', value: 'Cancelled' }] }
        : {}),
      ...(command ? { command } : {}),
      ...(editor.canManage
        ? {
            onEdit: () => {
              editor.change.reset();
              setEditingAppointment(eventId);
            },
            remove: {
              id: 'cancel',
              label: 'Cancel appointment',
              disabled: editor.cancellation.pending,
              confirm: {
                title: 'Cancel this appointment?',
                description:
                  "It stays on each guest's calendar as cancelled, and guests who have not yet met are told.",
                confirmLabel: 'Cancel appointment',
                destructive: true,
              },
              onSelect: () => editor.cancel([account.refetch]),
            },
          }
        : {}),
      ...(editor.canReply && editor.self
        ? {
            reply: {
              ...(editor.self.responseState === 'accepted' ||
              editor.self.responseState === 'tentative' ||
              editor.self.responseState === 'declined'
                ? { value: editor.self.responseState }
                : {}),
              onReply: (value: AppointmentReply) =>
                editor.respond(value, [account.refetch]),
              disabled: editor.reply.pending,
            },
          }
        : {}),
      ...(editingOpened && editor.canManage
        ? {
            edit: {
              form: {
                draft: editor.draft,
                onDraftChange: (next: typeof editor.draft) =>
                  editor.form.update(next),
                errors: editor.form.errors,
                dirty: editor.form.dirty,
                command: change,
                onSubmit: () => editor.saveChange([account.refetch]),
              },
              followingCount: editor.following,
              ...(editor.open
                ? {
                    invitees: (
                      <AppointmentInvitees
                        eventId={eventId}
                        invitees={event.participants
                          .filter(
                            (participant) => participant.role === 'invitee',
                          )
                          .map((participant) => ({
                            personId: participant.personId,
                            displayName: participant.personName,
                          }))}
                        disabled={editor.change.pending}
                        refresh={async () => {
                          await editor.appointment.refetch();
                          await account.refetch();
                        }}
                      />
                    ),
                  }
                : {}),
              onCancel: () => setEditingAppointment(undefined),
            },
          }
        : {}),
    };
  }

  function locationSearch(date: string) {
    const next = new URLSearchParams(search);
    next.delete('start');
    next.set('date', date);
    return `?${next.toString()}`;
  }

  // Entry commands.
  const respond = useSdkMutation<unknown>();
  const meeting = useMeetingLaunch();

  /** A learner is offered Join class only while the API says they can join. */
  function joinClassDetail(
    event: PersonalCalendarEvent,
    availability: MeetingAvailability,
  ): CalendarEntryDetail {
    const room = classMeeting.data;
    const { classId } = event;
    const live = availability.canJoin ? classRun.data?.run : undefined;
    if (live)
      return {
        actionsLabel: 'Online class',
        actions: [
          {
            id: 'join',
            label: 'Join class',
            onSelect: () =>
              void navigate(classroomJoinPathForRun(live.runId), {
                state: { join: true },
              }),
          },
        ],
      };
    const failure = classRun.error ?? classMeeting.error;
    const checked = classRun.data || classRun.error != null;
    if (
      !availability.canJoin ||
      !checked ||
      !room?.canJoin ||
      room.meetingKind === 'none'
    )
      return {
        facts: [
          {
            label: 'Online class',
            value:
              availability.message ??
              (failure != null
                ? requestErrorMessage(
                    failure,
                    'The online class could not be checked.',
                  )
                : room && checked
                  ? roomNotOpen
                  : 'Checking the online class.'),
          },
        ],
      };
    // Becomuna video opens in the class, which holds the room.
    if (room.meetingKind === 'native' && !classId) return {};
    return {
      actionsLabel: 'Online class',
      actions: [
        {
          id: 'join',
          label: 'Join class',
          disabled: meeting.pending,
          onSelect: () =>
            room.meetingKind === 'native' && classId
              ? void navigate(
                  recordPath({
                    kind: 'class',
                    classId,
                    view: { as: 'learner', tab: 'schedule' },
                  }),
                )
              : void meeting.join(event.id),
        },
      ],
      ...(meeting.pending
        ? { command: { kind: 'pending' } }
        : meeting.error
          ? { command: { kind: 'failed', detail: meeting.error } }
          : {}),
    };
  }

  /** Live and blended class sessions, teaching and facilitation can be joined from the calendar. */
  function meetingDetail(event: PersonalCalendarEvent): CalendarEntryDetail {
    const audience = event.source === 'learning' ? 'learner' : 'staff';
    const online =
      event.source === 'learning'
        ? event.deliveryMode === 'online_live' ||
          event.deliveryMode === 'blended'
        : event.source === 'teaching' || event.source === 'facilitation';
    if (!online) return {};
    const availability = meetingAvailability(event, Date.now(), audience);
    if (
      availability.status === 'not_online' ||
      availability.status === 'staff_only'
    )
      return {};
    if (audience === 'learner') return joinClassDetail(event, availability);
    return {
      ...(availability.message
        ? { facts: [{ label: 'Online meeting', value: availability.message }] }
        : {}),
      actionsLabel: 'Online meeting',
      actions: [
        {
          id: 'join',
          label: 'Join online meeting',
          disabled: meeting.pending || !availability.canJoin,
          onSelect: () => void meeting.join(event.id),
        },
      ],
      ...(meeting.pending
        ? { command: { kind: 'pending' } }
        : meeting.error
          ? { command: { kind: 'failed', detail: meeting.error } }
          : {}),
    };
  }
  const withdrawal = useSdkMutation<unknown>();

  function entryDetail(entry: ScheduleEntry): CalendarEntryDetail {
    const record = records.get(entry.id);
    if (!record) return {};
    if (record.kind === 'account') {
      const appointmentView = record.appointmentId
        ? appointmentDetail(record.appointmentId)
        : undefined;
      if (appointmentView)
        return {
          ...(record.destination ? { primaryLink: record.destination } : {}),
          ...appointmentView,
          ...registrationDetail(),
          ...(record.organizationName
            ? {
                facts: [
                  ...(appointmentView.facts ?? []),
                  { label: 'Organization', value: record.organizationName },
                ],
              }
            : {}),
        };
      const invitation = record.invitation;
      return {
        ...(record.destination ? { primaryLink: record.destination } : {}),
        facts: record.organizationName
          ? [{ label: 'Organization', value: record.organizationName }]
          : [],
        ...registrationDetail(),
        ...(invitation
          ? {
              actionsLabel: 'Your invitation',
              actions: (
                [
                  ['accepted', 'Accept'],
                  ['tentative', 'Maybe'],
                  ['declined', 'Decline'],
                ] as const
              ).map(([value, label]) => ({
                id: value,
                label,
                variant: 'outline' as const,
                pressed: invitation.response === value,
                disabled: respond.pending,
                onSelect: () =>
                  void respond.execute(
                    async () =>
                      unwrap(
                        await client.PUT(
                          '/api/v1/me/calendar/events/{eventId}/response',
                          {
                            params: { path: { eventId: invitation.eventId } },
                            body: { response: value },
                          },
                        ),
                      ),
                    {
                      intent: `${invitation.eventId}:${value}`,
                      refresh: [account.refetch],
                    },
                  ),
              })),
              command: commandState(respond, 'Your response was saved.'),
            }
          : {}),
      };
    }
    if (record.kind === 'workspace') {
      return {
        ...(record.destination ? { primaryLink: record.destination } : {}),
        relatedLinks: calendarRelatedLinks(record.event, {
          administers: hasWorkspaceExperience(
            session?.workspace,
            'administrative',
          ),
        }),
        ...meetingDetail(record.event),
      };
    }
    if (record.kind === 'organization') {
      return {
        primaryLink: {
          href: `/calendar/events/${encodeURIComponent(record.eventId)}`,
          label: 'Open event',
        },
      };
    }
    if (record.kind === 'period') {
      return { facts: [{ label: 'Kind', value: record.label }] };
    }
    const withdrawn = commandState(withdrawal, 'Days withdrawn.');
    return {
      facts: [
        { label: 'Reason', value: record.reason },
        ...(record.cancelledSessions
          ? [
              {
                label: 'Class sessions cancelled',
                value: String(record.cancelledSessions),
              },
            ]
          : []),
      ],
      ...(canManageSchool && !record.withdrawn
        ? {
            actionsLabel: 'Manage these days',
            actions: [
              {
                id: 'withdraw',
                label: 'Withdraw these days',
                variant: 'outline' as const,
                disabled: withdrawal.pending,
                confirm: {
                  title: 'Withdraw these days?',
                  description:
                    'Classes on these days return to their regular schedule.',
                  confirmLabel: 'Withdraw days',
                  destructive: true,
                },
                onSelect: () =>
                  void withdrawal.execute(
                    async () =>
                      unwrap(
                        await client.POST(
                          '/api/v1/school-closures/{closureId}/withdrawal',
                          {
                            params: { path: { closureId: record.closureId } },
                          },
                        ),
                      ),
                    {
                      intent: `${record.closureId}:withdraw`,
                      refresh: [school.refetch],
                    },
                  ),
              },
            ],
          }
        : {}),
      command:
        withdrawn.kind === 'failed' && withdrawal.error instanceof Error
          ? {
              kind: 'failed',
              detail: requestErrorMessage(
                withdrawal.error,
                'The days could not be withdrawn.',
              ),
            }
          : withdrawn,
    };
  }

  // Create forms.
  const creation = useSdkMutation<{ id: string }>();
  // Each Create event starts a new draft; the one just saved is not offered again.
  const [eventSession, setEventSession] = useState(0);
  const eventDraft = usePageDraft(emptyEventDraft, eventFields, {
    accepted: creation.accepted,
    error: creation.error,
    draftKey: String(eventSession),
  });
  const closure = useSdkMutation<unknown>();
  const year = useSdkMutation<unknown>();
  const term = useSdkMutation<unknown>();
  const years = schoolItems.filter((item) => item.kind === 'year');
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
  const refreshSchool = { refresh: [school.refetch] };

  const createOptions: CalendarCreateOption[] = [
    ...(canAddAppointment ? [{ id: 'appointment', label: 'Appointment' }] : []),
    ...(canManageEvents
      ? [{ id: 'organization-event', label: 'Organization event' }]
      : []),
    ...(canOfferConferences
      ? [{ id: 'conferences', label: 'Conference times' }]
      : []),
    ...(canManageSchool
      ? [
          { id: 'closure', label: 'Days with no classes' },
          { id: 'academic-year', label: 'Academic year' },
          ...(years.length ? [{ id: 'academic-term', label: 'Term' }] : []),
        ]
      : []),
  ];

  const appointment = useAppointmentCreate({
    open: canAddAppointment && pathname === '/calendar/new',
    start: search.get('start'),
    proposed: proposedAppointment(entryState),
    refresh: account.refetch,
    // The draft was accepted, so nothing is left to protect.
    onCreated: (start) =>
      void leaveAccepted('/calendar' + locationSearch(start.slice(0, 10))),
  });

  function openAppointment(start?: string) {
    setCreating(undefined);
    const chosen =
      start ??
      defaultAppointmentStart(selectedDate) ??
      defaultAppointmentStart(today());
    navigate(
      '/calendar/new' +
        locationSearch(chosen?.slice(0, 10) ?? selectedDate) +
        (chosen ? `&start=${encodeURIComponent(chosen)}` : ''),
    );
  }

  function createForm(): CalendarCreateForm | undefined {
    if (appointment) return appointment;
    if (creating === 'organization-event') {
      return {
        kind: 'organization-event',
        timezone: timeZoneLabel(placeZone),
        purposeOptions,
        visibilityOptions,
        meetingHost: operationId ? (
          <MeetingHostPicker
            operationId={operationId}
            value={meetingHost}
            onChange={setMeetingHost}
            disabled={creation.pending}
          />
        ) : undefined,
        form: {
          draft: eventDraft.values,
          onDraftChange: (next) => {
            if (creation.pending) return;
            eventDraft.update(next);
            creation.reset();
          },
          errors: eventDraft.errors,
          dirty: eventDraft.dirty,
          command: commandState(creation, 'Event created.'),
          onSubmit: () => {
            if (creation.pending || !operationId || !eventDraft.validate())
              return;
            const values = eventDraft.values;
            void creation.execute(
              async (key) => {
                const description = values.description.trim();
                const body = {
                  operationId,
                  purpose: values.purpose as
                    'community' | 'organization' | 'recruitment',
                  visibility: values.visibility as
                    'public' | 'members' | 'invited',
                  title: values.title,
                  ...(description ? { description } : {}),
                  startsAt: localDateTimeInstant(values.start, placeZone),
                  endsAt: localDateTimeInstant(values.end, placeZone),
                  timezone: placeZone,
                  // Creating an event makes it live, as people expect.
                  publish: true,
                  ...(meetingHost
                    ? { meetingHostId: meetingHost.personId }
                    : {}),
                };
                const repeat = values.repeat;
                if (
                  repeat === 'daily' ||
                  repeat === 'weekly' ||
                  repeat === 'monthly'
                ) {
                  const series = unwrap(
                    await client.PUT(
                      '/api/v1/organization-event-series/{seriesId}',
                      {
                        headers,
                        params: { path: { seriesId: key } },
                        body: {
                          ...body,
                          frequency: repeat,
                          interval: Number(values.interval),
                          count: Number(values.count),
                        },
                      },
                    ),
                  );
                  const first = series.occurrences[0];
                  if (!first) throw new Error('The series has no events.');
                  return { id: first.eventId };
                }
                return unwrap(
                  await client.PUT('/api/v1/organization-events/{eventId}', {
                    headers,
                    params: { path: { eventId: key } },
                    body,
                  }),
                );
              },
              {
                // The event is saved, so nothing is left to protect: close the
                // panel and open the event. A guarded navigation would be held
                // by the draft and leave the panel open for a second save.
                onAccepted: (event) => {
                  setCreating(undefined);
                  setEventSession((session) => session + 1);
                  void leaveAccepted(
                    `/calendar/events/${encodeURIComponent(event.id)}`,
                  );
                },
              },
            );
          },
        },
      };
    }
    if (creating === 'closure') {
      return {
        kind: 'closure',
        timezone: timeZoneLabel(placeZone),
        form: {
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
                    headers,
                    params: { path: { closureId: idempotencyKey } },
                    body: {
                      operationId,
                      name: formText(values.name),
                      kind: closureKind(values.kind),
                      startsOn: formText(values.startsOn),
                      endsOn: formText(values.endsOn),
                      timezone: placeZone,
                    },
                  }),
                ),
              refreshSchool,
            );
          },
        },
      };
    }
    if (creating === 'academic-year') {
      return {
        kind: 'academic-year',
        form: {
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
                    headers,
                    body: {
                      operationId,
                      name: formText(values.name),
                      startsOn: formText(values.startsOn),
                      endsOn: formText(values.endsOn),
                      idempotencyKey,
                    },
                  }),
                ),
              refreshSchool,
            );
          },
        },
      };
    }
    if (creating === 'academic-term') {
      return {
        kind: 'academic-term',
        years: years.map((item) => ({ id: item.id, name: item.name })),
        form: {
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
                    headers,
                    body: {
                      academicYearId: formText(values.year),
                      name: formText(values.name),
                      startsOn: formText(values.startsOn),
                      endsOn: formText(values.endsOn),
                      idempotencyKey,
                    },
                  }),
                ),
              refreshSchool,
            );
          },
        },
      };
    }
    return undefined;
  }

  // The private subscription address, for the person's own account only.
  const feed = useSdkQuery(
    `${scopeKey}:calendar-feed:${personal}`,
    async (signal) =>
      personal
        ? unwrap(await client.GET('/api/v1/me/calendar/feed', { signal }))
        : { active: false, createdAt: null },
  );
  const createFeed = useSdkMutation<{ createdAt: string; path: string }>();
  const revokeFeed = useSdkMutation<unknown>();
  const address = createFeed.result
    ? calendarFeedAddress(createFeed.result.path, webConfiguration.apiBaseUrl)
    : undefined;
  const createFeedState = commandState(
    createFeed,
    'Subscription address created.',
  );
  const revokeFeedState = commandState(
    revokeFeed,
    'Subscription address turned off.',
  );

  function move(amount: number) {
    const next =
      view === 'week'
        ? addDays(selectedDate, amount * 7)
        : view === 'day'
          ? addDays(selectedDate, amount)
          : monthStart(selectedDate, amount);
    setLocation({ date: next });
  }

  const openedForm = createForm();
  const form = keepCreateDateVisible(openedForm, selectedDate, (date) =>
    setLocation({ date }),
  );
  return (
    <CalendarSurface
      frameId="main-content"
      calendar={calendar}
      onRetry={refetchAll}
      entries={entries}
      incomplete={incomplete}
      period={period}
      timezone={timeZoneLabel(timezone)}
      weekdays={grid.weekdays}
      cells={grid.cells}
      weekDays={week.days}
      selectedDate={selectedDate}
      onDateChange={(date) => setLocation({ date })}
      view={view}
      onViewChange={(next) => setLocation({ view: next })}
      onPrevious={() => move(-1)}
      onNext={() => move(1)}
      onToday={() => setLocation({ date: today() })}
      today={today()}
      nowMinute={clockAt(new Date()).minute}
      timeGrid
      {...(canAddAppointment
        ? {
            onSlotSelect: (date: string, startMinute: number) => {
              const pad = (part: number) => String(part).padStart(2, '0');
              openAppointment(
                `${date}T${pad(Math.floor(startMinute / 60))}:${pad(startMinute % 60)}`,
              );
            },
          }
        : {})}
      sources={sources}
      onSourceChange={(id, checked) =>
        setHidden((current) => {
          const next = new Set(current);
          if (checked) next.delete(id);
          else next.add(id);
          return next;
        })
      }
      onShowAllSources={() => setHidden(new Set())}
      query={query}
      onQueryChange={setQuery}
      createOptions={createOptions}
      onCreate={(id) => {
        if (id === 'appointment') openAppointment();
        else if (id === 'conferences') navigate('/conferences');
        else if (
          id === 'organization-event' ||
          id === 'closure' ||
          id === 'academic-year' ||
          id === 'academic-term'
        ) {
          // The panel's Type field switches away from an open appointment.
          if (appointment)
            void navigate('/calendar' + locationSearch(selectedDate));
          if (id === 'organization-event' && creation.accepted)
            creation.reset();
          setCreating(id);
        }
      }}
      {...(form ? { createForm: form } : {})}
      onCreateClose={() => {
        if (appointment) navigate('/calendar' + locationSearch(selectedDate));
        else setCreating(undefined);
      }}
      onEntryOpen={(entry) =>
        void navigate(calendarEntryPath(entry.id) + locationSearch(entry.date))
      }
      {...(opened ? { opened } : {})}
      onEntryClose={() => {
        setEditingAppointment(undefined);
        void navigate('/calendar' + locationSearch(selectedDate));
      }}
      entryDetail={entryDetail}
      {...(exportable.length
        ? {
            onExport: () => {
              const unique = new Set<string>();
              downloadCalendar(
                `calendar-${view}-${selectedDate}.ics`,
                exportable
                  .filter((item) => !unique.has(item.id) && unique.add(item.id))
                  .slice(0, 500)
                  .map(calendarOccurrence),
              );
            },
          }
        : {})}
      {...(personal
        ? {
            subscription: {
              loading: feed.loading,
              ...(feed.error instanceof Error
                ? { error: feed.error.message }
                : {}),
              active: feed.data?.active === true,
              ...(feed.data?.createdAt
                ? { createdLabel: formatDateTime(feed.data.createdAt) }
                : {}),
              ...(address ? { address } : {}),
              create:
                createFeedState.kind === 'failed' &&
                createFeed.error instanceof Error
                  ? { kind: 'failed', detail: createFeed.error.message }
                  : createFeedState,
              revoke:
                revokeFeedState.kind === 'failed' &&
                revokeFeed.error instanceof Error
                  ? { kind: 'failed', detail: revokeFeed.error.message }
                  : revokeFeedState,
              onCreate: () =>
                void createFeed.execute(
                  async () =>
                    unwrap(await client.POST('/api/v1/me/calendar/feed', {})),
                  { intent: 'calendar-feed:create', refresh: [feed.refetch] },
                ),
              onCopy: (value: string) =>
                void navigator.clipboard?.writeText(value),
              onTurnOff: () =>
                void revokeFeed.execute(
                  async () =>
                    unwrap(await client.DELETE('/api/v1/me/calendar/feed', {})),
                  {
                    intent: 'calendar-feed:revoke',
                    refresh: [feed.refetch],
                    onAccepted: () => createFeed.reset(),
                  },
                ),
            },
          }
        : {})}
    />
  );
}
