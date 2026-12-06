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
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useQueryEpoch } from '../lib/query.js';
import { MutationNotice } from './mutation-notice.js';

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
  onSuccess?: ((result: unknown) => void | Promise<void>) | undefined;
  renderResult?: (result: unknown) => ReactNode;
  successLabel?: string;
  submitTone?: 'primary' | 'danger';
  compact?: boolean;
}

export function OperationForm(props: OperationFormProps) {
  const epoch = useQueryEpoch();
  return <OperationFormInstance key={epoch} {...props} />;
}

function OperationFormInstance({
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
  const mutation = useSdkMutation<unknown>();
  const { pending, result, error, refreshError } = mutation;

  async function submit(event: FormEvent) {
    event.preventDefault();
    await mutation.execute(
      (idempotencyKey) => onSubmit({ ...values, idempotencyKey }),
      { onAccepted: onSuccess },
    );
  }

  function update(name: string, value: unknown) {
    if (pending) return;
    setValues((current) => ({ ...current, [name]: value }));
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
      <MutationNotice error={error} refreshError={refreshError} />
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
