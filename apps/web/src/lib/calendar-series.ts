export const calendarRanges = ['upcoming', 'all'] as const;
export type CalendarRange = (typeof calendarRanges)[number];

const dayMs = 24 * 60 * 60 * 1000;

/** Upcoming covers the next 92 days; past and upcoming adds the previous 92. */
export function workspaceCalendarRange(range: CalendarRange, now = Date.now()) {
  const minute = Math.floor(now / 60_000) * 60_000;
  return {
    startsAt: new Date(
      range === 'all' ? minute - 92 * dayMs : minute,
    ).toISOString(),
    endsAt: new Date(minute + 92 * dayMs).toISOString(),
  };
}

const frequencyUnit = {
  daily: ['day', 'days'],
  weekly: ['week', 'weeks'],
  monthly: ['month', 'months'],
} as const;

export function seriesLabel(
  series: {
    frequency: 'daily' | 'weekly' | 'monthly';
    interval: number;
    count: number;
    sequence: number;
  },
  noun = 'appointment',
) {
  const [one, many] = frequencyUnit[series.frequency];
  const every =
    series.interval === 1 ? `Every ${one}` : `Every ${series.interval} ${many}`;
  return `${every}, ${noun} ${series.sequence} of ${series.count}`;
}
