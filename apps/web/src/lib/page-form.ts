import { useState } from 'react';
import { ApiRequestError } from './api-error.js';
import {
  initialOperationValues,
  operationDraftEdited,
  validateOperationValues,
  type OperationField,
} from './operation-draft.js';
import { useQueryEpoch } from './query.js';
import { useUnsavedChangesRegistration } from './unsaved-changes.js';

interface FormMutation {
  pending: boolean;
  accepted: boolean;
  error: unknown;
  reset: () => void;
}

function opened(key: string, fields: readonly OperationField[]) {
  const values = initialOperationValues(fields);
  return { key, values, baseline: values, errors: {} };
}

/**
 * The draft, validation and unsaved-change registration `OperationForm` owns,
 * for a Brentwood page form whose fields the page renders. The draft restarts
 * when the query epoch or `draftKey` changes, as an `OperationForm` remounts.
 */
export function usePageForm<TName extends string>(
  fields: readonly OperationField<TName>[],
  mutation: FormMutation,
  draftKey = '',
) {
  const epoch = useQueryEpoch();
  const key = `${epoch}:${draftKey}`;
  const [state, setState] = useState<{
    key: string;
    values: Record<string, unknown>;
    baseline: Record<string, unknown>;
    errors: Record<string, string>;
  }>(() => opened(key, fields));
  let current = state;
  if (state.key !== key) {
    current = opened(key, fields);
    setState(current);
  } else if (mutation.accepted && state.baseline !== state.values) {
    // The values on screen were accepted; later edits count from them.
    current = { ...state, baseline: state.values };
    setState(current);
  }
  const [owner] = useState(() => Symbol('page-form'));
  // Accepted input is no longer at risk; failed or unsent edits still are.
  const dirty =
    !mutation.accepted &&
    operationDraftEdited(fields, current.values, current.baseline);
  useUnsavedChangesRegistration(owner, dirty);
  const serverFields =
    mutation.error instanceof ApiRequestError
      ? mutation.error.body?.details?.fields
      : undefined;
  const errors: Partial<Record<TName, string>> = {};
  for (const field of fields) {
    const message =
      current.errors[field.name] ?? serverFields?.[field.name]?.join(' ');
    if (message) errors[field.name] = message;
  }

  return {
    values: current.values as Readonly<Record<TName, unknown>>,
    errors,
    dirty,
    update(patch: Partial<Record<TName, unknown>>) {
      if (mutation.pending) return;
      setState((previous) => ({
        ...previous,
        values: { ...previous.values, ...patch },
        errors: {},
      }));
      mutation.reset();
    },
    /** Field checks before a command is sent; false shows the errors. */
    validate() {
      const invalid = validateOperationValues(fields, current.values);
      setState((previous) => ({ ...previous, errors: invalid }));
      return Object.keys(invalid).length === 0;
    },
  };
}
