/** Home's greeting and date, in the person's language and time zone. */
export function homeGreeting(
  givenName: string | undefined,
  { locale, timeZone }: { locale?: string; timeZone?: string } = {},
  now = new Date(),
): { greeting: string; date: string } {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone,
    }).format(now),
  );
  const part = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
  return {
    greeting: `Good ${part}${givenName ? `, ${givenName}` : ''}.`,
    date: new Intl.DateTimeFormat(locale, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      timeZone,
    }).format(now),
  };
}
