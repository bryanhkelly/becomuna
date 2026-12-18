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
