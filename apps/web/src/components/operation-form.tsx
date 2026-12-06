import {
  ActionFooter,
  Button,
  Checkbox,
  Field,
  Input,
  Select,
  Textarea,
  WorkspaceNotice,
} from '@becomuna/brentwood';
import {
  useId,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ApiRequestError } from '../lib/api-error.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useQueryEpoch } from '../lib/query.js';
import { MutationNotice } from './mutation-notice.js';

export interface OperationField<TName extends string = string> {
  name: TName;
  label: string;
  description?: string;
  required?: boolean;
  type?:
    'text' | 'number' | 'datetime-local' | 'textarea' | 'checkbox' | 'select';
  options?: readonly { value: string; label: string }[];
  placeholder?: string;
  initialValue?: string | number | boolean;
  validate?: (
    value: unknown,
    values: Readonly<Record<string, unknown>>,
  ) => string | undefined;
  renderControl?: (props: {
    id: string;
    value: unknown;
    onChange: (value: unknown) => void;
    disabled: boolean;
  }) => ReactElement<{ id?: string; required?: boolean }>;
}

export function formText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : '';
}

export type OperationValues<TName extends string = string> = Record<
  TName,
  unknown
> &
  Record<string, unknown> & { idempotencyKey: string };

interface OperationFormProps<TName extends string, TResult> {
  fields: readonly OperationField<TName>[];
  submitLabel: string;
  onSubmit: (values: OperationValues<TName>) => Promise<TResult>;
  onSuccess?: ((result: TResult) => void | Promise<void>) | undefined;
  renderResult?: (result: TResult) => ReactNode;
  refresh?: readonly (() => Promise<void>)[];
  /** Explicitly identify a different command target or external draft. */
  draftKey?: string;
  successLabel?: string;
  submitTone?: 'primary' | 'danger';
  compact?: boolean;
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
  successLabel = 'Command applied.',
  submitTone = 'primary',
  compact = false,
}: OperationFormProps<TName, TResult>) {
  const formId = useId();
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(
      fields.map((field) => [
        field.name,
        field.initialValue ?? (field.type === 'checkbox' ? false : ''),
      ]),
    ),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const mutation = useSdkMutation<TResult>();
  const { pending, accepted, result, error, refreshError } = mutation;
  const serverFields =
    error instanceof ApiRequestError ? error.body?.details?.fields : undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const invalid: Record<string, string> = {};
    for (const field of fields) {
      const value = values[field.name];
      const message = field.validate?.(value, values);
      if (message) invalid[field.name] = message;
      else if (
        field.type === 'select' &&
        field.options &&
        value &&
        !field.options.some((option) => option.value === value)
      )
        invalid[field.name] = 'Select an available option.';
    }
    setFieldErrors(invalid);
    if (Object.keys(invalid).length) return;
    await mutation.execute(
      (idempotencyKey) =>
        onSubmit({ ...values, idempotencyKey } as OperationValues<TName>),
      { onAccepted: onSuccess, ...(refresh ? { refresh } : {}) },
    );
  }

  function update(name: string, value: unknown) {
    if (pending) return;
    setValues((current) => ({ ...current, [name]: value }));
    setFieldErrors({});
    mutation.reset();
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="operation-form"
      data-compact={compact ? 'true' : undefined}
    >
      <div className="form-grid">
        {fields.map((field) => {
          const controlId = `${formId}-${field.name}`;
          const value = values[field.name];
          const fieldError =
            fieldErrors[field.name] ?? serverFields?.[field.name]?.join(' ');
          return (
            <Field
              key={field.name}
              label={field.label}
              {...(fieldError ? { error: fieldError } : {})}
              {...(field.description ? { description: field.description } : {})}
              {...(field.required ? { required: true } : {})}
            >
              {field.renderControl ? (
                field.renderControl({
                  id: controlId,
                  value,
                  onChange: (next) => update(field.name, next),
                  disabled: pending,
                })
              ) : field.type === 'textarea' ? (
                <Textarea
                  id={controlId}
                  required={field.required}
                  disabled={pending}
                  value={formText(value)}
                  onChange={(event) => update(field.name, event.target.value)}
                />
              ) : field.type === 'select' ? (
                <Select
                  id={controlId}
                  required={field.required}
                  disabled={pending}
                  value={formText(value)}
                  onChange={(event) => update(field.name, event.target.value)}
                >
                  <option value="">Select an option</option>
                  {field.options?.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              ) : field.type === 'checkbox' ? (
                <Checkbox
                  id={controlId}
                  checked={Boolean(value)}
                  disabled={pending}
                  onChange={(event) => update(field.name, event.target.checked)}
                />
              ) : (
                <Input
                  id={controlId}
                  type={field.type || 'text'}
                  required={field.required}
                  disabled={pending}
                  placeholder={field.placeholder}
                  value={formText(value)}
                  onChange={(event) =>
                    update(
                      field.name,
                      field.type === 'number'
                        ? event.target.value === ''
                          ? ''
                          : Number(event.target.value)
                        : event.target.value,
                    )
                  }
                />
              )}
            </Field>
          );
        })}
      </div>
      <MutationNotice error={error} refreshError={refreshError} />
      {accepted ? (
        <WorkspaceNotice tone="success">
          <strong>{successLabel}</strong>
          {renderResult && result !== undefined ? (
            renderResult(result)
          ) : (
            <OperationReceipt result={result} />
          )}
        </WorkspaceNotice>
      ) : null}
      <ActionFooter layout="form">
        <Button
          type="submit"
          variant={submitTone === 'danger' ? 'destructive' : 'default'}
          disabled={pending}
          loading={pending}
        >
          {pending ? 'Applying...' : submitLabel}
        </Button>
      </ActionFooter>
    </form>
  );
}

function OperationReceipt({ result }: { result: unknown }) {
  if (!result || typeof result !== 'object' || Array.isArray(result))
    return null;
  const fields = Object.entries(result).filter(
    ([name, value]) =>
      /^(?:id|[a-zA-Z]+Id|url|[a-zA-Z]+Url|code|[a-zA-Z]+Code|state|status|revision|count|[a-zA-Z]+Count)$/.test(
        name,
      ) &&
      (typeof value === 'string' || typeof value === 'number'),
  );
  return fields.length > 0 ? (
    <dl>
      {fields.map(([name, value]) => (
        <div key={name}>
          <dt>{name.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt>
          <dd>{String(value)}</dd>
        </div>
      ))}
    </dl>
  ) : null;
}
