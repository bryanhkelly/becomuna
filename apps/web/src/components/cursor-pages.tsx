import { Button, Inline } from '@becomuna/brentwood';
import { useState } from 'react';

/** Which page of a cursor collection is open. */
export function useCursorPages() {
  const [cursors, setCursors] = useState<string[]>([]);
  return {
    cursor: cursors.at(-1) ?? null,
    page: cursors.length + 1,
    first: () => setCursors([]),
    previous: () => setCursors((history) => history.slice(0, -1)),
    next: (cursor: string) => setCursors((history) => [...history, cursor]),
  };
}

/** Previous and next, shown only when there is more than one page. */
export function CursorPages({
  pages,
  nextCursor,
  loading,
}: {
  pages: ReturnType<typeof useCursorPages>;
  nextCursor: string | null | undefined;
  loading: boolean;
}) {
  if (pages.page === 1 && !nextCursor) return null;
  return (
    <Inline>
      <Button
        type="button"
        variant="secondary"
        disabled={loading || pages.page === 1}
        onClick={pages.previous}
      >
        Previous page
      </Button>
      <span>Page {pages.page}</span>
      <Button
        type="button"
        variant="secondary"
        disabled={loading || !nextCursor}
        onClick={() => {
          if (nextCursor) pages.next(nextCursor);
        }}
      >
        Next page
      </Button>
    </Inline>
  );
}
