import {
  EmptyState,
  Notice,
  Panel,
  QueryState,
  RecordFacts,
  Stack,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  classLinkActions,
  classLinkWindow,
  validManagedCode,
} from '../lib/managed-link.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { applicationUrl } from '../lib/share.js';
import { OperationForm, formText } from './operation-form.js';
import { ShareLinkActions } from './share-actions.js';

/** Paused, revoked and expired links do not open registration, so they are not offered for sharing. */
function shareableLinkState(state: string): boolean {
  return state === 'active' || state === 'scheduled';
}

function RegistrationLinkValue({
  code,
  title,
  shareable,
}: {
  code: string;
  title: string;
  shareable: boolean;
}) {
  const url = applicationUrl(`/go/${code}`);
  return (
    <Stack gap="compact">
      <Link to={`/go/${code}`}>{url}</Link>
      {shareable ? (
        <ShareLinkActions
          url={url}
          title={title}
          text={`Register for ${title}`}
          copyLabel="Copy registration link"
        />
      ) : null}
    </Stack>
  );
}

export function ClassRegistrationLink({
  classId,
  title,
}: {
  classId: string;
  title: string;
}) {
  const {
    client,
    context: { organizationId },
    organizationHeaders,
    scopeKey,
    session,
  } = useScopedSdk();
  const workspace = session?.workspace;
  const allowed =
    workspace?.state === 'resolved' &&
    workspace.organizationId === organizationId &&
    !workspace.siteScoped &&
    workspace.capabilities.includes('manage_organization');
  const links = useSdkQuery(
    `${scopeKey}:class-registration-links:${classId}`,
    async (signal) => {
      if (!allowed || !organizationId)
        return { items: [], complete: true, nextCursor: null };
      return iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/go-links',
              {
                headers: organizationHeaders,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 10, signal },
      );
    },
  );
  if (!allowed) return null;
  const records = (links.data?.items ?? []).filter(
    (link) =>
      link.kind === 'class' && link.classId === classId && link.siteId === null,
  );
  return (
    <Panel
      title="Share registration"
      description="Create a link for your website or invitation. The link does not open registration or change who can enroll."
    >
      <Stack>
        <OperationForm
          fields={[
            {
              name: 'code',
              label: 'Link code',
              description: 'Use 6–80 letters, numbers, hyphens or underscores.',
              required: true,
            },
            {
              name: 'startsAt',
              label: 'Available from (local time)',
              type: 'datetime-local',
              required: true,
            },
            {
              name: 'expiresAt',
              label: 'Expires (optional, local time)',
              type: 'datetime-local',
            },
          ]}
          submitLabel="Create registration link"
          successLabel="Registration link created."
          onSubmit={async (values) => {
            const code = formText(values.code).trim();
            if (!validManagedCode(code))
              throw new Error('Enter a valid link code.');
            const windowDates = classLinkWindow(
              formText(values.startsAt),
              formText(values.expiresAt),
            );
            if (
              windowDates.expiresAt &&
              Date.parse(windowDates.expiresAt) <= Date.now()
            )
              throw new Error('Choose a future expiration.');
            const record = unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/go-links',
                {
                  headers: organizationHeaders,
                  params: { path: { organizationId } },
                  body: {
                    code,
                    title: Array.from(title).slice(0, 200).join(''),
                    classId,
                    siteId: null,
                    ...windowDates,
                    idempotencyKey: values.idempotencyKey,
                  },
                },
              ),
            );
            return { ...record, code };
          }}
          refresh={[links.refetch]}
          renderResult={({ code }) => (
            // A new link has a future or open window, so it is active or scheduled.
            <RegistrationLinkValue code={code} title={title} shareable />
          )}
        />
        <QueryState
          loading={links.loading ? 'Loading registration links.' : undefined}
          error={links.error instanceof Error ? links.error.message : undefined}
          onRetry={() => void links.refetch()}
        >
          {links.data?.complete === false ? (
            <Notice tone="attention">
              Only the first part of the organization link directory was loaded.
              Additional links may exist.
            </Notice>
          ) : null}
          {links.data && records.length === 0 && links.data.complete ? (
            <EmptyState
              title="No registration links yet"
              description="Create a link above, then copy or share it on your website, flyers and invitations."
              kind="first-use"
            />
          ) : null}
          {records.map((record) => (
            <Panel key={record.id} title={record.title}>
              <RecordFacts
                label="Registration link"
                columns={2}
                items={[
                  {
                    id: 'url',
                    label: 'Link',
                    value: (
                      <RegistrationLinkValue
                        code={record.code}
                        title={record.title}
                        shareable={shareableLinkState(record.state)}
                      />
                    ),
                  },
                  { id: 'state', label: 'Status', value: record.state },
                  {
                    id: 'start',
                    label: 'Available from',
                    value: formatDateTime(record.startsAt),
                  },
                  {
                    id: 'expiry',
                    label: 'Expires',
                    value: formatDateTime(record.expiresAt, {
                      empty: 'No expiration',
                    }),
                  },
                  {
                    id: 'revoked',
                    label: 'Revoked',
                    value: formatDateTime(record.revokedAt, {
                      empty: 'Not revoked',
                    }),
                  },
                ]}
              />
              {classLinkActions(record.state).length > 0 ? (
                <OperationForm
                  draftKey={`${record.id}:${record.state}`}
                  fields={[
                    {
                      name: 'action',
                      label: 'Change link status',
                      type: 'select',
                      required: true,
                      options: classLinkActions(record.state).map((action) => ({
                        value: action,
                        label:
                          action === 'pause'
                            ? 'Pause'
                            : action === 'resume'
                              ? 'Resume'
                              : 'Revoke permanently',
                      })),
                    },
                    {
                      name: 'confirm',
                      label: 'Confirm link status change',
                      type: 'checkbox',
                      validate: (value) =>
                        value === true ? undefined : 'Confirm before applying.',
                    },
                  ]}
                  submitLabel="Update link"
                  onSubmit={async (values) => {
                    const action = classLinkActions(record.state).find(
                      (candidate) => candidate === formText(values.action),
                    );
                    if (!action)
                      throw new Error('Choose an available transition.');
                    return unwrap(
                      await client.POST(
                        '/api/v1/organizations/{organizationId}/go-links/{linkId}/transitions',
                        {
                          headers: organizationHeaders,
                          params: {
                            path: { organizationId, linkId: record.id },
                          },
                          body: { action },
                        },
                      ),
                    );
                  }}
                  refresh={[links.refetch]}
                />
              ) : null}
            </Panel>
          ))}
        </QueryState>
      </Stack>
    </Panel>
  );
}
