import {
  Button,
  DirectoryPage,
  DirectoryTable,
  Drawer,
  EmptyState,
  Field,
  Inline,
  Notice,
  QueryState,
  RecordList,
  RecordRow,
  Select,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { options } from '../lib/school-office.js';
import {
  alertKinds,
  doseOutcomes,
  exemptions,
  gradeNumbers,
  healthViews,
  localMoment,
  momentOf,
  readDoseDates,
  requirementGrades,
  type Dose,
  type HealthAlert,
  type HealthStudent,
  type HealthView,
  type Immunization,
  type Medication,
} from '../lib/student-care-records.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CarePages } from './care-pages.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { HealthRecord } from './health-record.js';
import { OperationForm, formText } from './operation-form.js';
import { dateField } from './school-operations.js';

const PAGE = 50;
const nameOf = (item: { givenName: string; familyName: string }) =>
  `${item.givenName} ${item.familyName}`;

/** Immunizations, allergies and medicine at school. A view of Student services
 * for health staff. */
export function StudentHealth() {
  const { session } = useScopedSdk();
  const [query, setQuery] = useState('');
  const operationId = session?.workspace.operationId || '';
  const capabilities = session?.workspace.capabilities ?? [];
  return (
    <DirectoryPage
      frameId="main-content"
      title="Health records"
      subtitle="Student services"
      breadcrumbs={
        <nav aria-label="Breadcrumb">
          <Link to="/student-services">Student services</Link>
        </nav>
      }
      query={query}
      onQueryChange={setQuery}
      searchLabel="Search students"
      searchPlaceholder="Student name"
    >
      {operationId && capabilities.includes('read_student_health') ? (
        <StudentList
          key={query}
          operationId={operationId}
          query={query}
          canWrite={capabilities.includes('write_student_health')}
        />
      ) : (
        <Notice tone="info">
          Select a program where you are health staff to work with health
          records.
        </Notice>
      )}
    </DirectoryPage>
  );
}

function StudentList({
  operationId,
  query,
  canWrite,
}: {
  operationId: string;
  query: string;
  canWrite: boolean;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const search = useDebounced(query.trim());
  const [chosenView, setView] = useState<HealthView>('missing');
  // A name is looked for among everyone, whatever list is open.
  const view = search ? 'all' : chosenView;
  const [offset, setOffset] = useState(0);
  const [chosen, setChosen] = useState<HealthStudent>();
  const [requirements, setRequirements] = useState(false);
  const students = useSdkQuery(
    `${scopeKey}:student-health:${operationId}:${view}:${search}:${offset}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/student-health/students', {
          headers,
          signal,
          params: {
            query: {
              operationId,
              view,
              limit: PAGE,
              offset,
              ...(search ? { search } : {}),
            },
          },
        }),
      ),
  );
  const data = students.data;
  const columns: DirectoryColumn<HealthStudent>[] = [
    { id: 'student', title: 'Student', render: nameOf },
    { id: 'grade', title: 'Grade', render: (row) => row.gradeLevel ?? '—' },
    {
      id: 'needed',
      title: 'Immunizations to complete',
      render: (row) => row.needed.join(', ') || 'None',
    },
    {
      id: 'due',
      title: 'Next due',
      render: (row) => (row.nextDueOn ? formatDate(row.nextDueOn) : '—'),
    },
    {
      id: 'alerts',
      title: 'Alerts',
      align: 'end',
      render: (row) => row.alerts,
    },
    {
      id: 'medicine',
      title: 'Medicines',
      align: 'end',
      render: (row) => row.medications,
    },
  ];
  return (
    <Stack>
      {data ? (
        <p>
          {`Enrolled: ${data.enrolled}. Missing an immunization: ${data.missing}. Due later: ${data.due}.`}
        </p>
      ) : null}
      <div className="form-grid">
        <Field label="Students to show">
          <Select
            value={view}
            disabled={Boolean(search)}
            onChange={(event) => {
              setView(event.target.value as HealthView);
              setOffset(0);
            }}
          >
            {options(healthViews).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Inline>
        <Button
          type="button"
          variant="outline"
          onClick={() => setRequirements(true)}
        >
          Required immunizations
        </Button>
      </Inline>
      <DirectoryTable
        label="Student health"
        caption="What each student still needs, and what staff should know."
        rows={data?.items ?? []}
        columns={columns}
        rowKey={(row) => row.learnerId}
        rowLabel={nameOf}
        loading={students.loading && !data ? 'Loading students.' : false}
        {...(students.error instanceof Error
          ? { error: students.error.message }
          : {})}
        onRetry={() => void students.refetch()}
        rowActions={[
          {
            id: 'open',
            label: (row: HealthStudent) => `Open ${nameOf(row)}`,
            allowed: () => true,
            onClick: setChosen,
          },
        ]}
        empty={
          <EmptyState
            title={search ? 'No students match' : 'No students here'}
            description={
              search
                ? 'Check the spelling.'
                : view === 'missing'
                  ? 'Nobody is missing an immunization on your list.'
                  : 'Choose another list, or find a student by name.'
            }
          />
        }
      />
      <CarePages
        offset={offset}
        size={PAGE}
        total={data?.total ?? 0}
        onChange={setOffset}
      />
      {requirements ? (
        <Requirements
          operationId={operationId}
          canWrite={canWrite}
          onChanged={students.refetch}
          onClose={() => setRequirements(false)}
        />
      ) : null}
      {chosen ? (
        <StudentHealthDrawer
          key={chosen.learnerId}
          operationId={operationId}
          student={chosen}
          canWrite={canWrite}
          onChanged={students.refetch}
          onClose={() => setChosen(undefined)}
        />
      ) : null}
    </Stack>
  );
}

function Requirements({
  operationId,
  canWrite,
  onChanged,
  onClose,
}: {
  operationId: string;
  canWrite: boolean;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const confirmation = useCommandConfirmation();
  const required = useSdkQuery(
    `${scopeKey}:immunization-requirements:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/student-health/immunization-requirements', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      ),
  );
  const refresh = [required.refetch, onChanged];
  return (
    <Drawer
      title="Required immunizations"
      description="Enter the list your state requires. Becomuna does not choose it for you."
      open
      onClose={onClose}
    >
      <Stack>
        <QueryState
          state={queryView(required, 'Loading requirements.')}
          onRetry={() => void required.refetch()}
        >
          <RecordList
            label="Required now"
            headingLevel="h3"
            presentation="plain"
            empty="Nothing is required yet."
          >
            {(required.data?.items ?? []).map((item) => (
              <RecordRow
                key={item.requirementId}
                title={item.title}
                detail={`${item.doses} ${item.doses === 1 ? 'dose' : 'doses'}. ${requirementGrades(item)}.`}
                {...(canWrite
                  ? {
                      actions: (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Stop requiring ${item.title}`}
                          onClick={() =>
                            confirmation.open({
                              title: `Stop requiring ${item.title}?`,
                              description:
                                'It no longer counts for anyone. Doses already recorded are kept.',
                              confirmLabel: 'Stop requiring',
                              destructive: true,
                              accepted: `${item.title} is no longer required.`,
                              refresh,
                              run: async () =>
                                unwrap(
                                  await client.POST(
                                    '/api/v1/student-health/immunization-requirements/{requirementId}/retire',
                                    {
                                      headers,
                                      params: {
                                        path: {
                                          requirementId: item.requirementId,
                                        },
                                      },
                                      body: { operationId },
                                    },
                                  ),
                                ),
                            })
                          }
                        >
                          Stop
                        </Button>
                      ),
                    }
                  : {})}
              />
            ))}
          </RecordList>
        </QueryState>
        {confirmation.element}
        {canWrite ? (
          <OperationForm
            compact
            fields={[
              {
                name: 'title',
                label: 'Immunization',
                description: 'Use the same name again to change it.',
                placeholder: 'MMR',
                required: true,
              },
              {
                name: 'doses',
                label: 'Doses needed',
                type: 'number',
                required: true,
                validate: (value) =>
                  Number.isInteger(Number(value)) &&
                  Number(value) >= 1 &&
                  Number(value) <= 10
                    ? undefined
                    : 'Enter a number from 1 to 10.',
              },
              {
                name: 'fromGrade',
                label: 'From grade',
                description: 'Leave both empty for every grade.',
                type: 'select',
                options: gradeNumbers,
              },
              {
                name: 'toGrade',
                label: 'To grade',
                type: 'select',
                options: gradeNumbers,
              },
            ]}
            submitLabel="Save immunization"
            successLabel="Immunization saved."
            refresh={refresh}
            onSubmit={async (values) => {
              const from = formText(values['fromGrade']);
              const to = formText(values['toGrade']);
              return unwrap(
                await client.POST(
                  '/api/v1/student-health/immunization-requirements',
                  {
                    headers,
                    body: {
                      operationId,
                      title: formText(values['title']).trim(),
                      doses: Number(values['doses']),
                      ...(from ? { fromGrade: Number(from) } : {}),
                      ...(to ? { toGrade: Number(to) } : {}),
                    },
                  },
                ),
              );
            }}
          />
        ) : null}
      </Stack>
    </Drawer>
  );
}

type HealthTask =
  | { kind: 'alert' }
  | { kind: 'medicine' }
  | { kind: 'shots'; item: Immunization }
  | { kind: 'dose'; item: Medication }
  | { kind: 'mistake'; dose: Dose };

function StudentHealthDrawer({
  operationId,
  student,
  canWrite,
  onChanged,
  onClose,
}: {
  operationId: string;
  student: HealthStudent;
  canWrite: boolean;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const confirmation = useCommandConfirmation();
  const [task, setTask] = useState<HealthTask>();
  const { learnerId } = student;
  const health = useSdkQuery(
    `${scopeKey}:student-health:${operationId}:student:${learnerId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/student-health/students/{learnerId}', {
          headers,
          signal,
          params: { path: { learnerId }, query: { operationId } },
        }),
      ),
  );
  const refresh = [health.refetch, onChanged];
  const done = async () => {
    setTask(undefined);
    await Promise.all(refresh.map((read) => read()));
  };
  const button = (label: string, about: string, onClick: () => void) => (
    <Button
      type="button"
      size="sm"
      variant="outline"
      aria-label={`${label}: ${about}`}
      onClick={onClick}
    >
      {label}
    </Button>
  );
  const endAlert = (alert: HealthAlert) =>
    confirmation.open({
      title: `Remove ${alert.name}?`,
      description: alert.shownAtDesk
        ? 'The front desk stops seeing it.'
        : 'It no longer shows on this record.',
      confirmLabel: 'Remove',
      destructive: true,
      accepted: `${alert.name} was removed.`,
      refresh,
      run: async () =>
        unwrap(
          await client.POST('/api/v1/student-health/alerts/{alertId}/end', {
            headers,
            params: { path: { alertId: alert.alertId } },
          }),
        ),
    });
  const stop = (item: Medication) =>
    confirmation.open({
      title: `Stop ${item.medicine}?`,
      description:
        'No more doses can be recorded under this permission. The doses given stay on the record.',
      confirmLabel: 'Stop medicine',
      destructive: true,
      accepted: `${item.medicine} was stopped.`,
      refresh,
      run: async () =>
        unwrap(
          await client.POST(
            '/api/v1/student-health/medications/{medicationId}/end',
            { headers, params: { path: { medicationId: item.medicationId } } },
          ),
        ),
    });
  return (
    <Drawer
      title={nameOf(student)}
      description={
        student.gradeLevel ? `Grade: ${student.gradeLevel}` : 'Health record'
      }
      size="wide"
      open
      onClose={onClose}
    >
      <QueryState
        state={queryView(health, 'Loading this record.')}
        onRetry={() => void health.refetch()}
      >
        {health.data ? (
          <Stack>
            {canWrite ? (
              <Inline>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTask({ kind: 'alert' })}
                >
                  Add allergy or condition
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTask({ kind: 'medicine' })}
                >
                  Add medicine
                </Button>
              </Inline>
            ) : null}
            {confirmation.element}
            {task ? (
              <TaskForm
                key={`${task.kind}:${'item' in task ? ('requirementId' in task.item ? task.item.requirementId : task.item.medicationId) : 'dose' in task ? task.dose.doseId : ''}`}
                operationId={operationId}
                learnerId={learnerId}
                guardians={health.data.guardians}
                task={task}
                onDone={done}
                onCancel={() => setTask(undefined)}
              />
            ) : null}
            <HealthRecord
              record={health.data}
              {...(canWrite
                ? {
                    actions: {
                      alert: (alert) =>
                        button('Remove', alert.name, () => endAlert(alert)),
                      immunization: (item) =>
                        button('Update', item.title, () =>
                          setTask({ kind: 'shots', item }),
                        ),
                      medication: (item) =>
                        item.state === 'current' ||
                        item.state === 'upcoming' ? (
                          <Inline>
                            {item.state === 'current'
                              ? button('Record dose', item.medicine, () =>
                                  setTask({ kind: 'dose', item }),
                                )
                              : null}
                            {button('Stop', item.medicine, () => stop(item))}
                          </Inline>
                        ) : null,
                      dose: (dose, item) =>
                        button(
                          'Mistake',
                          `${item.medicine}, ${formatDateTime(dose.at)}`,
                          () => setTask({ kind: 'mistake', dose }),
                        ),
                    },
                  }
                : {})}
            />
          </Stack>
        ) : null}
      </QueryState>
    </Drawer>
  );
}

const taskTitle = (task: HealthTask): string => {
  switch (task.kind) {
    case 'alert':
      return 'Add an allergy or condition';
    case 'medicine':
      return 'Add a medicine';
    case 'shots':
      return `Update ${task.item.title}`;
    case 'dose':
      return `Record a dose of ${task.item.medicine}, ${task.item.dose}`;
    case 'mistake':
      return 'Take a dose off the record';
  }
};

/** Stands for a guardian who has no account here. */
const NO_ACCOUNT = 'no-account';

function TaskForm({
  operationId,
  learnerId,
  guardians,
  task,
  onDone,
  onCancel,
}: {
  operationId: string;
  learnerId: string;
  guardians: readonly { personId: string; name: string }[];
  task: HealthTask;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const about = { operationId, learnerId };
  const text = (value: unknown) => formText(value).trim();
  const form = () => {
    switch (task.kind) {
      case 'alert':
        return (
          <OperationForm
            compact
            fields={[
              {
                name: 'kind',
                label: 'Kind',
                type: 'select',
                required: true,
                initialValue: 'allergy',
                options: options(alertKinds),
              },
              {
                name: 'name',
                label: 'What it is',
                placeholder: 'Peanuts',
                required: true,
              },
              {
                name: 'instructions',
                label: 'What staff should do',
                type: 'textarea',
              },
              { name: 'severe', label: 'Severe', type: 'checkbox' },
              {
                name: 'shownAtDesk',
                label: 'Show the front desk',
                description:
                  'The desk sees what it is and what to do, and nothing else from this record.',
                type: 'checkbox',
                initialValue: true,
              },
            ]}
            submitLabel="Add"
            onSuccess={onDone}
            onSubmit={async (values) => {
              const instructions = text(values['instructions']);
              return unwrap(
                await client.POST('/api/v1/student-health/alerts', {
                  headers,
                  body: {
                    ...about,
                    kind: formText(values['kind']) as HealthAlert['kind'],
                    name: text(values['name']),
                    ...(instructions ? { instructions } : {}),
                    severe: values['severe'] === true,
                    shownAtDesk: values['shownAtDesk'] === true,
                    idempotencyKey: values.idempotencyKey,
                  },
                }),
              );
            }}
          />
        );
      case 'shots':
        return (
          <OperationForm
            compact
            fields={[
              {
                name: 'doses',
                label: 'Dose dates',
                description: `Every dose so far, one on each line, as year-month-day. ${task.item.dosesNeeded} needed.`,
                type: 'textarea',
                initialValue: task.item.doseDates.join('\n'),
                validate: (value) => readDoseDates(formText(value)).problem,
              },
              {
                name: 'exemption',
                label: 'Exemption',
                description: 'Use only one your state accepts.',
                type: 'select',
                initialValue: task.item.exemption ?? '',
                options: options(exemptions),
              },
              {
                ...dateField('exemptUntil', 'Exempt until'),
                description: 'Leave empty if it does not end.',
                initialValue: task.item.exemptUntil ?? '',
              },
              {
                ...dateField('dueOn', 'Next dose due'),
                description:
                  'Until this day the student may attend while they finish. Not used with an exemption.',
                initialValue: task.item.dueOn ?? '',
              },
            ]}
            submitLabel="Save"
            onSuccess={onDone}
            onSubmit={async (values) => {
              const exemption = formText(values['exemption']);
              const exemptUntil = formText(values['exemptUntil']);
              const dueOn = formText(values['dueOn']);
              return unwrap(
                await client.POST('/api/v1/student-health/immunizations', {
                  headers,
                  body: {
                    ...about,
                    requirementId: task.item.requirementId,
                    doseDates: readDoseDates(formText(values['doses'])).dates,
                    ...(exemption
                      ? {
                          exemption: exemption as NonNullable<
                            Immunization['exemption']
                          >,
                        }
                      : {}),
                    ...(exemptUntil ? { exemptUntil } : {}),
                    ...(dueOn ? { dueOn } : {}),
                    idempotencyKey: values.idempotencyKey,
                  },
                }),
              );
            }}
          />
        );
      case 'medicine':
        return (
          <OperationForm
            compact
            fields={[
              { name: 'medicine', label: 'Medicine', required: true },
              {
                name: 'dose',
                label: 'Dose',
                placeholder: '1 tablet, 10 mg',
                required: true,
              },
              {
                name: 'instructions',
                label: 'When and how to give it',
                type: 'textarea',
                required: true,
              },
              { name: 'prescriber', label: 'Prescribed by' },
              {
                name: 'signer',
                label: 'Who signed the permission',
                description:
                  'Guardians whose relationship covers health are listed. Keep the signed form.',
                type: 'select',
                required: true,
                options: [
                  ...guardians.map((guardian) => ({
                    value: guardian.personId,
                    label: guardian.name,
                  })),
                  { value: NO_ACCOUNT, label: 'Someone not listed' },
                ],
              },
              {
                name: 'signedByName',
                label: 'Name of the person not listed',
                validate: (value, values) =>
                  values['signer'] === NO_ACCOUNT && !text(value)
                    ? 'Enter the name on the form.'
                    : undefined,
              },
              dateField('startsOn', 'First day', true),
              dateField('endsOn', 'Last day', true),
              {
                name: 'minHoursBetween',
                label: 'Hours between doses, at least',
                description: 'A dose given sooner than this is refused.',
                type: 'number',
                validate: (value) =>
                  !formText(value) ||
                  (Number.isInteger(Number(value)) &&
                    Number(value) >= 1 &&
                    Number(value) <= 168)
                    ? undefined
                    : 'Enter whole hours, from 1 to 168.',
              },
            ]}
            submitLabel="Add medicine"
            onSuccess={onDone}
            onSubmit={async (values) => {
              const signer = formText(values['signer']);
              const prescriber = text(values['prescriber']);
              const hours = formText(values['minHoursBetween']);
              return unwrap(
                await client.POST('/api/v1/student-health/medications', {
                  headers,
                  body: {
                    ...about,
                    medicine: text(values['medicine']),
                    dose: text(values['dose']),
                    instructions: text(values['instructions']),
                    ...(prescriber ? { prescriber } : {}),
                    ...(signer === NO_ACCOUNT
                      ? { signedByName: text(values['signedByName']) }
                      : { guardianId: signer }),
                    startsOn: formText(values['startsOn']),
                    endsOn: formText(values['endsOn']),
                    ...(hours ? { minHoursBetween: Number(hours) } : {}),
                    idempotencyKey: values.idempotencyKey,
                  },
                }),
              );
            }}
          />
        );
      case 'dose':
        return (
          <OperationForm
            compact
            fields={[
              {
                name: 'at',
                label: 'When',
                type: 'datetime-local',
                required: true,
                initialValue: localMoment(new Date()),
              },
              {
                name: 'outcome',
                label: 'What happened',
                type: 'select',
                required: true,
                options: options(doseOutcomes),
              },
              {
                name: 'note',
                label: 'Note',
                type: 'textarea',
                validate: (value, values) =>
                  values['outcome'] &&
                  values['outcome'] !== 'given' &&
                  !text(value)
                    ? 'Say why it was not given.'
                    : undefined,
              },
            ]}
            submitLabel="Record dose"
            onSuccess={onDone}
            onSubmit={async (values) => {
              const note = text(values['note']);
              return unwrap(
                await client.POST(
                  '/api/v1/student-health/medications/{medicationId}/doses',
                  {
                    headers,
                    params: { path: { medicationId: task.item.medicationId } },
                    body: {
                      at: momentOf(formText(values['at'])),
                      outcome: formText(values['outcome']) as Dose['outcome'],
                      ...(note ? { note } : {}),
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              );
            }}
          />
        );
      case 'mistake':
        return (
          <OperationForm
            compact
            fields={[
              {
                name: 'reason',
                label: 'Why it was a mistake',
                type: 'textarea',
                required: true,
              },
            ]}
            submitLabel="Take off the record"
            submitTone="danger"
            onSuccess={onDone}
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/student-health/doses/{doseId}/remove',
                  {
                    headers,
                    params: { path: { doseId: task.dose.doseId } },
                    body: { reason: text(values['reason']) },
                  },
                ),
              )
            }
          />
        );
    }
  };
  return (
    <Stack>
      <h3>{taskTitle(task)}</h3>
      {form()}
      <Inline>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </Inline>
    </Stack>
  );
}
