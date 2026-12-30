import type { paths } from '@becomuna/sdk';
import { attendanceStates, type AttendanceState } from './attendance-states.js';

type Codes = paths['/api/v1/school-office/attendance-codes'];
export type AttendanceCode =
  Codes['get']['responses'][200]['content']['application/json']['items'][number];
export type NewAttendanceCode =
  Codes['post']['requestBody']['content']['application/json'];

/** What a code can stand for, as one choice for the person adding it. */
export const codeMeanings: readonly {
  value: string;
  label: string;
  state: NewAttendanceCode['state'];
  excused: boolean;
}[] = [
  { value: 'absent', label: 'Absent', state: 'absent', excused: false },
  {
    value: 'excused',
    label: 'Absent, excused',
    state: 'excused',
    excused: true,
  },
  { value: 'late', label: 'Late', state: 'late', excused: false },
  {
    value: 'late-excused',
    label: 'Late, excused',
    state: 'late',
    excused: true,
  },
  {
    value: 'partial',
    label: 'Left early or partial day',
    state: 'partial',
    excused: false,
  },
  {
    value: 'partial-excused',
    label: 'Left early or partial day, excused',
    state: 'partial',
    excused: true,
  },
];

export const codeMeaning = (code: AttendanceCode) =>
  codeMeanings.find(
    (meaning) =>
      meaning.state === code.state && meaning.excused === code.excused,
  )?.label ?? code.state;

export const codeLabel = (code: { code: string; name: string }) =>
  `${code.code} · ${code.name}`;

export type AttendanceChoice = {
  value: string;
  label: string;
  state: AttendanceState;
  codeId?: string;
};

/** Everything a day can be marked as: the states, then the school's codes. */
export function attendanceChoices(
  codes: readonly AttendanceCode[],
): AttendanceChoice[] {
  return [
    ...attendanceStates.map((state) => ({ ...state, state: state.value })),
    ...codes.map((code) => ({
      value: code.codeId,
      label: codeLabel(code),
      state: code.state,
      codeId: code.codeId,
    })),
  ];
}
