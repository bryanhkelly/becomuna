export function ClassroomPollResults({
  results,
  total,
  presentation = false,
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
    <ul
      className="workspace-list"
      aria-label="Poll results"
      style={
        presentation
          ? { fontSize: 'clamp(1.1rem, 2.5vw, 1.75rem)' }
          : undefined
      }
    >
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