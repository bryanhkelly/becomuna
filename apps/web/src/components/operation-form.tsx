import {
  ActionDialog,
  ActionFooter,
  Button,
  Grid,
  Stack,
  UnsavedChangesNotice,
} from '@becomuna/brentwood';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiRequestError } from '../lib/api-error.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useQueryEpoch } from '../lib/query.js';
import { useKeepDeviceDraft } from '../lib/device-draft.js';
import { readDeviceDraft } from '../lib/device-draft-storage.js';
import { MutationNotice } from './mutation-notice.js';
import { RecoveredDraftNotice } from './recovered-draft-notice.js';
import { OperationFieldControl } from './operation-field-control.js';
import { OperationReceipt } from './operation-receipt.js';
import { useUnsavedChangesRegistration } from '../lib/unsaved-changes.js';
import {
  initialOperationValues,
  useOperationDraft,
  type OperationField,
  type OperationValues,
} from '../lib/operation-draft.js';
export { formText } from '../lib/operation-draft.js';
export type {
  OperationField,
  OperationValues,
} from '../lib/operation-draft.js';

interface OperationFormProps<TName extends string, TResult> {
  fields: readonly OperationField<TName>[];
  submitLabel: string;
  onSubmit: (values: OperationValues<TName>) => Promise<TResult>;
  onSuccess?: ((result: TResult) => void | Promise<void>) | undefined;
  renderResult?: (result: TResult) => ReactNode;
  refresh?: readonly (() => Promise<void>)[];
  /** Explicitly identify a different command target or external draft. */
  draftKey?: string;
  /** Keeps these fields on the device until they are saved, so a closed tab
   * loses nothing. Never name a field that asks for something private. */
  recover?: { key: string | undefined; fields: readonly NoInfer<TName>[] };
  successLabel?: string;
  submitTone?: 'primary' | 'danger';
  /** Asks before sending, for a change that is hard to undo. Return undefined
   * when these values need no question. */
  confirm?: (
    values: Readonly<Record<string, unknown>>,
  ) => { title: string; description: ReactNode } | undefined;
  compact?: boolean;
  /** Where people usually go after this change succeeds. */
  nextActions?: (result: TResult) => readonly NextAction[];
  /** Shown above the fields, and can fill them, such as a list of templates. */
  before?: (form: OperationFormContents) => ReactNode;
  /** Shown under the fields and follows them, such as who will be told. */
  after?: (form: OperationFormContents) => ReactNode;
}

export interface OperationFormContents {
  values: Readonly<Record<string, unknown>>;
  update: (name: string, value: unknown) => void;
  pending: boolean;
}

export interface NextAction {
  href: string;
  label: string;
}

export function OperationForm<TName extends string = string, TResult = unknown>(
  props: OperationFormProps<TName, TResult>,
) {
  const epoch = useQueryEpoch();
  return (
    <OperationFormInstance
      key={`${epoch}:${props.draftKey ?? ''}`}
      {...props}
    />
  );
}

function OperationFormInstance<TName extends string, TResult>({
  fields,
  submitLabel,
  onSubmit,
  onSuccess,
  renderResult,
  refresh,
  successLabel = 'Changes saved.',
  submitTone = 'primary',
  confirm,
  compact = false,
  nextActions,
  recover,
  before,
  after,
}: OperationFormProps<TName, TResult>) {
  const formId = useId();
  const keep = (values: Readonly<Record<string, unknown>>) =>
    Object.fromEntries(
      (recover?.fields ?? []).flatMap((name) =>
        values[name] === undefined ? [] : [[name, values[name]]],
      ),
    );
  const base = JSON.stringify(keep(initialOperationValues(fields)));
  const [recovered] = useState(() =>
    readDeviceDraft<Record<string, unknown>>(recover?.key, base),
  );
  const [showRecovered, setShowRecovered] = useState(Boolean(recovered));
  const draft = useOperationDraft(
    fields,
    recovered ? keep(recovered) : undefined,
  );
  const mutation = useSdkMutation<TResult>();
  const { pending, accepted, result, error, refreshError } = mutation;
  const [owner] = useState(() => Symbol('operation-form'));
  const [question, setQuestion] = useState<{
    title: string;
    description: ReactNode;
  }>();
  // Accepted input is no longer at risk; failed or unsent edits still are.
  const dirty = !accepted && draft.edited;
  useUnsavedChangesRegistration(owner, dirty);
  const kept = keep(draft.values);
  useKeepDeviceDraft(
    owner,
    recover?.key,
    base,
    kept,
    !accepted && JSON.stringify(kept) !== base,
  );
  const serverFields =
    error instanceof ApiRequestError ? error.body?.details?.fields : undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!draft.validate()) return;
    const asked = confirm?.(draft.values);
    if (asked) setQuestion(asked);
    else await send();
  }

  async function send() {
    await mutation.execute(
      (idempotencyKey) =>
        onSubmit({ ...draft.values, idempotencyKey } as OperationValues<TName>),
      {
        onAccepted: (accepted) => {
          draft.saved();
          return onSuccess?.(accepted);
        },
        ...(refresh ? { refresh } : {}),
      },
    );
  }

  function update(name: string, value: unknown) {
    if (pending) return;
    draft.update(name, value);
    mutation.reset();
  }

  const form = (
    <form onSubmit={(event) => void submit(event)}>
      <Stack>
        {before?.({ values: draft.values, update, pending })}
        {fieldRows(fields).map((row) => (
          <Grid key={row[0]?.name} columns={compact || row[0]?.wide ? 1 : 2}>
            {row.map((field) => {
              const controlId = `${formId}-${field.name}`;
              const fieldError =
                draft.errors[field.name] ??
                serverFields?.[field.name]?.join(' ');
              return (
                <OperationFieldControl
                  key={field.name}
                  field={field}
                  id={controlId}
                  value={draft.values[field.name]}
                  error={fieldError}
                  disabled={pending}
                  onChange={(value) => update(field.name, value)}
                  values={draft.values}
                />
              );
            })}
          </Grid>
        ))}
        {after?.({ values: draft.values, update, pending })}
        {showRecovered && dirty ? (
          <RecoveredDraftNotice
            onStartOver={() => {
              if (pending) return;
              setShowRecovered(false);
              draft.restart();
              mutation.reset();
            }}
          />
        ) : dirty && !pending ? (
          <UnsavedChangesNotice />
        ) : null}
        <MutationNotice
          error={error}
          refreshError={refreshError}
          accepted={
            accepted ? (
              <>
                <strong>{successLabel}</strong>
                {renderResult && result !== undefined ? (
                  renderResult(result)
                ) : (
                  <OperationReceipt result={result} />
                )}
                <NextActions
                  actions={
                    nextActions && result !== undefined
                      ? nextActions(result)
                      : []
                  }
                />
              </>
            ) : undefined
          }
        />
        <ActionFooter layout="form">
          <Button
            type="submit"
            variant={submitTone === 'danger' ? 'destructive' : 'default'}
            disabled={pending}
            loading={pending}
          >
            {pending ? 'Saving...' : submitLabel}
          </Button>
        </ActionFooter>
      </Stack>
    </form>
  );
  if (!confirm) return form;
  return (
    <>
      {form}
      <ActionDialog
        open={Boolean(question)}
        title={question?.title ?? ''}
        description={question?.description ?? ''}
        confirmLabel={submitLabel}
        pending={pending}
        destructive={submitTone === 'danger'}
        onConfirm={() => {
          // The form shows the outcome, so the question goes first.
          setQuestion(undefined);
          void send();
        }}
        onClose={() => setQuestion(undefined)}
      />
    </>
  );
}

/** Wide fields stand alone; the fields between them share a grid. */
function fieldRows(fields: readonly OperationField[]): OperationField[][] {
  const rows: OperationField[][] = [];
  for (const field of fields) {
    const last = rows.at(-1);
    if (last && !field.wide && !last[0]?.wide) last.push(field);
    else rows.push([field]);
  }
  return rows;
}

function NextActions({ actions }: { actions: readonly NextAction[] }) {
  if (!actions.length) return null;
  return (
    <nav aria-label="Next steps" className="action-row">
      {actions.map((action) => (
        <Link key={action.href} to={action.href}>
          {action.label}
        </Link>
      ))}
    </nav>
  );
}
