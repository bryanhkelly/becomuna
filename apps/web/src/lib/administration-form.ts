import type { AdministrationFormState } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { ApiRequestError } from './api-error.js';
import { commandState } from './page-state.js';
import { useQueryEpoch } from './query.js';
import { useUnsavedChangesRegistration } from './unsaved-changes.js';
import { useSdkMutation } from './use-sdk-mutation.js';

type Errors<D> = Partial<Record<keyof D & string, string>>;

interface AdministrationFormOptions<D, R> {
  initial: D;
  /** The draft is replaced by `initial` when this changes (and on a new query epoch). */
  draftKey?: string;
  /** Stable command target when readback changes the draft’s saved values. */
  commandScope?: string;
  validate: (draft: D) => Errors<D>;
  /** Confirmation for the accepted command. */
  accepted?: string;
  submit: (draft: D, idempotencyKey: string) => Promise<R>;
  onAccepted?: (result: R) => void | Promise<void>;
  refresh?: readonly (() => Promise<void>)[];
}

function changed<D>(initial: D, draft: D) {
  return JSON.stringify(initial) !== JSON.stringify(draft);
}

/** Server field messages from a rejected command, keyed by field. */
function serverFields(error: unknown): Record<string, string> {
  if (!(error instanceof ApiRequestError)) return {};
  const fields = error.body?.details?.fields;
  if (!fields || typeof fields !== 'object') return {};
  const messages: Record<string, string> = {};
  for (const [name, value] of Object.entries(
    fields as Record<string, unknown>,
  )) {
    const text = (Array.isArray(value) ? value : [value])
      .filter((item): item is string => typeof item === 'string')
      .join(' ');
    if (text) messages[name] = text;
  }
  return messages;
}

/**
 * One command form's draft, validation, unsaved-changes registration and
 * mutation lifecycle, in the shape Brentwood administration pages take.
 * Mirrors `OperationForm`: one idempotency key per logical draft, the draft
 * resets when its key or the query epoch changes, and edits clear feedback.
 */
export function useAdministrationForm<D, R = unknown>({
  initial,
  draftKey = '',
  commandScope = draftKey,
  validate,
  accepted = 'Changes saved.',
  submit,
  onAccepted,
  refresh,
}: AdministrationFormOptions<D, R>): AdministrationFormState<D> & {
  acceptedResult: R | undefined;
} {
  const epoch = useQueryEpoch();
  const identity = `${epoch}:${draftKey}`;
  const base = JSON.stringify(initial);
  const [draftState, setDraftState] = useState({
    identity,
    base,
    draft: initial,
  });
  // A new key, or new starting values under an untouched draft, restarts the
  // draft. Starting values often arrive after the first render, when the key
  // alone may not change (a profile that has never been revised).
  const restart =
    draftState.identity !== identity ||
    (draftState.base !== base &&
      JSON.stringify(draftState.draft) === draftState.base);
  const draft = restart ? initial : draftState.draft;
  if (restart) setDraftState({ identity, base, draft });
  const mutation = useSdkMutation<R>(commandScope);
  const [owner] = useState(() => Symbol('administration-form'));
  const dirty = !mutation.accepted && changed(initial, draft);
  useUnsavedChangesRegistration(owner, dirty);
  const command = commandState(mutation, accepted);
  // Messages for fields this form shows go beside them; any others stay in the notice.
  const fields = serverFields(mutation.error);
  const shown = new Set(
    initial && typeof initial === 'object' ? Object.keys(initial) : [],
  );
  const serverErrors: Errors<D> = {};
  const unplaced: string[] = [];
  for (const [name, message] of Object.entries(fields)) {
    if (shown.has(name)) serverErrors[name as keyof D & string] = message;
    else unplaced.push(message);
  }
  const fieldMessages = unplaced.join(' ');
  return {
    draft,
    acceptedResult: mutation.result,
    onDraftChange: (next) => {
      if (mutation.pending) return;
      setDraftState({ identity, base, draft: next });
      mutation.reset();
    },
    errors: validate(draft),
    serverErrors,
    dirty,
    command:
      command.kind === 'failed' && fieldMessages
        ? { kind: 'failed', detail: `${command.detail} ${fieldMessages}` }
        : command,
    onSubmit: () =>
      void mutation.execute((idempotencyKey) => submit(draft, idempotencyKey), {
        onAccepted,
        intent: JSON.stringify(draft),
        ...(refresh ? { refresh } : {}),
      }),
  };
}

/** The `OperationForm` messages for a required value and an unavailable choice. */
export function requiredError(value: unknown): string | undefined {
  return value == null ||
    (typeof value === 'string' && value === '') ||
    (Array.isArray(value) && !value.length)
    ? 'This field is required.'
    : undefined;
}

export function choiceError(
  value: string,
  options: readonly { value: string }[],
  required = false,
): string | undefined {
  if (required && !value) return 'This field is required.';
  return value && !options.some((option) => option.value === value)
    ? 'Select an available option.'
    : undefined;
}

/** Drops undefined messages so an empty result means a valid draft. */
export function formErrors<D>(
  errors: Record<keyof D & string, string | undefined>,
): Errors<D> {
  return Object.fromEntries(
    Object.entries(errors).filter(([, message]) => message !== undefined),
  ) as Errors<D>;
}
