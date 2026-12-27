import { Combobox, Input, type ComboboxOption } from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { enrollmentRole } from '../lib/person-record.js';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { formText, type OperationField } from '../lib/operation-draft.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

/**
 * Record selectors: people and places are chosen by name. The canonical APIs
 * still receive ids; every option comes from an authorized, scoped read.
 */

export type ScopeKind =
  'organization' | 'operation' | 'site' | 'network' | 'class';

interface SelectorProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  required?: boolean;
}

/** Keep the chosen record visible even when it falls outside the latest results. */
function withSelected(
  options: ComboboxOption[],
  selected: ComboboxOption | undefined,
): ComboboxOption[] {
  if (!selected || options.some((option) => option.value === selected.value))
    return options;
  return [selected, ...options];
}

export function useDebounced(value: string, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function readableCode(value: string) {
  const text = value.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Search people in an organization by name. The directory filters on the
 * server, so typing narrows a bounded, authorized result set.
 */
export function PersonSelector({
  organizationId,
  roleCode,
  initialLabel,
  ...props
}: SelectorProps & {
  organizationId: string;
  roleCode?: string;
  /** Name of a person preselected from the page the action started on. */
  initialLabel?: string;
}) {
  const { client, context } = useApiContext();
  const { scopeKey } = useSession();
  const [query, setQuery] = useState('');
  const name = useDebounced(query.trim());
  const [selected, setSelected] = useState<ComboboxOption | undefined>(() =>
    initialLabel && props.value
      ? { value: props.value, label: initialLabel }
      : undefined,
  );
  const people = useSdkQuery(
    `${scopeKey}:person-selector:${organizationId}:${roleCode ?? ''}:${name}`,
    async (signal) =>
      organizationId
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/person-directory',
              {
                signal,
                headers: {
                  ...apiHeaders(context),
                  'x-becomuna-organization': organizationId,
                },
                params: {
                  path: { organizationId },
                  query: {
                    limit: 25,
                    // Active roles, and learners who are enrolled.
                    state: 'active' as const,
                    ...(name ? { name } : {}),
                    ...(roleCode ? { roleCode } : {}),
                  },
                },
              },
            ),
          ).items
        : [],
  );
  const options = useMemo(() => {
    return withSelected(
      (people.data ?? []).map((person) => {
        const enrollment = enrollmentRole(person);
        return {
          value: person.personId,
          label: `${person.givenName} ${person.familyName}`,
          description: [
            ...new Set([
              ...(enrollment ? [enrollment.role] : []),
              ...person.roles
                .filter((role) => role.state === 'active')
                .map((role) => readableCode(role.roleCode)),
            ]),
          ].join(', '),
        };
      }),
      selected,
    );
  }, [people.data, selected]);
  return (
    <div
      onInput={(event: FormEvent<HTMLDivElement>) => {
        const target = event.target;
        if (target instanceof HTMLInputElement) setQuery(target.value);
      }}
    >
      <Combobox
        id={props.id}
        options={options}
        value={props.value}
        onValueChange={(value) => {
          setSelected(options.find((option) => option.value === value));
          props.onChange(value);
        }}
        placeholder="Search people by name"
        emptyMessage={
          people.loading
            ? 'Searching people...'
            : people.error
              ? 'People could not be loaded.'
              : 'No matching people in this organization.'
        }
        disabled={props.disabled}
        {...(props.required ? { required: true } : {})}
      />
    </div>
  );
}

interface ScopeRecords {
  organization: ComboboxOption[];
  operation: ComboboxOption[];
  site: ComboboxOption[];
  class: ComboboxOption[];
  deployment: ComboboxOption[];
  /** Kinds whose read failed (for example, not authorized here). */
  failed: RecordKind[];
  /** Kinds whose read stopped before the last page or detail. */
  incomplete: RecordKind[];
}

export type RecordKind =
  'organization' | 'operation' | 'site' | 'class' | 'deployment';

const allRecordKinds: readonly RecordKind[] = [
  'organization',
  'operation',
  'site',
  'class',
  'deployment',
];
/** Pages read per list; the selector says when a list is longer than this. */
const scopePageLimit = 10;
/** Program offering details read for their classes, a few at a time. */
const classDetailLimit = 60;
const classDetailConcurrency = 6;

async function settle<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError')
      throw error;
    return undefined;
  }
}

/**
 * Authorized organization, operation, site, program offering and class
 * choices, read once per scope. Each list is read on its own, so a list the
 * person may not read leaves the others usable; only the requested kinds are
 * read, and class choices read a bounded number of offering details.
 */
export function useScopeRecords(
  organizationId: string,
  enabled = true,
  kinds: readonly RecordKind[] = allRecordKinds,
) {
  const { client, context } = useApiContext();
  const { scopeKey } = useSession();
  const wanted = new Set<RecordKind>(kinds);
  return useSdkQuery<ScopeRecords | null>(
    `${scopeKey}:scope-records:${organizationId}:${enabled}:${[...wanted].sort().join(',')}`,
    async (signal) => {
      if (!enabled || !organizationId) return null;
      const headers = {
        ...apiHeaders(context),
        'x-becomuna-organization': organizationId,
      };
      const failed: RecordKind[] = [];
      const incomplete: RecordKind[] = [];
      const needsDeployments = wanted.has('deployment') || wanted.has('class');
      const [organizations, operations, sites, deployments] = await Promise.all(
        [
          wanted.has('organization')
            ? settle(() =>
                iterateCollection(
                  async (cursor) =>
                    unwrap(
                      await client.GET('/api/v1/organizations', {
                        signal,
                        headers,
                        params: {
                          query: { limit: 99, ...(cursor ? { cursor } : {}) },
                        },
                      }),
                    ),
                  { maxPages: scopePageLimit, signal },
                ),
              )
            : undefined,
          wanted.has('operation')
            ? settle(() =>
                iterateCollection(
                  async (cursor) =>
                    unwrap(
                      await client.GET(
                        '/api/v1/organizations/{organizationId}/operations',
                        {
                          signal,
                          headers,
                          params: {
                            path: { organizationId },
                            query: { limit: 99, ...(cursor ? { cursor } : {}) },
                          },
                        },
                      ),
                    ),
                  { maxPages: scopePageLimit, signal },
                ),
              )
            : undefined,
          wanted.has('site')
            ? settle(() =>
                iterateCollection(
                  async (cursor) =>
                    unwrap(
                      await client.GET(
                        '/api/v1/organizations/{organizationId}/sites',
                        {
                          signal,
                          headers,
                          params: {
                            path: { organizationId },
                            query: { limit: 99, ...(cursor ? { cursor } : {}) },
                          },
                        },
                      ),
                    ),
                  { maxPages: scopePageLimit, signal },
                ),
              )
            : undefined,
          needsDeployments
            ? settle(() =>
                iterateCollection(
                  async (cursor) =>
                    unwrap(
                      await client.GET('/api/v1/deployments', {
                        signal,
                        headers,
                        params: {
                          query: { limit: 99, ...(cursor ? { cursor } : {}) },
                        },
                      }),
                    ),
                  { maxPages: scopePageLimit, signal },
                ),
              )
            : undefined,
        ],
      );
      const track = (
        kind: RecordKind,
        result: { complete: boolean } | undefined,
      ) => {
        if (!wanted.has(kind)) return;
        if (!result) failed.push(kind);
        else if (!result.complete) incomplete.push(kind);
      };
      track('organization', organizations);
      track('operation', operations);
      track('site', sites);
      track('deployment', deployments);

      // Classes are published only on offering details: read a bounded
      // number, a few at a time, and keep whichever details succeed.
      const classes: ComboboxOption[] = [];
      if (wanted.has('class')) {
        if (!deployments) failed.push('class');
        else {
          const listed = deployments.items.slice(0, classDetailLimit);
          if (!deployments.complete || listed.length < deployments.items.length)
            incomplete.push('class');
          let missing = false;
          for (let at = 0; at < listed.length; at += classDetailConcurrency) {
            const details = await Promise.all(
              listed.slice(at, at + classDetailConcurrency).map((deployment) =>
                settle(async () =>
                  unwrap(
                    await client.GET('/api/v1/deployments/{deploymentId}', {
                      signal,
                      headers,
                      params: { path: { deploymentId: deployment.id } },
                    }),
                  ),
                ),
              ),
            );
            for (const detail of details) {
              if (!detail) {
                missing = true;
                continue;
              }
              classes.push(
                ...detail.classes.map((item) => ({
                  value: item.id,
                  label: item.title,
                  description: detail.name,
                })),
              );
            }
          }
          if (missing && !incomplete.includes('class'))
            incomplete.push('class');
        }
      }
      const organization = organizations?.items.find(
        (item) => item.id === organizationId,
      );
      return {
        organization: [
          {
            value: organizationId,
            label: organization?.name ?? 'This organization',
          },
        ],
        operation: (operations?.items ?? []).map((item) => ({
          value: item.id,
          label: item.name,
          description: readableCode(item.kind),
        })),
        site: (sites?.items ?? []).map((item) => ({
          value: item.id,
          label: item.name,
          description: readableCode(item.kind),
        })),
        deployment: wanted.has('deployment')
          ? (deployments?.items ?? []).map((deployment) => ({
              value: deployment.id,
              label: deployment.name,
              description: readableCode(deployment.state),
            }))
          : [],
        class: classes,
        failed,
        incomplete,
      };
    },
  );
}

const scopeNoun: Record<ScopeKind | RecordKind, string> = {
  organization: 'organization',
  operation: 'program operation',
  site: 'site',
  network: 'network',
  class: 'class',
  deployment: 'program offering',
};
const plural = (noun: string) =>
  noun.endsWith('s') ? noun + 'es' : noun + 's';

/** Choose the record a role or invitation applies to, by name. */
export function ScopeSelector({
  organizationId,
  scopeKind,
  ...props
}: SelectorProps & { organizationId: string; scopeKind: string }) {
  const kind = scopeKind as ScopeKind | RecordKind;
  const recordKind = (allRecordKinds as readonly string[]).includes(scopeKind)
    ? (scopeKind as RecordKind)
    : undefined;
  const records = useScopeRecords(
    organizationId,
    recordKind !== undefined,
    recordKind ? [recordKind] : [],
  );
  if (scopeKind === 'network')
    // No network directory is published yet; networks are entered by id.
    return (
      <Input
        id={props.id}
        value={props.value}
        disabled={props.disabled}
        required={props.required}
        placeholder="Network identifier"
        onChange={(event) => props.onChange(event.target.value)}
      />
    );
  const options = recordKind ? (records.data?.[recordKind] ?? []) : [];
  const unread = recordKind && records.data?.failed.includes(recordKind);
  const partial = recordKind && records.data?.incomplete.includes(recordKind);
  return (
    <Combobox
      id={props.id}
      options={options}
      value={props.value}
      onValueChange={props.onChange}
      placeholder={
        scopeKind
          ? `Search ${plural(scopeNoun[kind] ?? 'record')}`
          : 'Choose where the access applies first'
      }
      emptyMessage={
        records.loading
          ? 'Loading...'
          : records.error || unread
            ? `The ${scopeNoun[kind] ?? 'record'} list could not be loaded.`
            : partial
              ? `No matching ${scopeNoun[kind] ?? 'record'} among those loaded; not every ${scopeNoun[kind] ?? 'record'} could be listed.`
              : `No ${scopeNoun[kind] ?? 'record'} is available.`
      }
      disabled={props.disabled || !scopeKind}
      {...(props.required ? { required: true } : {})}
    />
  );
}

/* ----------------------------------------------------------------------------
 * OperationForm field factories. Each keeps the canonical field name, so the
 * submitted body still carries the id the API expects.
 * ------------------------------------------------------------------------- */

type FieldBase<TName extends string> = Omit<
  OperationField<TName>,
  'renderControl' | 'type' | 'options'
>;

export function personField<TName extends string>(
  field: FieldBase<TName>,
  organizationId: string,
  options: { roleCode?: string; initialLabel?: string } = {},
): OperationField<TName> {
  return {
    ...field,
    renderControl: ({ id, value, onChange, disabled }) => (
      <PersonSelector
        id={id}
        value={formText(value)}
        onChange={onChange}
        disabled={disabled}
        organizationId={organizationId}
        {...(field.required ? { required: true } : {})}
        {...(options.roleCode ? { roleCode: options.roleCode } : {})}
        {...(options.initialLabel
          ? { initialLabel: options.initialLabel }
          : {})}
      />
    ),
  };
}

/** A scope record whose kind is chosen by the sibling `kindField`. */
export function scopeField<TName extends string>(
  field: FieldBase<TName>,
  organizationId: string,
  kindField: string,
): OperationField<TName> {
  return {
    ...field,
    resetOn: [kindField],
    renderControl: ({ id, value, onChange, disabled, values }) => (
      <ScopeSelector
        id={id}
        value={formText(value)}
        onChange={onChange}
        disabled={disabled}
        organizationId={organizationId}
        scopeKind={formText(values[kindField])}
        {...(field.required ? { required: true } : {})}
      />
    ),
  };
}

export function recordField<TName extends string>(
  field: FieldBase<TName>,
  organizationId: string,
  scopeKind: RecordKind,
): OperationField<TName> {
  return {
    ...field,
    renderControl: ({ id, value, onChange, disabled }) => (
      <ScopeSelector
        id={id}
        value={formText(value)}
        onChange={onChange}
        disabled={disabled}
        organizationId={organizationId}
        scopeKind={scopeKind}
        {...(field.required ? { required: true } : {})}
      />
    ),
  };
}

/** A select over records the page has already loaded (assignments, etc.). */
export function loadedRecordField<TName extends string>(
  field: FieldBase<TName>,
  options: readonly ComboboxOption[],
  emptyMessage: string,
): OperationField<TName> {
  return {
    ...field,
    renderControl: ({ id, value, onChange, disabled }) => (
      <Combobox
        id={id}
        options={options}
        value={formText(value)}
        onValueChange={onChange}
        emptyMessage={emptyMessage}
        disabled={disabled}
        {...(field.required ? { required: true } : {})}
      />
    ),
  };
}
