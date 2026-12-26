/** What a family wrote in a health update, however the details were recorded. */
export function healthSummary(details: unknown): string {
  if (!details || typeof details !== 'object') return 'No details recorded';
  const text = Object.entries(details)
    .map(([key, value]) => {
      const shown = typeof value === 'string' ? value : JSON.stringify(value);
      return key === 'summary' ? shown : `${key}: ${shown}`;
    })
    .join('; ');
  return text || 'No details recorded';
}

/** The person's own calendar date, not the UTC one. */
export function localDateKey(now: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
