import { ReportChart } from '@becomuna/brentwood';

/** Public-safe aggregate counts per choice; no individual responses. */
export function ClassroomPollResults({
  results,
  total,
}: {
  results: { option: string; count: number }[];
  total?: number;
  presentation?: boolean;
}) {
  if (!results.length) return null;
  const pollTotal =
    total ??
    Math.max(
      1,
      results.reduce((sum, item) => sum + item.count, 0),
    );
  return (
    <ReportChart
      compact
      spec={{
        kind: 'comparison',
        orientation: 'horizontal',
        title: 'Poll results',
        description:
          'Responses for each choice. Individual answers are not shown.',
        valueLabel: 'Responses',
        format: 'count',
        axisMax: pollTotal,
        points: results.map((result, index) => ({
          id: `choice-${index}`,
          label: result.option,
          value: result.count,
        })),
      }}
    />
  );
}
