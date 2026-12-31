import { useState, type ReactElement } from 'react';

export interface OperationField<TName extends string = string> {
  name: TName;
  label: string;
  description?: string;
  required?: boolean;
  type?:
    | 'text'
    | 'number'
    | 'date'
    | 'time'
    | 'datetime-local'
    | 'textarea'
    | 'checkbox'
    | 'select';
  options?: readonly { value: string; label: string }[];
  placeholder?: string;
  initialValue?: string | number | boolean | readonly object[];
  validate?: (
    value: unknown,
    values: Readonly<Record<string, unknown>>,
  ) => string | undefined;
  /** Takes the whole width of the form, for an editor with fields of its own. */
  wide?: boolean;
  /** Clear this field when any named sibling changes, e.g. a scope id after its kind. */
  resetOn?: readonly string[];
  renderControl?: (props: {
    id: string;
    value: unknown;
    onChange: (value: unknown) => void;
    disabled: boolean;
    /** Current sibling values, for controls whose choices depend on them. */
    values: Readonly<Record<string, unknown>>;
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

/** True when any field differs from its initial value. Values are compared, never stored. */
export function operationDraftChanged(
  fields: readonly OperationField[],
  values: Readonly<Record<string, unknown>>,
): boolean {
  const initial = initialOperationValues(fields);
  return fields.some((field) => {
    const before = initial[field.name];
    const after = values[field.name];
    if (Array.isArray(before) || Array.isArray(after))
      return JSON.stringify(before ?? []) !== JSON.stringify(after ?? []);
    return !Object.is(before, after);
  });
}

/**
 * True while a form holds input that is neither what it opened with, or last
 * saved, nor what it would open with now. A starting value can change under an
 * untouched form, such as the current minute or a refreshed record, and that
 * is not an edit.
 */
export function operationDraftEdited(
  fields: readonly OperationField[],
  values: Readonly<Record<string, unknown>>,
  baseline: Readonly<Record<string, unknown>>,
): boolean {
  return (
    fields.some(
      ({ name }) =>
        JSON.stringify(values[name]) !== JSON.stringify(baseline[name]),
    ) && operationDraftChanged(fields, values)
  );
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

export function useOperationDraft(
  fields: readonly OperationField[],
  /** Values recovered from an earlier visit, over the starting ones. */
  recovered?: Readonly<Record<string, unknown>>,
) {
  const [values, setValues] = useState(() => ({
    ...initialOperationValues(fields),
    ...recovered,
  }));
  // Recovered input is still unsaved, so it counts from the starting values.
  const [baseline, setBaseline] = useState(() =>
    initialOperationValues(fields),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  return {
    values,
    errors,
    edited: operationDraftEdited(fields, values, baseline),
    /** The values on screen were accepted; later edits count from them. */
    saved() {
      setBaseline(values);
    },
    update(name: string, value: unknown) {
      setValues((current) => {
        const next: Record<string, unknown> = { ...current, [name]: value };
        if (current[name] !== value)
          for (const field of fields)
            if (field.resetOn?.includes(name))
              next[field.name] = field.type === 'checkbox' ? false : '';
        return next;
      });
      setErrors({});
    },
    restart() {
      const initial = initialOperationValues(fields);
      setValues(initial);
      setBaseline(initial);
      setErrors({});
    },
    validate() {
      const invalid = validateOperationValues(fields, values);
      setErrors(invalid);
      return Object.keys(invalid).length === 0;
    },
  };
}
