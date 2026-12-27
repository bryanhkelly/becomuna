import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  AttendancePage as AttendanceView,
  Button,
  Field,
  Inline,
  Input,
  Select,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  matchingLearner,
  personRecordLinks,
} from '../lib/person-record-links.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import { AttendanceOperationsPanel } from '../components/attendance-operations-panel.js';
import { SiteSessionAttendancePage } from '../components/site-session-attendance-panel.js';
import { OperationForm, formText } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { usePersonNames } from '../lib/person-names.js';
import { personLabel } from '../lib/person-record.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { localDateKey } from '../lib/school-operations.js';
import { recordWindow } from '../lib/window-state.js';
import { useUrlChoice } from '../lib/url-state.js';

type DailyAttendance =
  paths['/api/v1/daily-attendance']['get']['responses'][200]['content']['application/json']['items'][number];

type AttendanceState =
  paths['/api/v1/daily-attendance']['post']['requestBody']['content']['application/json']['state'];

const stateOptions = [
  { value: 'present', label: 'Present' },
  { value: 'absent', label: 'Absent' },
  { value: 'late', label: 'Late' },
  { value: 'excused', label: 'Excused' },
  { value: 'partial', label: 'Partial' },
] as const;

export function AttendancePage() {
  const { operationId, scopeKey, session } = useSession();
  // Site attendance is for site-scoped authority. A site that is only the
  // placement of an operation-wide role keeps the operation workspace.
  if (session?.workspace.siteScoped && session.workspace.siteId) {
    return (
      <SiteSessionAttendancePage
        key={scopeKey}
        operationId={operationId}
        siteId={session.workspace.siteId}
      />
    );
  }
  return <AttendanceWorkspace key={scopeKey} operationId={operationId} />;
}

function AttendanceWorkspace({ operationId }: { operationId: string }) {
  const directoryOrganization = useDirectoryOrganization();
  const personNames = usePersonNames(directoryOrganization);
  const { client, headers, scopeKey, session } = useScopedSdk();
  const [correctionId, setCorrectionId] = useState<string>();
  const [confirmation, setConfirmation] = useState<string>();
  const [searchParams] = useSearchParams();
  const learnerId = searchParams.get('learnerId');
  const [day, setDay] = useUrlChoice<string>('day', ['', 'today'], '');
  const [chosenDate, setChosenDate] = useState('');
  const today = localDateKey(new Date());
  const dateFilter = day === 'today' ? today : chosenDate;
  const setDateFilter = (value: string) => {
    setChosenDate(value);
    setDay(value === today ? 'today' : '');
  };
  const [stateFilter, setStateFilter] = useUrlChoice<string>(
    'state',
    ['', ...stateOptions.map((option) => option.value)],
    '',
  );
  const [historyFilter, setHistoryFilter] = useUrlChoice<string>(
    'history',
    ['current', 'all'],
    'current',
  );
  const [windows, setWindows] = useState<(string | null)[]>([null]);
  const windowCursor = windows.at(-1) ?? null;
  const [formEpoch, setFormEpoch] = useState(0);
  const canWrite =
    session?.context.grantKind === 'self' &&
    session.context.representedPersonId === session.actor.personId &&
    session.workspace.capabilities.includes('write_attendance');
  const attendance = useSdkQuery(
    `${scopeKey}:attendance:daily:${windowCursor ?? 'first'}`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return iterateCollection<DailyAttendance>(
        async (cursor) => {
          const position = cursor ?? windowCursor;
          return unwrap(
            await client.GET('/api/v1/daily-attendance', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  limit: 50,
                  ...(position ? { cursor: position } : {}),
                },
              },
            }),
          );
        },
        { maxPages: 10, signal },
      );
    },
  );
  const correction = attendance.data?.items.find(
    (item) => item.id === correctionId && item.isCurrent,
  );
  const visibleRows = matchingLearner(attendance.data?.items ?? [], learnerId)
    .filter(
      (item) =>
        (!dateFilter || item.attendanceDate === dateFilter) &&
        (!stateFilter || item.state === stateFilter) &&
        (historyFilter === 'all' || item.isCurrent),
    )
    .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));

  return (
    <AttendanceView
      frameId="main-content"
      context="Day-level attendance for the selected operation, with explicit correction lineage."
      notices={
        <Inline>
          <Button
            type="button"
            variant={day === 'today' ? 'secondary' : 'outline'}
            aria-pressed={day === 'today'}
            onClick={() => setDateFilter(day === 'today' ? '' : today)}
          >
            Today
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={
              windows.length === 1 ||
              attendance.loading ||
              Boolean(correctionId)
            }
            onClick={() => setWindows((current) => current.slice(0, -1))}
          >
            Previous records
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={
              !attendance.data?.nextCursor ||
              windows.includes(attendance.data.nextCursor) ||
              attendance.loading ||
              Boolean(correctionId)
            }
            onClick={() => {
              const next = attendance.data?.nextCursor;
              if (next)
                setWindows((current) =>
                  current.includes(next) ? current : [...current, next],
                );
            }}
          >
            More records
          </Button>
        </Inline>
      }
      operations={
        <AttendanceOperationsPanel
          operationId={operationId}
          onChange={() => void attendance.refetch()}
        />
      }
      filters={
        <div className="form-grid">
          <Field label="Attendance date">
            <Input
              type="date"
              value={dateFilter}
              onChange={(event) => setDateFilter(event.target.value)}
            />
          </Field>
          <Field label="Attendance state">
            <Select
              value={stateFilter}
              onChange={(event) => setStateFilter(event.target.value)}
            >
              <option value="">All states</option>
              {stateOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Revision visibility">
            <Select
              value={historyFilter}
              onChange={(event) => setHistoryFilter(event.target.value)}
            >
              <option value="current">Current records</option>
              <option value="all">All revisions</option>
            </Select>
          </Field>
        </div>
      }
      {...(learnerId
        ? {
            scope: {
              message:
                'Showing attendance for this learner in the current window.',
              action: {
                label: 'Show all learners',
                href: '/attendance',
              },
            },
          }
        : {})}
      resultSummary={`${visibleRows.length} matching records in window ${windows.length}. Filters apply to this window, not the entire attendance history.`}
      state={recordWindow(
        attendance,
        () =>
          visibleRows.map((item) => {
            const learner = personLabel(personNames, item.learnerId);
            return {
              id: item.id,
              learner,
              recordLinks: personRecordLinks({
                personId: item.learnerId,
                ...(directoryOrganization
                  ? { organizationId: directoryOrganization }
                  : {}),
              }),
              date: item.attendanceDate,
              enrollment: item.enrollmentId,
              status: {
                label: item.state,
                tone: item.isCurrent ? 'info' : 'neutral',
              },
              revision: item.supersedesId
                ? `Supersedes ${item.supersedesId}`
                : 'Initial record',
              currency: item.isCurrent ? 'Current' : 'Superseded',
              correctionAllowed: canWrite && item.isCurrent,
            };
          }),
        'Daily attendance could not be loaded.',
        (data) =>
          data.complete && windows.length === 1
            ? undefined
            : 'This window is part of the attendance history. Use Previous records or More records to explore the rest.',
      )}
      onRetry={() => void attendance.refetch()}
      onCorrect={(id) => {
        setConfirmation(undefined);
        setCorrectionId(id);
      }}
      {...(operationId && canWrite
        ? {
            recording: {
              mode: correctionId ? 'correct' : 'record',
              stale: Boolean(correctionId && !correction),
              onCancelCorrection: () => setCorrectionId(undefined),
              ...(correction
                ? {
                    correction: `Correcting ${correction.attendanceDate} for learner ${personLabel(personNames, correction.learnerId)}. Current state: ${correction.state}.`,
                  }
                : {}),
              ...(confirmation
                ? {
                    command: { kind: 'accepted', detail: confirmation },
                  }
                : {}),
              form: (
                <OperationForm
                  key={correctionId ?? `new:${formEpoch}`}
                  fields={[
                    ...(!correction
                      ? [
                          {
                            name: 'enrollmentId',
                            label: 'Enrollment ID',
                            required: true,
                          },
                          {
                            name: 'attendanceDate',
                            label: 'Attendance date (YYYY-MM-DD)',
                            required: true,
                          },
                        ]
                      : []),
                    {
                      name: 'state',
                      label: 'State',
                      required: true,
                      type: 'select',
                      initialValue: correction?.state ?? '',
                      options: [...stateOptions],
                    },
                    {
                      name: 'presenceIds',
                      label: 'Presence evidence IDs',
                      description:
                        'Comma-separated UUIDs. Required for present, late or partial; leave blank for absent or excused.',
                    },
                  ]}
                  submitLabel={
                    correction ? 'Save correction' : 'Record attendance'
                  }
                  onSubmit={async (values) => {
                    const state = formText(values['state']) as AttendanceState;
                    const presenceIds = formText(values['presenceIds'])
                      .split(',')
                      .map((item) => item.trim())
                      .filter(Boolean);
                    const needsPresence =
                      state === 'present' ||
                      state === 'late' ||
                      state === 'partial';
                    if (needsPresence && presenceIds.length === 0) {
                      throw new Error(
                        'This attendance state requires presence evidence.',
                      );
                    }
                    if (!needsPresence && presenceIds.length > 0) {
                      throw new Error(
                        'Absent and excused records cannot include presence evidence.',
                      );
                    }
                    if (new Set(presenceIds).size !== presenceIds.length) {
                      throw new Error('Presence evidence IDs must be unique.');
                    }
                    return unwrap(
                      await client.POST('/api/v1/daily-attendance', {
                        headers,
                        body: {
                          enrollmentId:
                            correction?.enrollmentId ??
                            formText(values['enrollmentId']).trim(),
                          attendanceDate:
                            correction?.attendanceDate ??
                            formText(values['attendanceDate']).trim(),
                          state,
                          ...(correction
                            ? { priorAttendanceId: correction.id }
                            : {}),
                          presenceIds,
                          idempotencyKey: formText(values['idempotencyKey']),
                        },
                      }),
                    );
                  }}
                  onSuccess={() => {
                    setConfirmation(
                      correction
                        ? 'Correction accepted by the server.'
                        : 'Attendance accepted by the server.',
                    );
                    setCorrectionId(undefined);
                    setFormEpoch((epoch) => epoch + 1);
                  }}
                  refresh={[attendance.refetch]}
                />
              ),
            },
          }
        : {})}
    />
  );
}
