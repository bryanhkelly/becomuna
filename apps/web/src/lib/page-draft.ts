import { useState } from 'react';
import { ApiRequestError } from './api-error.js';
import {
  validateOperationValues,
  type OperationField,
} from './operation-draft.js';
import { useQueryEpoch } from './query.js';
import { useUnsavedChangesRegistration } from './unsaved-changes.js';

/**
 * Route-owned draft for a Brentwood page form, with the same lifecycle the
 * former `OperationForm` gave it: the draft starts over when the query epoch
 * or `draftKey` changes, field rules come from `OperationField` descriptors,
 * and unsent or failed edits are registered with the unsaved-changes guard.
 */
export function usePageDraft<T extends Record<string, string>>(
  initial: T,
  fields: readonly OperationField[],
  options: { accepted: boolean; error: unknown; draftKey?: string },
) {
  const epoch = useQueryEpoch();
  const identity = `${epoch}:${options.draftKey ?? ''}`;
  const [state, setState] = useState<{
    identity: string;
    values: T;
    errors: Record<string, string>;
  }>({ identity, values: initial, errors: {} });
  const current =
    state.identity === identity
      ? state
      : { identity, values: initial, errors: {} };
  const changed = Object.keys(initial).some(
    (name) => !Object.is(initial[name], current.values[name]),
  );
  // Accepted input is no longer at risk; failed or unsent edits still are.
  const dirty = !options.accepted && changed;
  const [owner] = useState(() => Symbol('page-draft'));
  useUnsavedChangesRegistration(owner, dirty);
  const serverFields =
    options.error instanceof ApiRequestError
      ? options.error.body?.details?.fields
      : undefined;
  const errors: Partial<Record<keyof T, string>> = {};
  for (const name of Object.keys(initial) as (keyof T & string)[]) {
    const message = current.errors[name] ?? serverFields?.[name]?.join(' ');
    if (message) errors[name] = message;
  }
  return {
    values: current.values,
    errors,
    dirty,
    update(values: T) {
      setState({ identity, values, errors: {} });
    },
    /** Apply the field rules; false keeps the command from being sent. */
    validate(): boolean {
      const invalid = validateOperationValues(fields, current.values);
      setState({ ...current, errors: invalid });
      return Object.keys(invalid).length === 0;
    },
  };
}
