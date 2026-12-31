import { Button, ProductIcon } from '@becomuna/brentwood';
import { useRecordFavorite } from '../lib/record-shortcuts.js';
import type { RecentRecord } from '../lib/recent-destinations.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

/** Marks the record being read as a favorite. It shows only once the API has
 * named the record for this person, so it never offers what they cannot open. */
export function FavoriteButton({
  record,
}: {
  record: RecentRecord | undefined;
}) {
  const { favorite, set, refresh } = useRecordFavorite(record);
  const command = useSdkMutation<unknown>(`${record?.kind}:${record?.id}`);
  if (favorite === undefined) return null;
  return (
    <Button
      type="button"
      variant="outline"
      aria-pressed={favorite}
      disabled={command.pending}
      onClick={() =>
        void command.execute(() => set(!favorite), {
          intent: String(!favorite),
          refresh: [refresh],
        })
      }
    >
      <ProductIcon name={favorite ? 'favorited' : 'favorite'} />
      {command.error ? 'Not saved. Try again' : 'Favorite'}
    </Button>
  );
}
