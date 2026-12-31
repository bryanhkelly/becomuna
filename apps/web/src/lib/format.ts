export interface DateDisplayOptions {
  locale?: string;
  timeZone?: string;
  dateStyle?: Intl.DateTimeFormatOptions['dateStyle'];
  timeStyle?: Intl.DateTimeFormatOptions['timeStyle'];
  empty?: string;
}

/** The person's saved display choices; set once their preferences load. */
export interface DisplayPreferences {
  locale?: string;
  timeZone?: string;
  dateFormat?:
    'locale' | 'month-day-year' | 'day-month-year' | 'year-month-day';
  hourCycle?: 'locale' | '12' | '24';
}

let display: DisplayPreferences = {};

/** Applies the signed-in person's language and region choices to every formatter. */
export function setDisplayPreferences(next: DisplayPreferences) {
  display = { ...next };
}

function hourCycleOption(): Pick<Intl.DateTimeFormatOptions, 'hourCycle'> {
  return display.hourCycle === '12'
    ? { hourCycle: 'h12' }
    : display.hourCycle === '24'
      ? { hourCycle: 'h23' }
      : {};
}

/** A medium date in the chosen field order, such as 18 Dec 2026 or 2026 Dec 18. */
function orderedDate(
  date: Date,
  locale: string | undefined,
  timeZone?: string,
) {
  const parts = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone,
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  const [year, month, day] = [part('year'), part('month'), part('day')];
  return display.dateFormat === 'day-month-year'
    ? `${day} ${month} ${year}`
    : display.dateFormat === 'year-month-day'
      ? `${year} ${month} ${day}`
      : `${month} ${day}, ${year}`;
}

function customOrder(options: DateDisplayOptions) {
  return (
    display.dateFormat !== undefined &&
    display.dateFormat !== 'locale' &&
    (options.dateStyle ?? 'medium') === 'medium'
  );
}

function parsedDate(value: string | Date | null | undefined): Date | null {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  if (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    date.toISOString().slice(0, 10) !== value
  )
    return null;
  return date;
}

/** Date-only facts are civil dates, not UTC instants to shift into local time. */
export function formatDate(
  value: string | Date | null | undefined,
  options: DateDisplayOptions = {},
): string {
  const date = parsedDate(value);
  if (!date) return options.empty ?? 'Not scheduled';
  const civil = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const locale = options.locale ?? display.locale;
  const timeZone = civil ? 'UTC' : (options.timeZone ?? display.timeZone);
  try {
    if (customOrder(options)) return orderedDate(date, locale, timeZone);
    return new Intl.DateTimeFormat(locale, {
      dateStyle: options.dateStyle ?? 'medium',
      timeZone,
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** Instants use viewer locale and zone unless an authoritative site zone is supplied. */
export function formatDateTime(
  value: string | Date | null | undefined,
  options: DateDisplayOptions = {},
): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return formatDate(value, options);
  const date = parsedDate(value);
  if (!date) return options.empty ?? 'Not scheduled';
  const locale = options.locale ?? display.locale;
  const timeZone = options.timeZone ?? display.timeZone;
  try {
    if (customOrder(options)) {
      const time = new Intl.DateTimeFormat(locale, {
        timeStyle: options.timeStyle ?? 'short',
        timeZone,
        ...hourCycleOption(),
      }).format(date);
      return `${orderedDate(date, locale, timeZone)}, ${time}`;
    }
    return new Intl.DateTimeFormat(locale, {
      dateStyle: options.dateStyle ?? 'medium',
      timeStyle: options.timeStyle ?? 'short',
      timeZone,
      ...hourCycleOption(),
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** The time of day alone, for records already listed under their date. */
export function formatTime(
  value: string | Date | null | undefined,
  options: DateDisplayOptions = {},
): string {
  const date = parsedDate(value);
  if (!date) return options.empty ?? 'Not scheduled';
  return new Intl.DateTimeFormat(options.locale ?? display.locale, {
    timeStyle: options.timeStyle ?? 'short',
    timeZone: options.timeZone ?? display.timeZone,
    ...hourCycleOption(),
  }).format(date);
}

/** A stored clock time such as "18:00", in the reader's own style. */
export function formatClockTime(value: string): string {
  return formatTime(`2000-01-01T${value.slice(0, 5)}:00Z`, { timeZone: 'UTC' });
}

/** A start and end; the date is said once when both fall on the same day. */
export function formatDateTimeRange(
  start: string | null | undefined,
  end: string | null | undefined,
): string {
  const from = formatDateTime(start);
  const last = parsedDate(end);
  if (!parsedDate(start) || !last) return from;
  if (formatDate(start) !== formatDate(end))
    return `${from} to ${formatDateTime(end)}`;
  const time = new Intl.DateTimeFormat(display.locale, {
    timeStyle: 'short',
    timeZone: display.timeZone,
    ...hourCycleOption(),
  }).format(last);
  return `${from} to ${time}`;
}

/** The person's chosen time zone, or this device's when they have not chosen one. */
export function viewerTimeZone(): string {
  return display.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function formatPrompt(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return 'This prompt could not be displayed.';
  }
}

/** A stored code such as `community_learning` in reading form. */
export function codeLabel(code: string): string {
  return code.charAt(0).toUpperCase() + code.slice(1).replaceAll('_', ' ');
}
