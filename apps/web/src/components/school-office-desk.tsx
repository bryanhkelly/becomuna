import {
  Button,
  DirectoryTable,
  Drawer,
  EmptyState,
  Field,
  Inline,
  Input,
  Notice,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  SegmentedControl,
  Select,
  Stack,
  StatusBadge,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { attendanceStateLabel } from '../lib/attendance-states.js';
import { codeLabel } from '../lib/attendance-codes.js';
import { useAttendanceCodes } from '../lib/use-attendance-codes.js';
import { formatDate, formatTime } from '../lib/format.js';
import { useOptionalSdkQuery, useSdkQuery } from '../lib/query.js';
import {
  contactMethods,
  contactOutcomes,
  likelyTask,
  officeReasons,
  officeStatus,
  officeViews,
  options,
  schoolClock,
  schoolInstant,
  siblingAuthorization,
  siblingsFor,
  type ContactMethod,
  type ContactOutcome,
  type OfficeCard,
  type OfficeReason,
  type OfficeStudent,
  type OfficeTask,
  type OfficeView,
} from '../lib/school-office.js';
import { alertKinds } from '../lib/student-care-records.js';
import { useUrlChoice } from '../lib/url-state.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSession } from '../lib/session.js';
import { EmergencyContacts } from './emergency-contacts.js';
import { LearnerName } from './learner-name.js';
import { OperationForm, formText } from './operation-form.js';
import { StudentHouseholds } from './student-households.js';

const PAGE = 50;
const nameOf = (person: { givenName: string; familyName: string }) =>
  `${person.givenName} ${person.familyName}`;
/** Opens the student's own page where the reader may open it. */
const studentLink = (row: {
  learnerId: string;
  givenName: string;
  familyName: string;
}) => <LearnerName id={row.learnerId} name={nameOf(row)} />;
const noteTooLong = (value: unknown) =>
  formText(value).trim().length > 500
    ? 'Use at most 500 characters.'
    : undefined;

/** Who is here today, late arrivals, early departures and absence calls. */
export function FrontDesk({
  operationId,
  initialDate,
  canWrite,
  onChange,
}: {
  operationId: string;
  /** The day a link named; empty is today at the school. */
  initialDate: string;
  canWrite: boolean;
  onChange: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  // Empty is today at the school, which the server decides.
  const [date, setDate] = useState(initialDate);
  const [view, setView] = useUrlChoice<OfficeView>(
    'desk',
    officeViews.map((option) => option.value),
    'follow_up',
  );
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const [pages, setPages] = useState<(string | null)[]>([null]);
  // A Work queue link names one student; closing them leaves the list.
  const [params] = useSearchParams();
  const [linked, setLinked] = useState(params.get('student'));
  const [chosen, setOpen] = useState<OfficeStudent>();
  const cursor = pages.at(-1) ?? null;
  const day = { operationId, ...(date ? { date } : {}) };
  const scope = `${scopeKey}:school-office:${operationId}:${date || 'today'}`;
  const summary = useSdkQuery(`${scope}:summary`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/school-office/summary', {
        headers,
        signal,
        params: { query: day },
      }),
    ),
  );
  // A name is looked for among everyone, whatever list is open.
  const shownView = search ? 'all' : view;
  const students = useSdkQuery(
    `${scope}:students:${shownView}:${search}:${cursor ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/school-office/students', {
          headers,
          signal,
          params: {
            query: {
              ...day,
              view: shownView,
              limit: PAGE,
              ...(search ? { search } : {}),
              ...(cursor ? { cursor } : {}),
            },
          },
        }),
      ),
  );
  // Read by itself, because the student may be on a later page.
  const linkedStudent = useOptionalSdkQuery(
    linked !== null && canWrite,
    `${scope}:linked:${linked ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/school-office/students', {
          headers,
          signal,
          params: { query: { ...day, enrollmentId: linked ?? '' } },
        }),
      ),
  );
  const open = chosen ?? (linked ? linkedStudent.data?.items[0] : undefined);
  const close = () => {
    setLinked(null);
    setOpen(undefined);
  };
  const totals = summary.data;
  const zone = totals?.timezone;
  const columns: DirectoryColumn<OfficeStudent>[] = [
    { id: 'student', title: 'Student', render: studentLink },
    { id: 'grade', title: 'Grade', render: (row) => row.gradeLevel ?? '—' },
    { id: 'program', title: 'Program', render: (row) => row.programName },
    {
      id: 'status',
      title: 'Now',
      render: (row) => (
        <StatusBadge tone={officeStatus[row.status].tone}>
          {officeStatus[row.status].label}
        </StatusBadge>
      ),
    },
    {
      id: 'attendance',
      title: 'Attendance',
      render: (row) =>
        row.attendanceState
          ? attendanceStateLabel(row.attendanceState)
          : 'Unmarked',
    },
    {
      id: 'entry',
      title: 'Last at the desk',
      render: (row) =>
        row.lastEntryAt && zone
          ? `${row.lastEntryKind === 'arrival' ? 'In' : 'Out'} ${formatTime(row.lastEntryAt, { timeZone: zone })}`
          : '—',
    },
    {
      id: 'calls',
      title: 'Calls',
      align: 'end',
      render: (row) => row.contactAttempts,
    },
  ];
  const restart = () => setPages([null]);
  const refresh = async () => {
    await Promise.all([summary.refetch(), students.refetch()]);
    onChange();
  };
  return (
    <Panel
      title="Front desk"
      description="Sign students in late or out early, and call families about students who have not arrived. Attendance updates with each entry."
    >
      <Stack>
        <QueryState
          loading={
            summary.loading && !totals ? 'Loading the school day.' : undefined
          }
          error={
            summary.error instanceof Error ? summary.error.message : undefined
          }
          onRetry={() => void summary.refetch()}
        >
          {totals ? (
            <p>
              {formatDate(totals.date)}. Here: {totals.here}. Away:{' '}
              {totals.away}. Left early: {totals.leftEarly}. To call:{' '}
              {totals.followUp}. Enrolled: {totals.enrolled}.
            </p>
          ) : null}
        </QueryState>
        <div className="form-grid">
          <Field label="Find a student">
            <Input
              type="search"
              value={text}
              maxLength={100}
              placeholder="Name or student number"
              onChange={(event) => {
                setText(event.target.value);
                restart();
              }}
            />
          </Field>
          <Field label="Front desk day">
            <Input
              type="date"
              value={date || (totals?.date ?? '')}
              onChange={(event) => {
                setDate(event.target.value);
                restart();
              }}
            />
          </Field>
          <Field label="Students to show">
            <Select
              value={shownView}
              disabled={Boolean(search)}
              onChange={(event) => {
                setView(event.target.value as OfficeView);
                restart();
              }}
            >
              {officeViews.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <DirectoryTable
          label="Front desk students"
          caption="Where each student is on this day."
          rows={students.data?.items ?? []}
          columns={columns}
          rowKey={(row) => row.enrollmentId}
          rowLabel={nameOf}
          loading={
            students.loading && !students.data ? 'Loading students.' : false
          }
          {...(students.error instanceof Error
            ? { error: students.error.message }
            : {})}
          onRetry={() => void students.refetch()}
          {...(canWrite && zone
            ? {
                rowActions: [
                  {
                    id: 'open',
                    label: (row: OfficeStudent) => `Open ${nameOf(row)}`,
                    allowed: () => true,
                    onClick: setOpen,
                  },
                ],
              }
            : {})}
          empty={
            <EmptyState
              title={
                search
                  ? 'No students match'
                  : view === 'follow_up'
                    ? 'No calls to make'
                    : 'No students here'
              }
              description={
                search
                  ? 'Check the spelling, or use the student number.'
                  : 'Choose another list, or find a student by name.'
              }
            />
          }
        />
        {pages.length > 1 || students.data?.nextCursor ? (
          <Inline>
            <Button
              type="button"
              variant="outline"
              disabled={pages.length === 1 || students.loading}
              onClick={() => setPages((current) => current.slice(0, -1))}
            >
              Previous students
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!students.data?.nextCursor || students.loading}
              onClick={() => {
                const next = students.data?.nextCursor;
                if (next) setPages((current) => [...current, next]);
              }}
            >
              More students
            </Button>
          </Inline>
        ) : null}
      </Stack>
      {linked && linkedStudent.error ? (
        <Notice tone="danger">
          The student in this link could not be opened. Find them in the list.
        </Notice>
      ) : linked && linkedStudent.data?.items.length === 0 ? (
        <Notice tone="info">
          The student in this link is not enrolled here on this day.
        </Notice>
      ) : null}
      {open && totals ? (
        <StudentDrawer
          key={open.enrollmentId}
          operationId={operationId}
          student={open}
          date={totals.date}
          zone={totals.timezone}
          onDone={async () => {
            close();
            await refresh();
          }}
          onRefresh={refresh}
          onClose={close}
        />
      ) : null}
    </Panel>
  );
}

interface DeskDay {
  operationId: string;
  student: OfficeStudent;
  date: string;
  zone: string;
  /** Closes the student and reads the list again. */
  onDone: () => Promise<void>;
}

function StudentDrawer({
  onRefresh,
  onClose,
  ...day
}: DeskDay & { onRefresh: () => Promise<void>; onClose: () => void }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const { operationId, student, date, zone, onDone } = day;
  const { session } = useSession();
  const [task, setTask] = useState<OfficeTask>(() => likelyTask(student));
  const card = useSdkQuery(
    `${scopeKey}:school-office:${operationId}:${date}:student:${student.enrollmentId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/school-office/students/{enrollmentId}', {
          headers,
          signal,
          params: {
            path: { enrollmentId: student.enrollmentId },
            query: { operationId, date },
          },
        }),
      ),
  );
  const people = card.data ? (
    <>
      <RecordList
        label="Guardians to call"
        headingLevel="h3"
        presentation="plain"
        empty="No guardian is on record for attendance."
      >
        {card.data.guardians.map((guardian) => (
          <RecordRow
            key={guardian.personId}
            title={nameOf(guardian)}
            detail={
              [guardian.phone, guardian.email].filter(Boolean).join(' · ') ||
              'No phone or email on record'
            }
          />
        ))}
      </RecordList>
      <EmergencyContacts
        side="school"
        operationId={operationId}
        learnerId={student.learnerId}
        studentName={student.givenName}
        items={card.data.emergencyContacts}
        refresh={[card.refetch]}
      />
    </>
  ) : null;
  return (
    <Drawer
      title={nameOf(student)}
      description={[
        student.gradeLevel ? `Grade ${student.gradeLevel}` : '',
        student.programName,
        formatDate(date),
      ]
        .filter(Boolean)
        .join(' · ')}
      size="wide"
      open
      onClose={onClose}
    >
      <QueryState
        loading={
          card.loading && !card.data ? 'Loading this student.' : undefined
        }
        error={card.error instanceof Error ? card.error.message : undefined}
        onRetry={() => void card.refetch()}
      >
        {card.data ? (
          <Stack>
            {card.data.releaseStopped ? (
              <Notice tone="danger">
                <strong>Do not release this student.</strong> Keep them at
                school and ask the safeguarding team.
              </Notice>
            ) : null}
            {card.data.healthAlerts.map((alert) => (
              <Notice
                key={alert.alertId}
                tone={alert.severe ? 'danger' : 'attention'}
              >
                <strong>{`${alertKinds[alert.kind]}: ${alert.name}.`}</strong>
                {alert.instructions ? ` ${alert.instructions}` : ''}
              </Notice>
            ))}
            <SegmentedControl
              label="What to record"
              value={task}
              onValueChange={(value) => setTask(value as OfficeTask)}
              options={[
                { value: 'arrival', label: 'Sign in' },
                { value: 'departure', label: 'Sign out' },
                { value: 'call', label: 'Log a call' },
              ]}
            />
            {task === 'call' ? people : null}
            {task === 'call' ? (
              <ContactForm {...day} card={card.data} />
            ) : (
              <EntryForm key={task} {...day} kind={task} card={card.data} />
            )}
            {task === 'call' ? null : people}
            <StudentHouseholds
              operationId={operationId}
              learnerId={student.learnerId}
              learnerName={nameOf(student)}
              households={card.data.households}
              canEdit={Boolean(
                session?.workspace.capabilities.includes('write_enrollment'),
              )}
              refresh={[card.refetch]}
            />
            {card.data.classTime ? (
              <p>
                Missed {card.data.classTime.missedMinutes} of{' '}
                {card.data.classTime.scheduledMinutes} class minutes
                {card.data.classTime.missedMinutes * 2 >=
                card.data.classTime.scheduledMinutes
                  ? ', so this counts as a missed day.'
                  : '.'}
              </p>
            ) : null}
            <DayLog
              card={card.data}
              zone={zone}
              refresh={[card.refetch, onRefresh]}
              onRemoved={onDone}
            />
          </Stack>
        ) : null}
      </QueryState>
    </Drawer>
  );
}

function EntryForm({
  operationId,
  student,
  date,
  zone,
  onDone,
  kind,
  card,
}: DeskDay & { kind: 'arrival' | 'departure'; card: OfficeCard }) {
  const { client, headers } = useScopedSdk();
  const leaving = kind === 'departure';
  const codes = (useAttendanceCodes(operationId).data ?? []).filter(
    // Coming back ends the time away; leaving already said why.
    (code) =>
      code.state === (leaving ? 'partial' : 'late') &&
      (leaving || card.entries.length === 0),
  );
  const siblings = siblingsFor(kind, card.siblings);
  const now = schoolClock(new Date(), zone);
  if (leaving && card.releaseStopped) return null;
  if (leaving && !card.leavesAlone && card.collectors.length === 0)
    return (
      <Notice tone="attention">
        No one is approved to collect this student. A guardian can add someone
        from their own account.
      </Notice>
    );
  return (
    <OperationForm
      compact
      draftKey={kind}
      fields={[
        {
          name: 'time',
          label: leaving ? 'Time they left' : 'Time they arrived',
          description: `School time (${zone.replaceAll('_', ' ')}).`,
          required: true,
          ...(now.date === date ? { initialValue: now.time } : {}),
          renderControl: ({ id, value, onChange, disabled }) => (
            <Input
              id={id}
              type="time"
              required
              disabled={disabled}
              value={formText(value)}
              onChange={(event) => onChange(event.target.value)}
            />
          ),
        },
        ...(leaving && card.collectors.length > 0
          ? [
              {
                name: 'authorizationId',
                label: 'Who is collecting them',
                description: card.leavesAlone
                  ? 'Leave empty if they are leaving alone. Otherwise check photo ID.'
                  : 'Check photo ID against this name.',
                type: 'select' as const,
                required: !card.leavesAlone,
                options: card.collectors.map((collector) => ({
                  value: collector.authorizationId,
                  label: collector.relationship
                    ? `${nameOf(collector)} (${collector.relationship})`
                    : nameOf(collector),
                })),
              },
            ]
          : []),
        ...siblings.map((sibling) => ({
          name: `sibling:${sibling.enrollmentId}`,
          label: leaving
            ? `Also sign out ${nameOf(sibling)}`
            : `Also sign in ${nameOf(sibling)}`,
          type: 'checkbox' as const,
          validate: (
            value: unknown,
            values: Readonly<Record<string, unknown>>,
          ) =>
            leaving &&
            value === true &&
            !siblingAuthorization(sibling, formText(values['authorizationId']))
              ? `This person may not collect ${sibling.givenName}.`
              : undefined,
        })),
        {
          name: 'reason',
          label: 'Reason',
          type: 'select',
          required: true,
          options: options(officeReasons),
        },
        codes.length
          ? {
              name: 'codeId',
              label: 'Attendance code',
              type: 'select' as const,
              required: true,
              options: codes.map((code) => ({
                value: code.codeId,
                label: `${codeLabel(code)} (${code.excused ? 'excused' : 'unexcused'})`,
              })),
            }
          : {
              name: 'excused',
              label: 'Excused',
              description: 'The reason meets the school’s attendance policy.',
              type: 'checkbox' as const,
            },
        {
          name: 'note',
          label: 'Note',
          type: 'textarea',
          validate: noteTooLong,
        },
      ]}
      submitLabel={leaving ? 'Sign out' : 'Sign in'}
      successLabel={leaving ? 'Signed out.' : 'Signed in.'}
      onSuccess={onDone}
      onSubmit={async (values) => {
        const occurredAt = schoolInstant(date, formText(values['time']), zone);
        if (!occurredAt)
          throw new Error('Enter the time as hours and minutes.');
        const note = formText(values['note']).trim();
        const authorizationId = formText(values['authorizationId']);
        const code = codes.find((item) => item.codeId === values['codeId']);
        // Together or not at all, so a refusal never leaves half a family.
        const together = siblings
          .filter((item) => values[`sibling:${item.enrollmentId}`] === true)
          .map((item) => {
            const theirs = siblingAuthorization(item, authorizationId);
            return {
              enrollmentId: item.enrollmentId,
              ...(leaving && theirs ? { authorizationId: theirs } : {}),
            };
          });
        return unwrap(
          await client.POST('/api/v1/school-office/entries/group', {
            headers,
            body: {
              students: [
                {
                  enrollmentId: student.enrollmentId,
                  ...(authorizationId ? { authorizationId } : {}),
                },
                ...together,
              ],
              kind,
              occurredAt,
              reason: formText(values['reason']) as OfficeReason,
              excused: code ? code.excused : values['excused'] === true,
              ...(code ? { codeId: code.codeId } : {}),
              ...(note ? { note } : {}),
              idempotencyKey: values.idempotencyKey,
            },
          }),
        );
      }}
    />
  );
}

/** Stands for a person who is on neither list. */
const SOMEONE_ELSE = 'someone-else';

function ContactForm({
  student,
  date,
  onDone,
  card,
}: DeskDay & { card: OfficeCard }) {
  const { client, headers } = useScopedSdk();
  return (
    <OperationForm
      compact
      draftKey="call"
      fields={[
        {
          name: 'who',
          label: 'Who you contacted',
          type: 'select',
          required: true,
          options: [
            ...card.guardians.map((guardian) => ({
              value: guardian.personId,
              label: `${nameOf(guardian)} (Guardian)`,
            })),
            ...card.emergencyContacts.map((contact) => ({
              value: contact.contactId,
              label: `${nameOf(contact)} (${contact.relationship})`,
            })),
            { value: SOMEONE_ELSE, label: 'Someone else' },
          ],
        },
        {
          name: 'method',
          label: 'How',
          type: 'select',
          required: true,
          initialValue: 'phone',
          options: options(contactMethods),
        },
        {
          name: 'outcome',
          label: 'What happened',
          type: 'select',
          required: true,
          options: options(contactOutcomes),
        },
        {
          name: 'note',
          label: 'Note',
          description:
            'What they said. For someone else, write who you spoke to.',
          type: 'textarea',
          validate: (value, values) =>
            values['who'] === SOMEONE_ELSE && !formText(value).trim()
              ? 'Write who you spoke to.'
              : noteTooLong(value),
        },
      ]}
      submitLabel="Save call"
      successLabel="Call saved."
      onSuccess={onDone}
      onSubmit={async (values) => {
        const who = formText(values['who']);
        const emergency = card.emergencyContacts.some(
          (contact) => contact.contactId === who,
        );
        const note = formText(values['note']).trim();
        return unwrap(
          await client.POST('/api/v1/school-office/absence-contacts', {
            headers,
            body: {
              enrollmentId: student.enrollmentId,
              date,
              ...(who === SOMEONE_ELSE
                ? {}
                : emergency
                  ? { emergencyContactId: who }
                  : { guardianId: who }),
              method: formText(values['method']) as ContactMethod,
              outcome: formText(values['outcome']) as ContactOutcome,
              ...(note ? { note } : {}),
              idempotencyKey: values.idempotencyKey,
            },
          }),
        );
      }}
    />
  );
}

/** The day's entries and calls; the newest entry can be taken back. */
function DayLog({
  card,
  zone,
  refresh,
  onRemoved,
}: {
  card: OfficeCard;
  zone: string;
  refresh: readonly (() => Promise<void>)[];
  onRemoved: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const [removing, setRemoving] = useState(false);
  const last = card.entries.at(-1);
  const time = (value: string | null) => formatTime(value, { timeZone: zone });
  return (
    <>
      <RecordList
        label="Signed in and out"
        headingLevel="h3"
        presentation="plain"
        ordered
        empty="Nothing recorded at the desk on this day."
      >
        {card.entries.map((entry) => (
          <RecordRow
            key={entry.entryId}
            lead={time(entry.occurredAt)}
            title={
              entry.kind === 'arrival'
                ? 'Signed in'
                : entry.collectorName
                  ? `Signed out with ${entry.collectorName}`
                  : 'Signed out alone'
            }
            detail={`${officeReasons[entry.reason]}, ${entry.excused ? 'excused' : 'not excused'}.${entry.code ? ` ${entry.code}.` : ''} Recorded by ${entry.recordedByName}.${entry.note ? ` ${entry.note}` : ''}`}
            {...(entry === last && !removing
              ? {
                  actions: (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setRemoving(true)}
                    >
                      Remove
                    </Button>
                  ),
                }
              : {})}
          />
        ))}
      </RecordList>
      {last && removing ? (
        <OperationForm
          compact
          draftKey={last.entryId}
          fields={[
            {
              name: 'reason',
              label: 'Why you are removing the last entry',
              description:
                'The day goes back to the attendance it had before. If it had none, check the attendance roster.',
              type: 'textarea',
              required: true,
              validate: noteTooLong,
            },
          ]}
          submitLabel="Remove entry"
          submitTone="danger"
          refresh={refresh}
          onSuccess={onRemoved}
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/school-office/entries/{entryId}/void',
                {
                  headers,
                  params: { path: { entryId: last.entryId } },
                  body: { reason: formText(values['reason']).trim() },
                },
              ),
            )
          }
        />
      ) : null}
      <RecordList
        label="Calls about this day"
        headingLevel="h3"
        presentation="plain"
        ordered
        empty="No calls recorded."
      >
        {card.contacts.map((contact) => (
          <RecordRow
            key={contact.contactId}
            lead={time(contact.recordedAt)}
            title={`${contact.guardianName ?? contact.emergencyContactName ?? 'Someone else'}: ${contactOutcomes[contact.outcome].toLowerCase()}`}
            detail={`${contactMethods[contact.method]}. Recorded by ${contact.recordedByName}.${contact.note ? ` ${contact.note}` : ''}`}
          />
        ))}
      </RecordList>
    </>
  );
}

type Concern = {
  enrollmentId: string;
  learnerId: string;
  givenName: string;
  familyName: string;
  gradeLevel: string | null;
  enrolledDays: number;
  unmarkedDays: number;
  missedDays: number;
  excusedDays: number;
  lateDays: number;
  unexcusedLateDays: number;
  level: 'severe' | 'chronic' | 'at_risk';
};

const concernLevels: Record<Concern['level'], string> = {
  severe: 'Severely absent',
  chronic: 'Chronically absent',
  at_risk: 'At risk',
};

const concernColumns: DirectoryColumn<Concern>[] = [
  { id: 'student', title: 'Student', render: studentLink },
  { id: 'grade', title: 'Grade', render: (row) => row.gradeLevel ?? '—' },
  {
    id: 'level',
    title: 'Level',
    render: (row) => (
      <StatusBadge tone={row.level === 'at_risk' ? 'attention' : 'danger'}>
        {concernLevels[row.level]}
      </StatusBadge>
    ),
  },
  {
    id: 'missed',
    title: 'Days missed',
    align: 'end',
    render: (row) =>
      `${row.missedDays} of ${row.enrolledDays} (${Math.round((row.missedDays / row.enrolledDays) * 100)}%)`,
  },
  {
    id: 'unmarked',
    title: 'Not marked',
    align: 'end',
    render: (row) => row.unmarkedDays,
  },
  {
    id: 'excused',
    title: 'Excused',
    align: 'end',
    render: (row) => row.excusedDays,
  },
  {
    id: 'late',
    title: 'Late or left early',
    align: 'end',
    render: (row) =>
      row.unexcusedLateDays
        ? `${row.lateDays} (${row.unexcusedLateDays} unexcused)`
        : row.lateDays,
  },
];

/** Students missing enough school to need support, worst first. */
export function AttendanceConcerns({ operationId }: { operationId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const concerns = useSdkQuery(
    `${scopeKey}:school-office:${operationId}:concerns`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/school-office/attendance-concerns', {
          headers,
          signal,
          params: { query: { operationId, limit: 99 } },
        }),
      ),
  );
  const { data } = concerns;
  return (
    <Panel
      title="Attendance concerns"
      description="Students who have missed 5% or more of the school days they were enrolled this school year. At 10% a student is chronically absent, and at 20% severely absent. Excused days count, and so does a day when the front desk recorded them away for half their class time or more. A day nobody marked is not counted as missed, so mark it to get the true figure. A student is listed after 10 school days."
    >
      <Stack>
        {data?.from && data.to ? (
          <p>
            {formatDate(data.from)} to {formatDate(data.to)}.
          </p>
        ) : null}
        {data && data.total > data.items.length ? (
          <Notice tone="attention">
            Showing the {data.items.length} students who have missed the most,
            of {data.total}.
          </Notice>
        ) : null}
        <DirectoryTable
          label="Attendance concerns"
          caption="Students who have missed the most days, first."
          rows={data?.items ?? []}
          columns={concernColumns}
          rowKey={(row) => row.enrollmentId}
          loading={
            concerns.loading && !data ? 'Loading attendance concerns.' : false
          }
          {...(concerns.error instanceof Error
            ? { error: concerns.error.message }
            : {})}
          onRetry={() => void concerns.refetch()}
          empty={<EmptyState title="No attendance concerns" />}
        />
      </Stack>
    </Panel>
  );
}
