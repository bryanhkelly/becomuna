import type { PublicEventRow } from './repository.js';

type SchedulePage = { id: string; intent: string };
type PublicItem = { id: string; kind: string; title: string; summary?: string };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

/** Project only the canonical public event query's scheduled records. A
 * deployment's enrollment dates are not class meetings and are never
 * substituted. Preserve authored content; a generated identity may not
 * replace an authored item. Dates use the reference renderer's seconds-level
 * ISO instant contract. The caller must resolve the published website first.
 */
export function projectHostSchedule(
  pages: readonly SchedulePage[],
  authoredItems: readonly PublicItem[],
  events: readonly PublicEventRow[],
) {
  const items = [...authoredItems];
  const schedulePages = pages.filter((page) => page.intent === 'schedule');
  if (!schedulePages.length) return { items, schedules: [] };
  const used = new Set(items.map((item) => item.id));
  const rows = events
    .filter(
      (event) => event.event_state === 'scheduled' && uuid.test(event.event_id),
    )
    .filter(
      (event) =>
        Number.isFinite(event.starts_at.getTime()) &&
        Number.isFinite(event.ends_at.getTime()) &&
        event.ends_at.getTime() > event.starts_at.getTime() &&
        !!event.title.trim(),
    )
    .slice()
    .sort(
      (a, b) =>
        a.starts_at.getTime() - b.starts_at.getTime() ||
        a.event_id.localeCompare(b.event_id),
    );
  const sessions: {
    id: string;
    item: string;
    start: string;
    end: string;
    timezone: string;
  }[] = [];
  for (const event of rows) {
    if (items.length >= 4096 || sessions.length >= 48) break;
    const id = 'event-' + event.event_id;
    if (used.has(id)) continue;
    const start = event.starts_at.toISOString().replace(/\.\d{3}Z$/, 'Z');
    const end = event.ends_at.toISOString().replace(/\.\d{3}Z$/, 'Z');
    if (Date.parse(end) <= Date.parse(start)) continue;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: event.timezone });
    } catch {
      continue;
    }
    used.add(id);
    items.push({
      id,
      kind: 'event',
      title: event.title,
      ...(event.description ? { summary: event.description } : {}),
    });
    sessions.push({ id, item: id, start, end, timezone: event.timezone });
  }
  return {
    items,
    schedules: schedulePages.map((page) => ({ pageId: page.id, sessions })),
  };
}
