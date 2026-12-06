import { useState, type ReactElement } from 'react';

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

export function initialOperationValues(fields: readonly OperationField[]) {
  return Object.fromEntries(
    fields.map((field) => [
      field.name,
      field.initialValue ?? (field.type === 'checkbox' ? false : ''),
    ]),
  ) as Record<string, unknown>;
}

export function validateOperationValues(
  fields: readonly OperationField[],
  values: Readonly<Record<string, unknown>>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const value = values[field.name];
    const message = field.validate?.(value, values);
    if (message) errors[field.name] = message;
    else if (
      field.required &&
      (value == null || value === '' || (Array.isArray(value) && !value.length))
    )
      errors[field.name] = 'This field is required.';
    else if (
      field.type === 'select' &&
      field.options &&
      value &&
      !field.options.some((option) => option.value === value)
    )
      errors[field.name] = 'Select an available option.';
  }
  return errors;
}

export function useOperationDraft(fields: readonly OperationField[]) {
  const [values, setValues] = useState(() => initialOperationValues(fields));
  const [errors, setErrors] = useState<Record<string, string>>({});
  return {
    values,
    errors,
    update(name: string, value: unknown) {
      setValues((current) => ({ ...current, [name]: value }));
      setErrors({});
    },
    validate() {
      const invalid = validateOperationValues(fields, values);
      setErrors(invalid);
      return Object.keys(invalid).length === 0;
    },
  };
}
