import {
  today as currentDay,
  workspaceTimeZone,
} from '../lib/calendar-time.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Input,
  Panel,
  Select,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { personRecordHref } from '../lib/person-record.js';
import { useSdkQuery } from '../lib/query.js';
import { options } from '../lib/school-office.js';
import {
  exitReasons,
  type ExitCode,
  type ExitReason,
  type SchoolExit,
} from '../lib/school-letters.js';
import { useExitCodes } from '../lib/use-exit-codes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CarePages } from './care-pages.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { OperationForm, formText } from './operation-form.js';

const PAGE = 50;
const views = {
  all: 'Everyone who left',
  needs_reason: 'Reason or code missing',
};
type View = keyof typeof views;

/** Who left in a period and why, as the state asks for it. */
export function StudentsWhoLeft({ operationId }: { operationId: string }) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const today = currentDay(workspaceTimeZone(session?.workspace));
  const [from, setFrom] = useState(
    `${Number(today.slice(0, 4)) - (today.slice(5) < '08-01' ? 1 : 0)}-08-01`,
  );
  const [to, setTo] = useState(today);
  const [view, setView] = useState<View>('all');
  const [offset, setOffset] = useState(0);
  const exits = useSdkQuery(
    `${scopeKey}:school-exits:${operationId}:${from}:${to}:${view}:${offset}`,
    async (signal) =>
      from && to
        ? unwrap(
            await client.GET('/api/v1/school-office/exits', {
              headers,
              signal,
              params: {
                query: { operationId, from, to, view, limit: PAGE, offset },
              },
            }),
          )
        : undefined,
  );
  const organizationId = session?.workspace.organizationId ?? '';
  const columns: DirectoryColumn<SchoolExit>[] = [
    {
      id: 'student',
      title: 'Student',
      render: (row) => (
        <Link
          to={`${personRecordHref(organizationId, row.learnerId)}?section=learning&enrollment=${row.enrollmentId}`}
        >
          {`${row.givenName} ${row.familyName}`}
        </Link>
      ),
    },
    { id: 'grade', title: 'Grade', render: (row) => row.gradeLevel ?? '—' },
    { id: 'left', title: 'Left', render: (row) => formatDate(row.leftOn) },
    { id: 'code', title: 'State code', render: (row) => row.code ?? '—' },
    {
      id: 'reason',
      title: 'Reason',
      render: (row) =>
        row.standardReason ? exitReasons[row.standardReason] : 'Missing',
    },
    {
      id: 'destination',
      title: 'New school',
      render: (row) => row.destination ?? '—',
    },
  ];
  const { data } = exits;
  return (
    <Panel
      title="Students who left"
      description="Everyone whose enrollment was ended in this period. Open a student to add or correct the reason."
    >
      <Stack>
        <div className="form-grid">
          <Field label="From">
            <Input
              type="date"
              value={from}
              max={to}
              onChange={(event) => {
                setFrom(event.target.value);
                setOffset(0);
              }}
            />
          </Field>
          <Field label="To">
            <Input
              type="date"
              value={to}
              min={from}
              onChange={(event) => {
                setTo(event.target.value);
                setOffset(0);
              }}
            />
          </Field>
          <Field label="Students to show">
            <Select
              value={view}
              onChange={(event) => {
                setView(event.target.value as View);
                setOffset(0);
              }}
            >
              {options(views).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {data?.needsReason ? (
          <p>{`Reason or code missing: ${data.needsReason}.`}</p>
        ) : null}
        <DirectoryTable
          label="Students who left"
          caption="Most recent first."
          rows={data?.items ?? []}
          columns={columns}
          rowKey={(row) => row.enrollmentId}
          loading={
            exits.loading && !data ? 'Loading students who left.' : false
          }
          {...(exits.error instanceof Error
            ? { error: exits.error.message }
            : {})}
          onRetry={() => void exits.refetch()}
          empty={<EmptyState title="Nobody in this period" />}
        />
        <CarePages
          offset={offset}
          size={PAGE}
          total={data?.total ?? 0}
          onChange={setOffset}
        />
      </Stack>
    </Panel>
  );
}

/** The state's withdrawal codes, entered by the school. */
export function ExitCodes({ operationId }: { operationId: string }) {
  const { client, headers } = useScopedSdk();
  const codes = useExitCodes(operationId);
  const confirmation = useCommandConfirmation();
  const [added, setAdded] = useState(0);
  const columns: DirectoryColumn<ExitCode>[] = [
    { id: 'code', title: 'Code', render: (row) => row.code },
    { id: 'name', title: 'Name', render: (row) => row.name },
    {
      id: 'reason',
      title: 'Standard reason',
      render: (row) => exitReasons[row.standardReason],
    },
    {
      id: 'actions',
      title: 'Actions',
      render: (row) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={`Retire ${row.code}`}
          onClick={() =>
            confirmation.open({
              title: `Retire ${row.code}?`,
              description:
                'Staff can no longer choose it. Students who left with it keep it.',
              confirmLabel: 'Retire code',
              destructive: true,
              accepted: `${row.code} was retired.`,
              refresh: [codes.refetch],
              run: async () =>
                unwrap(
                  await client.POST(
                    '/api/v1/school-office/exit-codes/{codeId}/retire',
                    { headers, params: { path: { codeId: row.codeId } } },
                  ),
                ),
            })
          }
        >
          Retire
        </Button>
      ),
    },
  ];
  return (
    <Panel
      title="State withdrawal codes"
      description="Enter the codes your state uses for students who leave, and the standard reason each one means. Staff then choose the code when they end an enrollment."
    >
      <Stack>
        {confirmation.element}
        <DirectoryTable
          label="Withdrawal codes in use"
          caption="Staff choose from these."
          rows={codes.data ?? []}
          columns={columns}
          rowKey={(row) => row.codeId}
          loading={codes.loading && !codes.data ? 'Loading codes.' : false}
          {...(codes.error instanceof Error
            ? { error: codes.error.message }
            : {})}
          onRetry={() => void codes.refetch()}
          empty={
            <EmptyState
              title="No codes yet"
              description="Staff choose a standard reason until you add some."
            />
          }
        />
        <OperationForm
          key={added}
          compact
          draftKey={`exit-code-${added}`}
          fields={[
            {
              name: 'code',
              label: 'Code',
              description: 'As your state writes it, such as W01.',
              required: true,
              validate: (value) =>
                /^[A-Za-z0-9][A-Za-z0-9.-]{0,9}$/.test(formText(value).trim())
                  ? undefined
                  : 'Use up to 10 letters, numbers, dots or dashes.',
            },
            {
              name: 'name',
              label: 'Name',
              required: true,
              validate: (value) =>
                formText(value).trim().length > 120
                  ? 'Use at most 120 characters.'
                  : undefined,
            },
            {
              name: 'standardReason',
              label: 'Standard reason',
              type: 'select',
              required: true,
              options: options(exitReasons),
            },
          ]}
          submitLabel="Add code"
          successLabel="Code added."
          refresh={[codes.refetch]}
          onSuccess={() => setAdded((count) => count + 1)}
          onSubmit={async (values) =>
            unwrap(
              await client.POST('/api/v1/school-office/exit-codes', {
                headers,
                body: {
                  operationId,
                  code: formText(values['code']).trim(),
                  name: formText(values['name']).trim(),
                  standardReason: formText(
                    values['standardReason'],
                  ) as ExitReason,
                  idempotencyKey: values.idempotencyKey,
                },
              }),
            )
          }
        />
      </Stack>
    </Panel>
  );
}
