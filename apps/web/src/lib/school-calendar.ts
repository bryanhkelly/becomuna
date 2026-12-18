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

/** Calendar dates are shown as written, without a time zone shift. */
export function schoolDateLabel(startsOn: string, endsOn: string) {
  const format = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  const first = format.format(new Date(`${startsOn}T00:00:00Z`));
  if (startsOn === endsOn) return first;
  return `${first} – ${format.format(new Date(`${endsOn}T00:00:00Z`))}`;
}
