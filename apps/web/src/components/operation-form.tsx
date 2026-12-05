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
import { ApiRequestError } from '../lib/api';

export interface OperationField {
  name: string;
  label: string;
  description?: string;
  required?: boolean;
  type?:
    'text' | 'number' | 'datetime-local' | 'textarea' | 'checkbox' | 'select';
  options?: readonly { value: string; label: string }[];
  placeholder?: string;
  initialValue?: string | number | boolean;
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

interface OperationFormProps {
  fields: readonly OperationField[];
  submitLabel: string;
  onSubmit: (values: Record<string, unknown>) => Promise<unknown>;
  onSuccess?: (result: unknown) => void;
  renderResult?: (result: unknown) => ReactNode;
  successLabel?: string;
  submitTone?: 'primary' | 'danger';
  compact?: boolean;
}

export function OperationForm({
  fields,
  submitLabel,
  onSubmit,
  onSuccess,
  renderResult,
  successLabel = 'Command applied.',
  submitTone = 'primary',
  compact = false,
}: OperationFormProps) {
  const formId = useId();
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(
      fields.map((field) => [
        field.name,
        field.initialValue ?? (field.type === 'checkbox' ? false : ''),
      ]),
    ),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  const [result, setResult] = useState<unknown>();
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    crypto.randomUUID(),
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(undefined);
    setResult(undefined);
    try {
      const response = await onSubmit({ ...values, idempotencyKey });
      setResult(response);
      setIdempotencyKey(crypto.randomUUID());
      onSuccess?.(response);
    } catch (caught) {
      setError(caught);
    } finally {
      setPending(false);
    }
  }

  function update(name: string, value: unknown) {
    setValues((current) => ({ ...current, [name]: value }));
    setIdempotencyKey(crypto.randomUUID());
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className={
        compact ? 'operation-form operation-form--compact' : 'operation-form'
      }
    >
      <div className="form-grid">
        {fields.map((field) => {
          const controlId = `${formId}-${field.name}`;
          const value = values[field.name];
          return (
            <Field
              key={field.name}
              label={field.label}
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
                  value={formText(value)}
                  onChange={(event) => update(field.name, event.target.value)}
                />
              ) : field.type === 'select' ? (
                <Select
                  id={controlId}
                  required={field.required}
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
                  onChange={(event) => update(field.name, event.target.checked)}
                />
              ) : (
                <Input
                  id={controlId}
                  type={field.type || 'text'}
                  required={field.required}
                  placeholder={field.placeholder}
                  value={formText(value)}
                  onChange={(event) =>
                    update(
                      field.name,
                      field.type === 'number'
                        ? Number(event.target.value)
                        : event.target.value,
                    )
                  }
                />
              )}
            </Field>
          );
        })}
      </div>
      {error ? (
        <WorkspaceNotice tone="danger" announcement="assertive">
          <strong>Command not applied.</strong>{' '}
          {error instanceof ApiRequestError && error.body
            ? `${error.message} (${error.body.correlationId})`
            : error instanceof Error
              ? error.message
              : 'The command failed.'}
        </WorkspaceNotice>
      ) : null}
      {result ? (
        <WorkspaceNotice tone="success">
          <strong>{successLabel}</strong>
          {renderResult ? (
            renderResult(result)
          ) : (
            <pre className="result-json">{JSON.stringify(result, null, 2)}</pre>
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
