export interface DateDisplayOptions {
  locale?: string;
  timeZone?: string;
  dateStyle?: Intl.DateTimeFormatOptions['dateStyle'];
  timeStyle?: Intl.DateTimeFormatOptions['timeStyle'];
  empty?: string;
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
  try {
    return new Intl.DateTimeFormat(options.locale, {
      dateStyle: options.dateStyle ?? 'medium',
      timeZone: civil ? 'UTC' : options.timeZone,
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
  try {
    return new Intl.DateTimeFormat(options.locale, {
      dateStyle: options.dateStyle ?? 'medium',
      timeStyle: options.timeStyle ?? 'short',
      timeZone: options.timeZone,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function formatMonth(value: Date, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
  }).format(value);
}

export function viewerTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function formatPrompt(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return 'This prompt could not be displayed.';
  }
}
