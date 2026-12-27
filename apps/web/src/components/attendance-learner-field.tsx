import { Combobox, Input } from '@becomuna/brentwood';
import { attendanceRoster } from '../lib/attendance-roster.js';
import { formText, type OperationField } from '../lib/operation-draft.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

export function attendanceDateField(today: string): OperationField {
  return {
    name: 'attendanceDate',
    label: 'Attendance date',
    required: true,
    initialValue: today,
    renderControl: ({ id, value, onChange, disabled }) => (
      <Input
        id={id}
        type="date"
        max={today}
        required
        value={formText(value)}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    ),
  };
}

/** A learner enrolled on the chosen date, by name. */
export function attendanceLearnerField(operationId: string): OperationField {
  return {
    name: 'enrollmentId',
    label: 'Learner',
    required: true,
    resetOn: ['attendanceDate'],
    renderControl: ({ id, value, onChange, disabled, values }) => (
      <AttendanceLearner
        id={id}
        value={formText(value)}
        onChange={onChange}
        disabled={disabled}
        operationId={operationId}
        date={formText(values['attendanceDate'])}
      />
    ),
  };
}

function AttendanceLearner({
  id,
  value,
  onChange,
  disabled,
  operationId,
  date,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  operationId: string;
  date: string;
}) {
  const sdk = useScopedSdk();
  const roster = useSdkQuery(
    `${sdk.scopeKey}:attendance-learners:${operationId}:${date}`,
    async (signal) =>
      date
        ? attendanceRoster(sdk, operationId, date, signal)
        : { items: [], complete: true, nextCursor: null },
  );
  return (
    <Combobox
      id={id}
      required
      value={value}
      onValueChange={onChange}
      disabled={disabled || !date}
      placeholder={date ? 'Search by learner' : 'Choose the date first'}
      options={(roster.data?.items ?? []).map((item) => ({
        value: item.enrollmentId,
        label: `${item.givenName} ${item.familyName}`,
        description: item.deploymentName,
      }))}
      emptyMessage={
        roster.loading
          ? 'Loading...'
          : roster.error
            ? 'Learners could not be loaded.'
            : 'No matching learner is enrolled on this date.'
      }
    />
  );
}
