import { Notice, QueryState } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useEffect, useRef } from 'react';
import { unwrap } from '../lib/api.js';
import { attendanceChoices } from '../lib/attendance-codes.js';
import { useAttendanceCodes } from '../lib/use-attendance-codes.js';
import { requiresEvidence } from '../lib/attendance-states.js';
import { readRosterRow } from '../lib/attendance-roster-row.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

type DailyAttendance =
  paths['/api/v1/daily-attendance']['get']['responses'][200]['content']['application/json']['items'][number];

/**
 * Corrects one official record. The day's room arrivals for the learner are
 * read and attached, so nobody types a reference.
 */
export function AttendanceCorrectionForm({
  operationId,
  record,
  onSaved,
}: {
  operationId: string;
  record: DailyAttendance;
  onSaved: () => Promise<void> | void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const container = useRef<HTMLDivElement>(null);
  // The form opens below the records, so bring the person to it.
  useEffect(() => container.current?.focus(), []);
  const roster = useSdkQuery(
    `${scopeKey}:attendance-roster:${operationId}:${record.attendanceDate}:${record.enrollmentId}`,
    (signal) =>
      readRosterRow(
        record.enrollmentId,
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/daily-attendance/recording-roster', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  date: record.attendanceDate,
                  limit: 99,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        signal,
      ),
  );
  const arrivals = roster.data?.row?.presenceIds ?? [];
  const codes = useAttendanceCodes(operationId);
  const options = attendanceChoices(codes.data ?? []).filter(
    (choice) => arrivals.length > 0 || !requiresEvidence(choice.state),
  );
  return (
    <div
      ref={container}
      tabIndex={-1}
      role="group"
      aria-label="Attendance correction"
      className="page-stack"
    >
      <QueryState
        loading={roster.loading ? 'Checking room arrivals.' : undefined}
        error={roster.error instanceof Error ? roster.error.message : undefined}
        onRetry={() => void roster.refetch()}
      >
        {roster.data?.complete === false ? (
          <Notice tone="attention">
            The roster for that day is too long to read in full, and this
            learner was not in the part that was read. A room arrival may exist
            that is not shown here.
          </Notice>
        ) : null}
        <Notice tone="info">
          {arrivals.length
            ? `Room arrivals recorded that day: ${arrivals.length}. They are attached when you choose present, late or partial.`
            : roster.data?.complete === false
              ? 'Only absent or excused can be chosen here. To record a late arrival or early departure, use the front desk.'
              : 'No room arrival is recorded for that day, so only absent or excused can be chosen. To record a late arrival or early departure, use the front desk.'}
        </Notice>
        <OperationForm
          fields={[
            {
              name: 'state',
              label: 'Correct attendance to',
              required: true,
              type: 'select',
              options: options.map(({ value, label }) => ({ value, label })),
              ...(options.some((option) => option.value === record.state)
                ? { initialValue: record.state }
                : {}),
            },
          ]}
          submitLabel="Save correction"
          onSubmit={async (values) => {
            const choice = options.find(
              (option) => option.value === values['state'],
            );
            if (!choice) throw new Error('Choose the correct attendance.');
            return unwrap(
              await client.POST('/api/v1/daily-attendance', {
                headers,
                body: {
                  enrollmentId: record.enrollmentId,
                  attendanceDate: record.attendanceDate,
                  state: choice.state,
                  ...(choice.codeId ? { codeId: choice.codeId } : {}),
                  priorAttendanceId: record.id,
                  presenceIds: requiresEvidence(choice.state) ? arrivals : [],
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              }),
            );
          }}
          onSuccess={() => void onSaved()}
        />
      </QueryState>
    </div>
  );
}
