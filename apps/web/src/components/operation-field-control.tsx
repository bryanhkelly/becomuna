import { Checkbox, Field, Input, Select, Textarea } from '@becomuna/brentwood';
import { formText, type OperationField } from '../lib/operation-draft.js';

export function OperationFieldControl({
  field,
  id,
  value,
  error,
  disabled,
  onChange,
  values = {},
}: {
  field: OperationField;
  id: string;
  value: unknown;
  error: string | undefined;
  disabled: boolean;
  onChange: (value: unknown) => void;
  values?: Readonly<Record<string, unknown>>;
}) {
  return (
    <Field
      label={field.label}
      {...(error ? { error } : {})}
      {...(field.description ? { description: field.description } : {})}
      {...(field.required ? { required: true } : {})}
    >
      {field.renderControl ? (
        field.renderControl({ id, value, onChange, disabled, values })
      ) : field.type === 'textarea' ? (
        <Textarea
          id={id}
          required={field.required}
          disabled={disabled}
          value={formText(value)}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : field.type === 'select' ? (
        <Select
          id={id}
          required={field.required}
          disabled={disabled}
          value={formText(value)}
          onChange={(event) => onChange(event.target.value)}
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
          id={id}
          checked={Boolean(value)}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
      ) : (
        <Input
          id={id}
          type={field.type || 'text'}
          required={field.required}
          disabled={disabled}
          placeholder={field.placeholder}
          value={formText(value)}
          onChange={(event) =>
            onChange(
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
}
