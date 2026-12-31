import { Button, Inline, Notice } from '@becomuna/brentwood';

/** Says that a form was filled in again from what this device kept. */
export function RecoveredDraftNotice({
  onStartOver,
}: {
  onStartOver: () => void;
}) {
  return (
    <Notice tone="info">
      <Inline>
        <span>
          We brought back what you wrote here earlier. It is kept only on this
          device, for one day at most, until you save it or sign out.
        </span>
        <Button type="button" size="sm" variant="outline" onClick={onStartOver}>
          Start over
        </Button>
      </Inline>
    </Notice>
  );
}
