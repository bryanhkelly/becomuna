import {
  today as currentDay,
  workspaceTimeZone,
} from '../lib/calendar-time.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  Field,
  Inline,
  Input,
  Select,
  Stack,
} from '@becomuna/brentwood';
import { AttendancePage as AttendanceView } from '@becomuna/brentwood/pages';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  matchingLearner,
  personRecordLinks,
} from '../lib/person-record-links.js';
import { usePersonPageOrganization } from '../lib/person-names.js';
import { AttendanceOperationsPanel } from '../components/attendance-operations-panel.js';
import { SiteSessionAttendancePage } from '../components/site-session-attendance-panel.js';
import { AttendanceCorrectionForm } from '../components/attendance-correction-form.js';
import {
  attendanceDayLabel,
  attendanceStateLabel,
  attendanceStates,
} from '../lib/attendance-states.js';
import { formatDate } from '../lib/format.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { recordWindow } from '../lib/window-state.js';
import { useUrlChoice } from '../lib/url-state.js';
import { SavedViews } from '../components/saved-views.js';
import { siteIsPartOfProgram } from '../lib/workspace-reach.js';

type DailyAttendance =
  paths['/api/v1/daily-attendance']['get']['responses'][200]['content']['application/json']['items'][number];

export function AttendancePage() {
  const { operationId, scopeKey, session } = useSession();
  // Site attendance is for site-scoped authority. A site that is only the
  // placement of an operation-wide role keeps the operation workspace.
  if (session?.workspace.siteId && siteIsPartOfProgram(session.workspace)) {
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
  const personPageOrganization = usePersonPageOrganization();
  const { client, headers, scopeKey, session } = useScopedSdk();
  const [correctionId, setCorrectionId] = useState<string>();
  const [confirmation, setConfirmation] = useState<string>();
  const [searchParams] = useSearchParams();
  const learnerId = searchParams.get('learnerId');
  const [day, setDay] = useUrlChoice<string>('day', ['', 'today'], '');
  const [chosenDate, setChosenDate] = useState('');
  const today = currentDay(workspaceTimeZone(session?.workspace));
  const dateFilter = day === 'today' ? today : chosenDate;
  const setDateFilter = (value: string) => {
    setChosenDate(value);
    setDay(value === today ? 'today' : '');
  };
  const [stateFilter, setStateFilter] = useUrlChoice<string>(
    'state',
    ['', ...attendanceStates.map((option) => option.value)],
    '',
  );
  const [historyFilter, setHistoryFilter] = useUrlChoice<string>(
    'history',
    ['current', 'all'],
    'current',
  );
  const [windows, setWindows] = useState<(string | null)[]>([null]);
  const windowCursor = windows.at(-1) ?? null;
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
      context="Mark each day's attendance, then correct a record if something changes."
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
          // Another day from the Work queue starts its own roster.
          key={searchParams.get('date') ?? ''}
          operationId={operationId}
          onChange={() => void attendance.refetch()}
        />
      }
      filters={
        <Stack>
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
                {attendanceStates.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Records to show">
              <Select
                value={historyFilter}
                onChange={(event) => setHistoryFilter(event.target.value)}
              >
                <option value="current">Current records</option>
                <option value="all">Current and replaced records</option>
              </Select>
            </Field>
          </div>
          <SavedViews list="attendance" onOpen={() => setChosenDate('')} />
        </Stack>
      }
      {...(learnerId
        ? {
            scope: {
              message: 'Showing attendance for this learner on this page.',
              action: {
                label: 'Show all learners',
                href: '/attendance',
              },
            },
          }
        : {})}
      resultSummary={`${visibleRows.length} matching records on page ${windows.length}. Filters apply to this page only.`}
      state={recordWindow(
        attendance,
        () =>
          visibleRows.map((item, index) => {
            // Links once for each student, so no two link groups share a name.
            const first =
              visibleRows.findIndex(
                (row) => row.learnerId === item.learnerId,
              ) === index;
            return {
              id: item.id,
              learner: item.learnerName,
              ...(first
                ? {
                    recordLinks: personRecordLinks({
                      personId: item.learnerId,
                      organizationId: personPageOrganization(item.learnerId),
                    }),
                  }
                : {}),
              date: formatDate(item.attendanceDate),
              status: {
                label: attendanceDayLabel(item),
                tone: item.isCurrent ? 'info' : 'neutral',
              },
              revision: item.supersedesId ? 'Correction' : 'First record',
              currency: item.isCurrent ? 'Current' : 'Replaced',
              correctionAllowed: canWrite && item.isCurrent,
            };
          }),
        'Daily attendance could not be loaded.',
        (data) =>
          data.complete && windows.length === 1
            ? undefined
            : 'This page is part of the attendance history. Use Previous records or More records to see the rest.',
      )}
      onRetry={() => void attendance.refetch()}
      onCorrect={(id) => {
        setConfirmation(undefined);
        setCorrectionId(id);
      }}
      {...(operationId && canWrite && (correctionId || confirmation)
        ? {
            recording: {
              mode: 'correct' as const,
              stale: Boolean(correctionId && !correction),
              ...(correctionId
                ? { onCancelCorrection: () => setCorrectionId(undefined) }
                : {}),
              ...(correction
                ? {
                    correction: `${correction.learnerName}, ${formatDate(correction.attendanceDate)}. Recorded as ${attendanceStateLabel(correction.state).toLowerCase()}.`,
                    form: (
                      <AttendanceCorrectionForm
                        key={correction.id}
                        operationId={operationId}
                        record={correction}
                        onSaved={() => {
                          setConfirmation('Correction saved.');
                          setCorrectionId(undefined);
                          return attendance.refetch();
                        }}
                      />
                    ),
                  }
                : {}),
              ...(confirmation
                ? {
                    command: {
                      kind: 'accepted' as const,
                      detail: confirmation,
                    },
                  }
                : {}),
            },
          }
        : {})}
    />
  );
}
