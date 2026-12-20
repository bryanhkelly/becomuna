import { ActionDialog, Button } from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

export interface CommandSpec {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  destructive?: boolean;
  /** Shown after the server accepts the command. */
  accepted: string;
  /** Receives the attempt's idempotency key, kept until acceptance. */
  run: (idempotencyKey: string) => Promise<unknown>;
  refresh?: readonly (() => Promise<void>)[];
  /** Facts or consequences shown inside the confirmation. */
  children?: ReactNode;
}

/**
 * Explicit confirmation before a state-changing command, as Brentwood's
 * guided decisions do: nothing is recorded until the person confirms, and
 * the outcome is read back from the server.
 */
export function useCommandConfirmation() {
  const mutation = useSdkMutation<unknown>();
  const [spec, setSpec] = useState<CommandSpec>();
  const [done, setDone] = useState<string>();
  async function confirm() {
    if (!spec) return;
    const accepted = await mutation.execute(spec.run, {
      ...(spec.refresh ? { refresh: spec.refresh } : {}),
    });
    if (accepted !== undefined) {
      setDone(spec.accepted);
      setSpec(undefined);
    }
  }
  const element = (
    <>
      <ActionDialog
        open={Boolean(spec)}
        title={spec?.title ?? ''}
        description={spec?.description ?? ''}
        confirmLabel={spec?.confirmLabel ?? 'Confirm'}
        pending={mutation.pending}
        {...(spec?.pendingLabel ? { pendingLabel: spec.pendingLabel } : {})}
        {...(spec?.destructive ? { destructive: true } : {})}
        onConfirm={() => void confirm()}
        onClose={() => {
          if (!mutation.pending) setSpec(undefined);
        }}
      >
        {spec?.children}
        {spec ? (
          <MutationNotice error={mutation.error} refreshError={undefined} />
        ) : null}
      </ActionDialog>
      {!spec ? (
        <MutationNotice
          error={undefined}
          refreshError={mutation.refreshError}
          accepted={mutation.accepted && !mutation.pending ? done : undefined}
        />
      ) : null}
    </>
  );
  return {
    pending: mutation.pending,
    open: (next: CommandSpec) => {
      mutation.reset();
      setDone(undefined);
      setSpec(next);
    },
    element,
  };
}

/** One button that opens its own confirmation. */
export function ConfirmedCommand({
  label,
  variant = 'secondary',
  disabled = false,
  spec,
}: {
  label: string;
  variant?: 'default' | 'secondary';
  disabled?: boolean;
  spec: CommandSpec;
}) {
  const command = useCommandConfirmation();
  return (
    <>
      <Button
        type="button"
        variant={variant}
        disabled={disabled || command.pending}
        onClick={() => command.open(spec)}
      >
        {label}
      </Button>
      {command.element}
    </>
  );
}
