import { Button, Notice, Panel } from '@becomuna/brentwood';

export interface ClassroomRunControlsProps {
  hasRun: boolean;
  running: boolean;
  pending?: string | undefined;
  retryOpen: boolean;
  retryFinish: boolean;
  openBlocked?: boolean;
  openBlockedReason?: string | undefined;
  onOpen: () => void;
  onFinish: () => void;
}

export function ClassroomRunControls({
  hasRun,
  running,
  pending,
  retryOpen,
  retryFinish,
  openBlocked,
  openBlockedReason,
  onOpen,
  onFinish,
}: ClassroomRunControlsProps) {
  return (
    <Panel
      title="Run control"
      description="Every action requires an API receipt and can be safely refreshed."
      actions={
        <div className="action-row">
          <Button
            type="button"
            onClick={() => onOpen()}
            loading={pending === 'open'}
            disabled={hasRun || Boolean(pending) || openBlocked}
          >
            {retryOpen ? 'Retry open run' : 'Open run'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onFinish()}
            loading={pending === 'finish'}
            disabled={!running || Boolean(pending)}
          >
            {retryFinish ? 'Retry finish run' : 'Finish run'}
          </Button>
        </div>
      }
    >
      <p>Actual room or device placement is not inferred from a reservation.</p>
      {openBlocked && openBlockedReason ? (
        <Notice tone="attention">{openBlockedReason}</Notice>
      ) : null}
    </Panel>
  );
}
