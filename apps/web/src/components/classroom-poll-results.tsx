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
    <ul className="workspace-list" aria-label="Poll results">
      {results.map((result) => (
        <li key={result.option}>
          <span>
            {result.option}: {result.count}
          </span>
          <meter min={0} max={pollTotal} value={result.count} />
        </li>
      ))}
    </ul>
  );
}