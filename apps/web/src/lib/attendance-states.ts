import type { paths } from '@becomuna/sdk';

export type AttendanceState =
  paths['/api/v1/daily-attendance']['post']['requestBody']['content']['application/json']['state'];

export const attendanceStates: readonly {
  value: AttendanceState;
  label: string;
}[] = [
  { value: 'present', label: 'Present' },
  { value: 'late', label: 'Late' },
  { value: 'partial', label: 'Partial' },
  { value: 'absent', label: 'Absent' },
  { value: 'excused', label: 'Excused' },
];

/** The word for a stored state, or the stored value when it is a new one. */
export function attendanceStateLabel(value: string) {
  return (
    attendanceStates.find((state) => state.value === value)?.label ?? value
  );
}

/** A day as people read it: the state, whether it was excused, the code. */
export function attendanceDayLabel(day: {
  state: string;
  excused: boolean | null;
  code: string | null;
  codeName: string | null;
}) {
  return [
    attendanceStateLabel(day.state),
    day.excused === null ? '' : day.excused ? 'excused' : 'unexcused',
    day.code ? `${day.code} · ${day.codeName ?? ''}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

/** A learner is marked here only where a room arrival shows it. */
export function requiresEvidence(state: AttendanceState) {
  return state === 'present' || state === 'late' || state === 'partial';
}
