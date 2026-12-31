import { Combobox, Stack, type ComboboxOption } from '@becomuna/brentwood';
import type { AdministrationFormState } from '@becomuna/brentwood/pages';
import { useMemo, useState, type ComponentType, type FormEvent } from 'react';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { formText, type OperationField } from '../lib/operation-draft.js';
import { useSdkQuery } from '../lib/query.js';
import {
  choiceDescription,
  choiceMessage,
  choiceNouns,
  choicesPath,
  type RecordChoice,
  type RecordChoiceKind,
} from '../lib/record-choices.js';
import { useSession } from '../lib/session.js';
import { useDebounced } from '../lib/use-debounced.js';

export type { RecordChoice, RecordChoiceKind };

/** What a control that adds a record to the list is told. */
export interface AddChoiceProps {
  organizationId: string;
  relatedId: string | undefined;
  /** The record chosen now, if any. */
  value: string;
  disabled: boolean;
  /** Choose the record that was just added. */
  onAdded: (record: RecordChoice) => void;
}

interface ChoiceOptions {
  /** Only records belonging to this one, such as a learner's own grades. */
  relatedId?: string | undefined;
  /** What to choose first. While `relatedId` is empty the field waits. */
  waitsFor?: string;
  /** The chosen record, for a command that needs more than its id. */
  onRecord?: (record: RecordChoice | undefined) => void;
  /** Where an added record belongs when the list is not narrowed to one. */
  addTo?: string;
  /** Whose clock the times are on; the reader's when absent. */
  timeZone?: string;
  /** Lets the person add the record they need without leaving the form. */
  add?: ComponentType<AddChoiceProps>;
}

/**
 * Choose a record by name. The server lists only what this person's command
 * accepts and searches it as they type; the form still sends the record's id.
 */
export function RecordChoiceSelector({
  id,
  value,
  onChange,
  disabled,
  required,
  organizationId,
  kind,
  relatedId,
  waitsFor,
  onRecord,
  add: Add,
  addTo,
  timeZone,
}: ChoiceOptions & {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  required?: boolean;
  organizationId: string;
  kind: RecordChoiceKind;
}) {
  const { client, context } = useApiContext();
  const { scopeKey } = useSession();
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const [selected, setSelected] = useState<ComboboxOption>();
  const waiting = Boolean(waitsFor && !relatedId);
  const enabled = Boolean(organizationId) && !waiting;
  const records = useSdkQuery(
    `${scopeKey}:record-choices:${organizationId}:${kind}:${relatedId ?? ''}:${enabled}:${search}`,
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET(choicesPath, {
              signal,
              headers: {
                ...apiHeaders(context),
                'x-becomuna-organization': organizationId,
              },
              params: {
                path: { organizationId },
                query: {
                  kind,
                  limit: 50,
                  ...(relatedId ? { relatedId } : {}),
                  ...(search ? { search } : {}),
                },
              },
            }),
          )
        : { items: [], nextCursor: null },
  );
  const options = useMemo(() => {
    const listed: ComboboxOption[] = (records.data?.items ?? [])
      .map((item) => {
        const description = choiceDescription(item, kind, timeZone);
        return {
          value: item.id,
          label: item.label,
          ...(description ? { description } : {}),
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
    // Keep the choice readable when a later search no longer returns it.
    return !value || listed.some((option) => option.value === value)
      ? listed
      : [
          selected?.value === value
            ? selected
            : { value, label: `Chosen ${choiceNouns[kind]}` },
          ...listed,
        ];
  }, [records.data, selected, value, kind, timeZone]);
  const selector = (
    <div
      // A list read before the last command may offer what it just changed.
      onFocus={() => {
        if (enabled && records.data && !records.loading)
          void records.refetch().catch(() => undefined);
      }}
      onInput={(event: FormEvent<HTMLDivElement>) => {
        const target = event.target;
        if (target instanceof HTMLInputElement) setQuery(target.value);
      }}
    >
      <Combobox
        id={id}
        options={options}
        value={value}
        onValueChange={(next) => {
          setSelected(options.find((option) => option.value === next));
          onRecord?.(records.data?.items.find((item) => item.id === next));
          onChange(next);
        }}
        placeholder={
          waiting
            ? `Choose ${waitsFor} first`
            : `Search by ${choiceNouns[kind]}`
        }
        emptyMessage={choiceMessage(kind, {
          loading: records.loading,
          failed: Boolean(records.error),
          searched: Boolean(search),
          more: Boolean(records.data?.nextCursor),
        })}
        disabled={disabled || waiting}
        {...(required ? { required: true } : {})}
      />
    </div>
  );
  return Add ? (
    <Stack>
      {selector}
      <Add
        organizationId={organizationId}
        relatedId={relatedId ?? addTo}
        value={value}
        disabled={disabled || waiting}
        onAdded={(record) => {
          const description = choiceDescription(record, kind, timeZone);
          setSelected({
            value: record.id,
            label: record.label,
            ...(description ? { description } : {}),
          });
          onRecord?.(record);
          onChange(record.id);
          void records.refetch().catch(() => undefined);
        }}
      />
    </Stack>
  ) : (
    selector
  );
}

/** An OperationForm field that offers records of one kind by name. */
export function choiceField<TName extends string>(
  field: Omit<OperationField<TName>, 'renderControl' | 'type' | 'options'>,
  organizationId: string,
  kind: RecordChoiceKind,
  options: Omit<ChoiceOptions, 'relatedId'> & {
    relatedId?: string;
    /** The sibling field whose record these belong to. */
    relatedField?: string;
  } = {},
): OperationField<TName> {
  const { relatedField, relatedId, ...rest } = options;
  return {
    ...field,
    ...(relatedField ? { resetOn: [relatedField] } : {}),
    renderControl: ({ id, value, onChange, disabled, values }) => (
      <RecordChoiceSelector
        id={id}
        value={formText(value)}
        onChange={onChange}
        disabled={disabled}
        organizationId={organizationId}
        kind={kind}
        relatedId={relatedField ? formText(values[relatedField]) : relatedId}
        {...rest}
        {...(field.required ? { required: true } : {})}
      />
    ),
  };
}

/** The same choice for one field of a Brentwood page form's `controls`. */
export function choicePicker<D>(
  form: AdministrationFormState<D>,
  key: {
    [K in keyof D & string]: D[K] extends string ? K : never;
  }[keyof D & string],
  organizationId: string,
  kind: RecordChoiceKind,
  {
    fill,
    ...options
  }: ChoiceOptions & {
    required?: boolean;
    /** Other fields the chosen record answers, so the form need not ask. */
    fill?: (record: RecordChoice) => Partial<D>;
  } = {},
) {
  let chosen: RecordChoice | undefined;
  return (
    <RecordChoiceSelector
      id=""
      value={form.draft[key] as string}
      onChange={(value) =>
        form.onDraftChange({
          ...form.draft,
          ...(chosen ? fill?.(chosen) : {}),
          [key]: value,
        })
      }
      disabled={form.command?.kind === 'pending'}
      organizationId={organizationId}
      kind={kind}
      {...options}
      onRecord={(record) => {
        chosen = record;
        options.onRecord?.(record);
      }}
    />
  );
}
