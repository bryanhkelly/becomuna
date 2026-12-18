const dayMs = 24 * 60 * 60 * 1000;

function isoDay(value: number) {
  return new Date(value).toISOString().slice(0, 10);
}

/** From a year back to 400 days ahead, inside the 800-day read limit. */
export function schoolCalendarRange(now = Date.now()) {
  return { from: isoDay(now - 365 * dayMs), to: isoDay(now + 400 * dayMs) };
}

export function schoolPeriodLabel(
  kind: 'year' | 'term' | 'grading_period' | 'closure',
) {
  if (kind === 'year') return 'Academic year';
  if (kind === 'term') return 'Term';
  if (kind === 'grading_period') return 'Grading period';
  return 'No classes';
}

export function closureKindLabel(kind: string | null) {
  if (kind === 'holiday') return 'Holiday';
  if (kind === 'weather') return 'Weather or emergency';
  if (kind === 'staff_day') return 'Staff day';
  return 'No classes';
}
