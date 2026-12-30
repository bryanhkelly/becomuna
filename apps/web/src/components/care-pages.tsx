import { Button, Inline } from '@becomuna/brentwood';

/** Steps through a list that is read one page at a time. */
export function CarePages({
  offset,
  size,
  total,
  onChange,
}: {
  offset: number;
  size: number;
  total: number;
  onChange: (offset: number) => void;
}) {
  if (total <= size && offset === 0) return null;
  return (
    <Inline>
      <Button
        type="button"
        variant="outline"
        disabled={offset === 0}
        onClick={() => onChange(Math.max(0, offset - size))}
      >
        Previous
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={offset + size >= total}
        onClick={() => onChange(offset + size)}
      >
        Next
      </Button>
      <span>
        {`${Math.min(offset + 1, total)} to ${Math.min(offset + size, total)} of ${total}`}
      </span>
    </Inline>
  );
}
