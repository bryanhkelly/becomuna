import {
  DirectoryTable,
  EmptyState,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
  WorkspacePanel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type DailyAttendance = {
  id: string;
  enrollmentId: string;
  learnerId: string;
  attendanceDate: string;
  state: string;
  recordedBy: string;
  isCurrent: boolean;
  supersedesId: string | null;
};

export function AttendancePage() {
  const { context } = useApiContext();
  const { session, headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const operationId = session?.workspace.operationId || '';
  const attendance = useSdkQuery(
    `${scopeKey}:attendance:daily`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      const response = await client.GET('/api/v1/daily-attendance', {
        headers,
        signal,
        params: { query: { operationId, limit: 100 } },
      });
      return unwrap(response);
    },
  );
  const columns = useMemo<DirectoryColumn<DailyAttendance>[]>(
    () => [
      { id: 'date', title: 'Date', render: (item) => item.attendanceDate },
      { id: 'learner', title: 'Learner', render: (item) => item.learnerId },
      {
        id: 'enrollment',
        title: 'Enrollment',
        render: (item) => item.enrollmentId,
      },
      { id: 'state', title: 'State', render: (item) => item.state },
      {
        id: 'lineage',
        title: 'Correction lineage',
        render: (item) =>
          item.supersedesId
            ? `Supersedes ${item.supersedesId}`
            : 'Initial record',
      },
      {
        id: 'current',
        title: 'Current',
        render: (item) => (item.isCurrent ? 'Current' : 'Superseded'),
      },
    ],
    [],
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Student records"
        title="Official daily attendance"
        subtitle="Day-level attendance for the selected operation, with explicit correction lineage."
      />
      <WorkspaceNotice tone="attention">
        Open API-02/JOINT-03 handoff: registrar correction retrieval and an
        authenticated learner workspace have failed authorization resolution in
        accepted runs. This screen will display the canonical 403/404 state; it
        does not bypass either boundary or read a local substitute.
      </WorkspaceNotice>
      <WorkspaceNotice tone="info">
        Session attendance, room presence, and activity participation are
        different facts. Recording daily attendance requires explicit presence
        evidence IDs and a real calendar date.
      </WorkspaceNotice>
      <WorkspacePanel
        title="Daily attendance"
        description="Only the records returned for the exact current actor, operation, and represented subject."
      >
        <DirectoryTable
          label="Official daily attendance"
          caption="Authoritative day attendance and correction lineage."
          rows={attendance.data?.items || []}
          columns={columns}
          rowKey={(item) => item.id}
          loading={attendance.loading ? 'Loading daily attendance.' : false}
          {...(attendance.error instanceof Error
            ? { error: attendance.error.message }
            : {})}
          onRetry={() => void attendance.refetch()}
          empty={
            <EmptyState
              title="No daily attendance returned"
              description="Missing attendance is not the same as an absent record."
            />
          }
        />
        {attendance.data?.nextCursor ? (
          <WorkspaceNotice tone="attention">
            More attendance records exist beyond this bounded read. Narrow the
            authorized scope before relying on this list as exhaustive.
          </WorkspaceNotice>
        ) : null}
      </WorkspacePanel>
      <WorkspacePanel
        title="Record or correct daily attendance"
        description="Corrections require the prior attendance ID. The server validates evidence and supersession."
      >
        <OperationForm
          fields={[
            { name: 'enrollmentId', label: 'Enrollment ID', required: true },
            {
              name: 'attendanceDate',
              label: 'Attendance date (YYYY-MM-DD)',
              required: true,
            },
            {
              name: 'state',
              label: 'State',
              required: true,
              type: 'select',
              options: [
                { value: 'present', label: 'Present' },
                { value: 'absent', label: 'Absent' },
                { value: 'late', label: 'Late' },
                { value: 'excused', label: 'Excused' },
                { value: 'partial', label: 'Partial' },
              ],
            },
            {
              name: 'priorAttendanceId',
              label: 'Prior attendance ID (correction)',
            },
            {
              name: 'presenceIds',
              label: 'Presence evidence IDs',
              description:
                'Comma-separated UUIDs. Submit none only when the canonical rule permits it.',
              required: true,
            },
          ]}
          submitLabel="Record attendance"
          onSubmit={async (values) =>
            unwrap(
              await client.POST('/api/v1/daily-attendance', {
                headers,
                body: {
                  enrollmentId: formText(values['enrollmentId']).trim(),
                  attendanceDate: formText(values['attendanceDate']).trim(),
                  state: formText(values['state']) as
                    'present' | 'absent' | 'late' | 'excused' | 'partial',
                  ...(formText(values['priorAttendanceId']).trim()
                    ? {
                        priorAttendanceId: formText(
                          values['priorAttendanceId'],
                        ).trim(),
                      }
                    : {}),
                  presenceIds: formText(values['presenceIds'])
                    .split(',')
                    .map((item) => item.trim())
                    .filter(Boolean),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              }),
            )
          }
          onSuccess={() => void attendance.refetch()}
        />
      </WorkspacePanel>
    </PageFrame>
  );
}
