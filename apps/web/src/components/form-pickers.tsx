import type { AdministrationFormState } from '@becomuna/brentwood/pages';
import { Input, Select } from '@becomuna/brentwood';
import { PersonSelector, ScopeSelector } from './record-selectors.js';

/**
 * Record pickers bound to one field of a typed page form, for a Brentwood
 * form's `controls`. The page supplies the field id and label; the picker
 * searches authorized records and stores the chosen id in the draft.
 */
type StringKeys<D> = {
  [K in keyof D & string]: D[K] extends string ? K : never;
}[keyof D & string];

function bind<D>(form: AdministrationFormState<D>, key: StringKeys<D>) {
  return {
    id: '',
    value: form.draft[key] as string,
    onChange: (value: string) =>
      form.onDraftChange({ ...form.draft, [key]: value }),
    disabled: form.command?.kind === 'pending',
  };
}

export function personPicker<D>(
  form: AdministrationFormState<D>,
  key: StringKeys<D>,
  organizationId: string,
  options: { required?: boolean; roleCode?: string } = {},
) {
  return (
    <PersonSelector
      {...bind(form, key)}
      organizationId={organizationId}
      {...(options.required ? { required: true } : {})}
      {...(options.roleCode ? { roleCode: options.roleCode } : {})}
    />
  );
}

export function recordPicker<D>(
  form: AdministrationFormState<D>,
  key: StringKeys<D>,
  organizationId: string,
  scopeKind: string,
  options: { required?: boolean } = {},
) {
  return (
    <ScopeSelector
      {...bind(form, key)}
      organizationId={organizationId}
      scopeKind={scopeKind}
      {...(options.required ? { required: true } : {})}
    />
  );
}

/** A choice among records the page has already loaded. */
export function listPicker<D>(
  form: AdministrationFormState<D>,
  key: StringKeys<D>,
  options: readonly { value: string; label: string }[],
  empty: string,
  required = true,
) {
  const { value, onChange, disabled } = bind(form, key);
  return (
    <Select
      required={required}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{options.length ? 'Select an option' : empty}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}

/** A reference typed in, for records the API does not list yet. */
export function referenceEntry<D>(
  form: AdministrationFormState<D>,
  key: StringKeys<D>,
  placeholder: string,
) {
  const { onChange, ...control } = bind(form, key);
  return (
    <Input
      {...control}
      required
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/** "This field is required." for each listed field left empty. */
export function requiredErrors<D>(
  draft: D,
  required: readonly (keyof D & string)[],
): Partial<Record<keyof D & string, string>> {
  const errors: Partial<Record<keyof D & string, string>> = {};
  for (const key of required) {
    const value = draft[key];
    if (value == null || value === '') errors[key] = 'This field is required.';
  }
  return errors;
}
