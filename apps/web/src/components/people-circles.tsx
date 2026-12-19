import {
  Button,
  Field,
  Inline,
  Input,
  Notice,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { useSdkQuery } from '../lib/query.js';
import type { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

type Client = ReturnType<typeof useScopedSdk>['client'];

export type CircleTag = {
  id: string;
  label: string;
  audience: 'staff' | 'admin';
  archivedAt: string | null;
  personCount: number;
};

export type CircleList = { id: string; name: string; memberCount: number };

type Refresh = readonly (() => Promise<void>)[];

/**
 * The reader's circles in an organization: view counts, the tag catalog and
 * their own lists, with the commands that change them. A read the API does
 * not offer yet leaves its part of the page out instead of failing the page.
 */
export function usePeopleCircles(input: {
  client: Client;
  scopeKey: string;
  organizationId: string;
  headers: Record<string, string>;
}) {
  const { client, scopeKey, organizationId, headers } = input;
  const path = { organizationId };
  const base = `${scopeKey}:organization:${organizationId}:circles`;
  const facets = useSdkQuery(base + ':facets', async (signal) =>
    unwrap(
      await client.GET('/api/v1/organizations/{organizationId}/people-facets', {
        signal,
        headers,
        params: { path },
      }),
    ),
  );
  const tags = useSdkQuery(base + ':tags', async (signal) =>
    unwrap(
      await client.GET('/api/v1/organizations/{organizationId}/tag-catalog', {
        signal,
        headers,
        params: { path },
      }),
    ),
  );
  const lists = useSdkQuery(base + ':lists', async (signal) =>
    unwrap(
      await client.GET('/api/v1/organizations/{organizationId}/person-lists', {
        signal,
        headers,
        params: { path },
      }),
    ),
  );
  const command = useSdkMutation<unknown>();
  const counts = new Map(
    (facets.data?.items ?? []).map((item) => [
      item.facet === 'role'
        ? 'role:' + item.key
        : item.facet === 'state'
          ? item.key
          : item.facet,
      item.count,
    ]),
  );
  const run = (
    intent: string,
    action: () => Promise<unknown>,
    refresh: Refresh,
  ): Promise<unknown> =>
    command.execute(action, {
      intent,
      refresh: [facets.refetch, tags.refetch, lists.refetch, ...refresh],
    });

  return {
    /** Counts by view id: all, active, pending, favorites and role:<code>. */
    counts,
    tags: (tags.data?.items ?? []) as readonly CircleTag[],
    tagsAvailable: !!tags.data,
    lists: (lists.data?.items ?? []) as readonly CircleList[],
    listsAvailable: !!lists.data,
    command: {
      pending: command.pending,
      accepted: command.accepted,
      error: command.error,
      refreshError: command.refreshError,
    },
    setFavorite: (personId: string, favorite: boolean, refresh: Refresh) =>
      run(
        `favorite:${personId}:${favorite}`,
        async () => {
          const route =
            '/api/v1/organizations/{organizationId}/people/{personId}/favorite' as const;
          const options = {
            headers,
            params: { path: { organizationId, personId } },
          };
          return unwrap(
            favorite
              ? await client.PUT(route, options)
              : await client.DELETE(route, options),
          );
        },
        refresh,
      ),
    setTag: (
      personId: string,
      tagId: string,
      tagged: boolean,
      refresh: Refresh,
    ) =>
      run(
        `tag:${personId}:${tagId}:${tagged}`,
        async () => {
          const route =
            '/api/v1/organizations/{organizationId}/people/{personId}/tags/{tagId}' as const;
          const options = {
            headers,
            params: { path: { organizationId, personId, tagId } },
          };
          return unwrap(
            tagged
              ? await client.PUT(route, options)
              : await client.DELETE(route, options),
          );
        },
        refresh,
      ),
    setListMember: (
      listId: string,
      personId: string,
      member: boolean,
      refresh: Refresh,
    ) =>
      run(
        `list-member:${listId}:${personId}:${member}`,
        async () => {
          const route =
            '/api/v1/organizations/{organizationId}/person-lists/{listId}/members/{personId}' as const;
          const options = {
            headers,
            params: { path: { organizationId, listId, personId } },
          };
          return unwrap(
            member
              ? await client.PUT(route, options)
              : await client.DELETE(route, options),
          );
        },
        refresh,
      ),
    createList: (name: string) =>
      run(
        `create-list:${name}`,
        async () =>
          unwrap(
            await client.PUT(
              '/api/v1/organizations/{organizationId}/person-lists/{listId}',
              {
                headers,
                params: {
                  path: { organizationId, listId: crypto.randomUUID() },
                },
                body: { name },
              },
            ),
          ),
        [],
      ),
    archiveList: (listId: string, refresh: Refresh) =>
      run(
        `archive-list:${listId}`,
        async () =>
          unwrap(
            await client.DELETE(
              '/api/v1/organizations/{organizationId}/person-lists/{listId}',
              { headers, params: { path: { organizationId, listId } } },
            ),
          ),
        refresh,
      ),
    createTag: (label: string) =>
      run(
        `create-tag:${label}`,
        async () =>
          unwrap(
            await client.POST('/api/v1/organizations/{organizationId}/tags', {
              headers,
              params: { path },
              body: { id: crypto.randomUUID(), label },
            }),
          ),
        [],
      ),
  };
}

export type PeopleCircles = ReturnType<typeof usePeopleCircles>;

/** The outcome of the last circles command, for the drawer or the rail. */
export function CirclesCommandNotice({ circles }: { circles: PeopleCircles }) {
  const { command } = circles;
  if (command.error != null)
    return (
      <Notice tone="danger">
        {`Changes were not saved. ${requestErrorMessage(command.error, 'The change could not be saved.')}`}
      </Notice>
    );
  if (command.accepted && command.refreshError != null)
    return (
      <Notice tone="attention">
        Saved. This page could not refresh; reload it before making another
        change.
      </Notice>
    );
  return null;
}

/** A one-field form behind a button, for a new list or tag in the rail. */
export function NewNameForm({
  label,
  buttonLabel,
  disabled,
  onSave,
}: {
  label: string;
  buttonLabel: string;
  disabled?: boolean;
  onSave: (name: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const name = draft.trim();
  if (!open)
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {buttonLabel}
      </Button>
    );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!name) return;
        void onSave(name).then((result) => {
          if (result !== undefined) {
            setDraft('');
            setOpen(false);
          }
        });
      }}
    >
      <Stack gap="compact">
        <Field label={label} required>
          <Input
            value={draft}
            maxLength={80}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
          />
        </Field>
        <Inline gap="compact">
          <Button type="submit" size="sm" disabled={disabled || !name}>
            Save
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              setDraft('');
              setOpen(false);
            }}
          >
            Cancel
          </Button>
        </Inline>
      </Stack>
    </form>
  );
}
