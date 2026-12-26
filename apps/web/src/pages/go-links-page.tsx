import {
  ManagedGoLinksPage as ManagedGoLinksView,
  type ManagedGoLinkAction,
  type ManagedGoLinkDraft,
  type ManagedGoLinkRow,
} from '@becomuna/brentwood/pages';
import type { paths } from '@becomuna/sdk';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ScopeSelector } from '../components/record-selectors.js';
import {
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { goLinkActions, goLinkCodeError } from '../lib/go-links.js';
import { commandState, queryView } from '../lib/page-state.js';
import {
  localDateTimeInput,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { recordPath } from '../lib/record-routes.js';

type GoLink =
  paths['/api/v1/organizations/{organizationId}/go-links']['get']['responses'][200]['content']['application/json']['items'][number];

const stateLabels: Record<string, string> = {
  active: 'Active',
  paused: 'Paused',
  disabled: 'Revoked',
};

const actionAccepted: Record<ManagedGoLinkAction, string> = {
  pause: 'Go Link paused.',
  resume: 'Go Link resumed.',
  revoke: 'Go Link revoked.',
};

function linkRow(link: GoLink, organizationId: string): ManagedGoLinkRow {
  return {
    id: link.id,
    title: link.title,
    code: link.code,
    href: `/go/${encodeURIComponent(link.code)}`,
    target:
      link.kind === 'class' && link.classId
        ? {
            label: 'Class',
            href: recordPath({ kind: 'class', classId: link.classId }),
          }
        : link.siteId
          ? {
              label: 'Site',
              href: recordPath({
                kind: 'site',
                organizationId: organizationId,
                siteId: link.siteId,
              }),
            }
          : { label: link.kind },
    state: stateLabels[link.state] ?? link.state,
    window: `${formatDateTime(link.startsAt)} to ${formatDateTime(link.expiresAt, { empty: 'no end' })}`,
    actions: goLinkActions(link.state),
  };
}

export function GoLinksPage() {
  const { organizationId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const [search, setSearch] = useState('');
  const workspace = session?.workspace;
  const canManage =
    workspace?.state === 'resolved' &&
    workspace.organizationId === organizationId &&
    workspace.capabilities.includes('manage_organization');
  const query = search.trim();
  const links = useSdkQuery(
    `${scopeKey}:go-links:${organizationId}:${query}`,
    async (signal) =>
      canManage
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/go-links',
              {
                headers,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(query ? { search: query } : {}) },
                },
              },
            ),
          )
        : { items: [], nextCursor: null },
  );

  const transition = useSdkMutation<unknown>();
  const [lastAction, setLastAction] = useState<ManagedGoLinkAction>('pause');
  const onAction = (linkId: string, action: ManagedGoLinkAction) => {
    setLastAction(action);
    void transition.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/go-links/{linkId}/transitions',
            {
              headers,
              params: { path: { organizationId, linkId } },
              body: { action },
            },
          ),
        ),
      { intent: `${linkId}:${action}`, refresh: [links.refetch] },
    );
  };

  // The opening time starts at the moment the page opened, as the form did.
  const [openedAt] = useState(() =>
    localDateTimeInput(new Date().toISOString()),
  );
  const createForm = useAdministrationForm<ManagedGoLinkDraft>({
    initial: {
      code: '',
      title: '',
      kind: 'site',
      siteId: '',
      classId: '',
      startsAt: openedAt,
      expiresAt: '',
    },
    draftKey: `go-link:${organizationId}`,
    accepted: 'Go Link created.',
    validate: (draft) =>
      formErrors<ManagedGoLinkDraft>({
        code: requiredError(draft.code.trim()) ?? goLinkCodeError(draft.code),
        title: requiredError(draft.title.trim()),
        kind: requiredError(draft.kind),
        siteId: undefined,
        classId: undefined,
        startsAt: requiredError(draft.startsAt),
        expiresAt: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      const kind = draft.kind;
      const siteId = draft.siteId.trim();
      const classId = draft.classId.trim();
      const target = kind === 'class' ? classId : siteId;
      if (!target)
        throw new Error(
          kind === 'class' ? 'Choose a class.' : 'Choose a site.',
        );
      const expires = draft.expiresAt.trim();
      return unwrap(
        await client.POST('/api/v1/organizations/{organizationId}/go-links', {
          headers,
          params: { path: { organizationId } },
          body: {
            code: draft.code.trim(),
            title: draft.title.trim(),
            siteId: kind === 'class' ? null : siteId,
            classId: kind === 'class' ? classId : null,
            startsAt: localDateTimeInstant(draft.startsAt),
            expiresAt: expires ? localDateTimeInstant(expires) : null,
            idempotencyKey,
          },
        }),
      );
    },
    refresh: [links.refetch],
  });
  const pending = transition.pending || createForm.command?.kind === 'pending';
  const picker = (key: 'siteId' | 'classId', scopeKind: 'site' | 'class') => (
    <ScopeSelector
      id=""
      value={createForm.draft[key]}
      onChange={(value) =>
        createForm.onDraftChange({ ...createForm.draft, [key]: value })
      }
      disabled={pending}
      organizationId={organizationId}
      scopeKind={scopeKind}
    />
  );

  return (
    <ManagedGoLinksView
      frameId="main-content"
      directory={{
        organizationSettingsHref: `/organizations/${organizationId}/settings`,
        canManage,
        query: search,
        onQueryChange: setSearch,
        links: queryView(links, 'Loading Go Links.'),
        items: (links.data?.items ?? []).map((link) =>
          linkRow(link, organizationId),
        ),
        onRetry: () => void links.refetch(),
        incomplete: !!links.data?.nextCursor,
        onAction,
        command: commandState(
          transition,
          actionAccepted[lastAction],
          'The link was not changed.',
        ),
        createForm: {
          ...createForm,
          controls: {
            siteId: picker('siteId', 'site'),
            classId: picker('classId', 'class'),
          },
        },
      }}
    />
  );
}
