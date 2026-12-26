import { Button, Input, QueryState, Stack } from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import type { OperationField } from '../lib/operation-draft.js';
import { formText } from './operation-form.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

/** One command on a listed record, with its own pending, refusal and refresh state. */
export function RecordAction({
  label,
  accepted,
  secondary = false,
  refresh,
  run,
}: {
  label: string;
  accepted: string;
  secondary?: boolean;
  refresh: readonly (() => Promise<void>)[];
  run: () => Promise<unknown>;
}) {
  const mutation = useSdkMutation<unknown>();
  return (
    <>
      <Button
        {...(secondary ? { variant: 'secondary' as const } : {})}
        disabled={mutation.pending || mutation.accepted}
        onClick={() => void mutation.execute(run, { refresh })}
      >
        {label}
      </Button>
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
        {...(mutation.accepted ? { accepted } : {})}
      />
    </>
  );
}

/** A date an operation form sends as `YYYY-MM-DD`. */
export function dateField<TName extends string>(
  name: TName,
  label: string,
  required = false,
): OperationField<TName> {
  return {
    name,
    label,
    required,
    renderControl: ({ id, value, onChange, disabled }) => (
      <Input
        id={id}
        type="date"
        required={required}
        disabled={disabled}
        value={formText(value)}
        onChange={(event) => onChange(event.target.value)}
      />
    ),
  };
}

/** Records with honest loading, failure and empty states. */
export function RecordList<T>({
  query,
  items,
  empty,
  children,
}: {
  query: { loading: boolean; error: unknown; refetch: () => Promise<void> };
  items: readonly T[] | undefined;
  empty: string;
  children: (item: T) => ReactNode;
}) {
  return (
    <QueryState
      loading={query.loading ? 'Loading records.' : undefined}
      error={query.error ? 'These records could not be loaded.' : undefined}
      onRetry={() => void query.refetch()}
    >
      {items?.length ? (
        <Stack>{items.map((item) => children(item))}</Stack>
      ) : (
        <p>{empty}</p>
      )}
    </QueryState>
  );
}
