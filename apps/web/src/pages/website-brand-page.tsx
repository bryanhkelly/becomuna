import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';
import {
  ActionDialog,
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { WebsiteContent } from '../components/website-content.js';
import {
  VersionedBrandForm,
  VersionedWebsiteDraftForm,
  type VersionedTemplateOption,
} from '../components/versioned-website-authoring.js';
import { isVersionedWebsiteTemplate } from '../lib/versioned-website-draft.js';
import {
  ReleasedContributorPicker,
  websiteContributorReferences,
} from '../components/released-contributor-picker.js';
import { OperationForm, formText } from '../components/operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type SiteScope = {
  organizationId: string;
  operationId: string;
  siteId: string;
};

function textList(value: unknown): string[] {
  return formText(value)
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function WebsiteBrandPage() {
  const { organizationId = '', operationId = '', siteId = '' } = useParams();
  const { scopeKey } = useSession();
  return (
    <WebsiteBrand
      key={`${scopeKey}:${organizationId}:${operationId}:${siteId}`}
      scope={{ organizationId, operationId, siteId }}
    />
  );
}

function WebsiteBrand({ scope }: { scope: SiteScope }) {
  const { client, scopeKey } = useScopedSdk();
  const [searchParams] = useSearchParams();
  const launchId = searchParams.get('launchId') ?? '';
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const launchStreamPath =
    '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/workstreams/{workstream}' as const;
  const websiteBrief = useSdkQuery(
    `${scopeKey}:website-brief:${launchId || 'none'}`,
    async (signal) => {
      if (!launchId) return null;
      return unwrap(
        await client.GET(launchStreamPath, {
          headers,
          signal,
          params: {
            path: { ...scope, launchId, workstream: 'website_brand' },
          },
        }),
      );
    },
  );
  const [websiteId, setWebsiteId] = useState('');
  const [brandVersionId, setBrandVersionId] = useState('');
  const [versionedBrandId, setVersionedBrandId] = useState('');
  const templates = useSdkQuery(
    `${scopeKey}:website-brand:templates`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/website-templates', { headers, signal }),
      ),
  );

  const available = templates.data ?? [];
  const versionedTemplates = available
    .filter((template) => isVersionedWebsiteTemplate(template.contract))
    .map((template) => ({
      value: template.versionId,
      label: template.name,
      contract: template.contract,
    }));
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Launch Studio"
        title="Website & Brand"
        subtitle="Create immutable brand and website revisions, review them, and publish authorized versions."
      />
      <nav aria-label="Website navigation" className="action-row">
        <Link
          to={`/organizations/${scope.organizationId}/sites/${scope.siteId}/launch`}
        >
          Site launch
        </Link>
        {launchId ? (
          <Link
            to={`/organizations/${scope.organizationId}/operations/${scope.operationId}/sites/${scope.siteId}/launches/${launchId}`}
          >
            Launch brief workspace
          </Link>
        ) : (
          <Notice tone="attention">
            Open Website &amp; Brand from Launch Studio so drafts compile from
            the persisted brief, not duplicate form fields.
          </Notice>
        )}
        <Link to="/website-templates">Website templates</Link>
      </nav>
      <Panel title="Brand identity">
        <OperationForm
          fields={[
            { name: 'name', label: 'Brand name', required: true },
            {
              name: 'primary',
              label: 'Primary color (hex)',
              required: true,
            },
            {
              name: 'secondary',
              label: 'Secondary color (hex)',
              required: true,
            },
            {
              name: 'heading',
              label: 'Heading font',
              initialValue: 'system-ui',
              required: true,
            },
            {
              name: 'body',
              label: 'Body font',
              initialValue: 'system-ui',
              required: true,
            },
            {
              name: 'parent',
              label: 'Parent brand version reference (optional)',
            },
          ]}
          submitLabel="Publish brand version"
          onSubmit={async (values) => {
            const primary = formText(values['primary']).trim();
            const secondary = formText(values['secondary']).trim();
            if (
              ![primary, secondary].every((color) =>
                /^#[0-9a-f]{6}$/i.test(color),
              )
            ) {
              throw new Error('Enter six-digit hexadecimal brand colors.');
            }
            const record = unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/brands',
                {
                  headers,
                  params: { path: scope },
                  body: {
                    name: formText(values['name']).trim(),
                    tokens: {
                      colors: { primary, secondary },
                      typography: {
                        heading: formText(values['heading']).trim(),
                        body: formText(values['body']).trim(),
                      },
                    },
                    parentVersionId: formText(values['parent']).trim() || null,
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                },
              ),
            );
            setBrandVersionId(record.versionId);
            return record;
          }}
        />
      </Panel>
      {versionedTemplates.length ? (
        <VersionedBrandForm scope={scope} onCreated={setVersionedBrandId} />
      ) : null}
      <Panel title="Create website">
        <OperationForm
          fields={[{ name: 'name', label: 'Website name', required: true }]}
          submitLabel="Create website"
          onSubmit={async (values) => {
            const record = unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
                {
                  headers,
                  params: { path: scope },
                  body: {
                    name: formText(values['name']).trim(),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                },
              ),
            );
            setWebsiteId(record.id);
            return record;
          }}
        />
      </Panel>
      <Panel
        title="Open existing website"
        description="Website directory discovery is not yet provided by the canonical API. Verify an existing reference before opening it."
      >
        <OperationForm
          fields={[
            { name: 'websiteId', label: 'Website reference', required: true },
          ]}
          submitLabel="Open website"
          onSubmit={async (values) => {
            const id = formText(values['websiteId']).trim();
            const result = unwrap(
              await client.GET(
                '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publications',
                {
                  headers,
                  params: {
                    path: { ...scope, websiteId: id },
                    query: { limit: 1 },
                  },
                },
              ),
            );
            setWebsiteId(id);
            return { websiteId: id, publicationRead: result.items.length };
          }}
        />
      </Panel>
      {websiteId ? (
        <WebsiteRevision
          key={websiteId}
          scope={scope}
          launchId={launchId}
          websiteId={websiteId}
          brandVersionId={brandVersionId}
          versionedBrandId={versionedBrandId}
          briefRevision={websiteBrief.data?.briefRevision ?? 0}
          briefGenerationReady={
            websiteBrief.data?.generation?.ready ?? false
          }
          versionedTemplates={versionedTemplates}
          templates={available
            .filter(
              (template) => !isVersionedWebsiteTemplate(template.contract),
            )
            .map((template) => ({
              value: template.versionId,
              label: template.name,
            }))}
        />
      ) : null}
      <QueryState
        loading={templates.loading ? 'Loading templates.' : undefined}
        error={
          templates.error instanceof Error ? templates.error.message : undefined
        }
        onRetry={() => void templates.refetch()}
        isEmpty={!templates.loading && templates.data?.length === 0}
        empty={<EmptyState title="No available templates" kind="records" />}
      >
        <p>
          {templates.data?.length ?? 0} published template versions available.
        </p>
      </QueryState>
    </PageFrame>
  );
}

function WebsiteRevision({
  scope,
  launchId,
  websiteId,
  brandVersionId,
  versionedBrandId,
  briefRevision,
  briefGenerationReady,
  versionedTemplates,
  templates,
}: {
  scope: SiteScope;
  launchId: string;
  websiteId: string;
  brandVersionId: string;
  versionedBrandId: string;
  briefRevision: number;
  briefGenerationReady: boolean;
  versionedTemplates: VersionedTemplateOption[];
  templates: { value: string; label: string }[];
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const path = { ...scope, websiteId };
  const [revisionId, setRevisionId] = useState('');
  const publications = useSdkQuery(
    `${scopeKey}:website:${websiteId}:publications`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publications',
          { headers, signal, params: { path, query: { limit: 50 } } },
        ),
      ),
  );
  return (
    <>
      <Panel title="Website revision">
        <p>Website reference: {websiteId}</p>
        {templates.length ? (
          <OperationForm
            key={brandVersionId}
            fields={[
              {
                name: 'templateVersionId',
                label: 'Template',
                type: 'select',
                options: templates,
                required: true,
              },
              {
                name: 'brandVersionId',
                label: 'Brand version reference',
                initialValue: brandVersionId,
                required: true,
              },
              { name: 'identity', label: 'Site identity', required: true },
              {
                name: 'about',
                label: 'About',
                type: 'textarea',
                required: true,
              },
              {
                name: 'programs',
                label: 'Programs (one per line)',
                type: 'textarea',
              },
              {
                name: 'audiences',
                label: 'Audiences (one per line)',
                type: 'textarea',
              },
              {
                name: 'featuredProfileSelections',
                label: 'Featured faculty and contributors',
                renderControl: (props) => (
                  <ReleasedContributorPicker {...props} scope={path} />
                ),
              },
              { name: 'contact', label: 'Public contact', required: true },
              {
                name: 'actions',
                label: 'Local action paths (one per line)',
                type: 'textarea',
              },
            ]}
            submitLabel="Create draft revision"
            onSubmit={async (values) => {
              const actions = textList(values['actions']);
              if (actions.some((action) => !/^\/(?!\/)[^\\]*$/.test(action))) {
                throw new Error('Action paths must be local website paths.');
              }
              const record = unwrap(
                await client.POST(
                  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
                  {
                    headers,
                    params: { path },
                    body: {
                      templateVersionId: formText(values['templateVersionId']),
                      brandVersionId: formText(values['brandVersionId']).trim(),
                      content: {
                        identity: formText(values['identity']),
                        about: formText(values['about']),
                        programs: textList(values['programs']),
                        audiences: textList(values['audiences']),
                        featuredProfileSelections: websiteContributorReferences(
                          values['featuredProfileSelections'],
                        ),
                        contact: formText(values['contact']),
                        actions,
                      },
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  },
                ),
              );
              setRevisionId(record.id);
              return record;
            }}
          />
        ) : (
          <p>No legacy templates are available.</p>
        )}
      </Panel>
      {versionedTemplates.length && launchId && briefRevision > 0 ? (
        <VersionedWebsiteDraftForm
          launch={{ ...scope, launchId }}
          scope={scope}
          websiteId={websiteId}
          brandVersionId={versionedBrandId}
          briefRevision={briefRevision}
          generationReady={briefGenerationReady}
          templates={versionedTemplates}
          onCreated={setRevisionId}
        />
      ) : versionedTemplates.length ? (
        <Notice tone="attention">
          Link this page from Launch Studio to compile a versioned draft from
          the persisted brief.
        </Notice>
      ) : null}
      <WebsitePreview
        key={revisionId}
        scope={scope}
        websiteId={websiteId}
        revisionId={revisionId}
      />
      <Panel title="Review and approve revision">
        <OperationForm
          key={revisionId}
          fields={[
            {
              name: 'revisionId',
              label: 'Revision reference',
              initialValue: revisionId,
              required: true,
            },
            {
              name: 'evidenceId',
              label: 'Review evidence reference (optional)',
            },
            {
              name: 'confirmed',
              label: 'Confirm review and approval',
              type: 'checkbox',
            },
          ]}
          submitLabel="Approve revision"
          onSubmit={async (values) => {
            if (!values['confirmed']) throw new Error('Confirm review first.');
            return unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/approval',
                {
                  headers,
                  params: {
                    path: {
                      ...path,
                      revisionId: formText(values['revisionId']).trim(),
                    },
                  },
                  body: {
                    evidenceId: formText(values['evidenceId']).trim() || null,
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                },
              ),
            );
          }}
        />
      </Panel>
      <Panel title="Publish approved revision">
        <OperationForm
          key={revisionId}
          fields={[
            {
              name: 'revisionId',
              label: 'Revision reference',
              initialValue: revisionId,
              required: true,
            },
            {
              name: 'confirmed',
              label: 'Confirm public publication',
              type: 'checkbox',
            },
          ]}
          submitLabel="Publish website"
          onSubmit={async (values) => {
            if (!values['confirmed'])
              throw new Error('Confirm publication first.');
            return unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/publication',
                {
                  headers,
                  params: {
                    path: {
                      ...path,
                      revisionId: formText(values['revisionId']).trim(),
                    },
                  },
                  body: { idempotencyKey: formText(values['idempotencyKey']) },
                },
              ),
            );
          }}
          refresh={[publications.refetch]}
        />
      </Panel>
      <WebsiteDistribution scope={scope} websiteId={websiteId} />
      <Panel title="Publication history">
        <QueryState
          loading={publications.loading ? 'Loading publications.' : undefined}
          error={
            publications.error instanceof Error
              ? publications.error.message
              : undefined
          }
          onRetry={() => void publications.refetch()}
          isEmpty={
            !publications.loading && publications.data?.items.length === 0
          }
          empty={<EmptyState title="No publications" kind="records" />}
        >
          <ul className="workspace-list">
            {publications.data?.items.map((item) => (
              <li key={item.id}>
                <strong>Revision {item.revision}</strong>
                <span>{item.withdrawnAt ? 'Withdrawn' : 'Published'}</span>
                <small>{formatDateTime(item.publishedAt)}</small>
              </li>
            ))}
          </ul>
          {publications.data?.nextCursor ? (
            <p>Showing the first 50 publication records.</p>
          ) : null}
        </QueryState>
      </Panel>
      <Panel title="Withdraw publication">
        <OperationForm
          fields={[
            {
              name: 'confirmed',
              label: 'Confirm withdrawal from public access',
              type: 'checkbox',
            },
          ]}
          submitTone="danger"
          submitLabel="Withdraw website"
          onSubmit={async (values) => {
            if (!values['confirmed'])
              throw new Error('Confirm withdrawal first.');
            return unwrap(
              await client.DELETE(
                '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publication',
                { headers, params: { path } },
              ),
            );
          }}
          refresh={[publications.refetch]}
        />
      </Panel>
    </>
  );
}

type PreviewGrant = {
  id: string;
  token: string;
  expiresAt: string;
};

function WebsitePreview({
  scope,
  websiteId,
  revisionId,
}: {
  scope: SiteScope;
  websiteId: string;
  revisionId: string;
}) {
  const { context, client } = useApiContext();
  const publicClient = useMemo(
    () => createApi({ ...context, accessToken: '' }),
    [context],
  );
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const path = { ...scope, websiteId };
  const [grant, setGrant] = useState<PreviewGrant>();
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [preview, setPreview] = useState<{
    content: Record<string, unknown>;
    brandTokens: Record<string, unknown>;
    templateContract: Record<string, unknown>;
    media: { purpose: string; url: string; contentType: string }[];
  }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  async function readPreview(current: PreviewGrant) {
    setPreview(undefined);
    setError(undefined);
    setLoading(true);
    try {
      const record = unwrap(
        await publicClient.GET('/api/v1/public/website-preview', {
          headers: { 'x-becomuna-preview-token': current.token },
          cache: 'no-store',
        }),
      );
      setPreview(record);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Preview unavailable.',
      );
    } finally {
      setLoading(false);
    }
  }
  async function revoke() {
    if (!grant || loading) {
      return;
    }
    setLoading(true);
    setError(undefined);
    setPreview(undefined);
    try {
      unwrap(
        await client.DELETE(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/preview-grants/{grantId}',
          { headers, params: { path: { ...path, grantId: grant.id } } },
        ),
      );
      setGrant(undefined);
      setConfirmRevoke(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Revocation failed.');
    } finally {
      setLoading(false);
    }
  }
  return (
    <Panel
      title="Private preview"
      description="A purpose-bound grant resolves a specific revision without using the signed-in session. The preview token is held only in memory."
    >
      <OperationForm
        fields={[
          {
            name: 'revisionId',
            label: 'Revision reference',
            initialValue: revisionId,
            required: true,
          },
          {
            name: 'expiresAt',
            label: 'Preview expiration (local time)',
            type: 'datetime-local',
            required: true,
          },
        ]}
        submitLabel="Create preview grant"
        onSubmit={async (values) => {
          const expiration = new Date(formText(values['expiresAt']));
          if (
            !Number.isFinite(expiration.getTime()) ||
            expiration.getTime() <= Date.now()
          ) {
            throw new Error('Choose a future expiration.');
          }
          const record = unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/preview-grants',
              {
                headers,
                params: {
                  path: {
                    ...path,
                    revisionId: formText(values['revisionId']).trim(),
                  },
                },
                body: {
                  expiresAt: expiration.toISOString(),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              },
            ),
          );
          setGrant(record);
          await readPreview(record);
          return { grantId: record.id, expiresAt: record.expiresAt };
        }}
      />
      {grant ? (
        <div className="action-row">
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => void readPreview(grant)}
          >
            Refresh private preview
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={loading}
            onClick={() => setConfirmRevoke(true)}
          >
            Revoke preview
          </Button>
        </div>
      ) : null}
      <ActionDialog
        open={confirmRevoke}
        title="Revoke this preview grant?"
        description="The current preview link will no longer grant access."
        confirmLabel="Revoke preview"
        destructive
        pending={loading}
        onConfirm={() => void revoke()}
        onClose={() => setConfirmRevoke(false)}
      >
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </ActionDialog>
      <QueryState
        loading={loading ? 'Checking preview authorization.' : undefined}
        error={error}
      >
        {preview ? <WebsiteContent {...preview} /> : null}
      </QueryState>
    </Panel>
  );
}

function WebsiteDistribution({
  scope,
  websiteId,
}: {
  scope: SiteScope;
  websiteId: string;
}) {
  const { client } = useApiContext();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const path = { ...scope, websiteId };
  const [linkId, setLinkId] = useState('');
  const [linkCode, setLinkCode] = useState('');
  return (
    <>
      <Panel
        title="Website domain"
        description="Request a hostname. Registration does not establish ownership, DNS configuration, TLS, or domain activation."
      >
        <OperationForm
          fields={[{ name: 'hostname', label: 'Hostname', required: true }]}
          submitLabel="Request domain"
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/domains',
                {
                  headers,
                  params: { path },
                  body: {
                    hostname: formText(values['hostname']).trim().toLowerCase(),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                },
              ),
            )
          }
        />
      </Panel>
      <Panel
        title="Create Go Link"
        description="A managed code resolves only under the canonical publication and expiration rules. The API validates the destination."
      >
        <OperationForm
          fields={[
            { name: 'code', label: 'Link code', required: true },
            {
              name: 'destination',
              label: 'Local destination path',
              required: true,
            },
            {
              name: 'expiresAt',
              label: 'Expiration (optional, local time)',
              type: 'datetime-local',
            },
          ]}
          submitLabel="Create Go Link"
          onSubmit={async (values) => {
            const code = formText(values['code']).trim();
            const destination = formText(values['destination']).trim();
            const expiresAt = formText(values['expiresAt']);
            const expiration = expiresAt ? new Date(expiresAt) : null;
            if (!/^[A-Za-z0-9_-]{6,80}$/.test(code)) {
              throw new Error('Use a 6–80 character link code.');
            }
            if (
              !/^\/(learn|apply|events)\/[A-Za-z0-9/_-]+$/.test(destination)
            ) {
              throw new Error(
                'Use a local learning, application, or event path.',
              );
            }
            if (
              expiration &&
              (!Number.isFinite(expiration.getTime()) ||
                expiration.getTime() <= Date.now())
            ) {
              throw new Error('Choose a future expiration.');
            }
            const record = unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/go-links',
                {
                  headers,
                  params: { path },
                  body: {
                    code,
                    destination,
                    expiresAt: expiration?.toISOString() ?? null,
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                },
              ),
            );
            setLinkId(record.id);
            setLinkCode(record.code);
            return record;
          }}
        />
      </Panel>
      {linkCode ? (
        <Panel title="Open managed link">
          <Link to={`/go/${linkCode}`}>Test managed link</Link>
          <p>
            The destination is checked independently of this signed-in
            workspace. Publication and expiration rules still apply.
          </p>
        </Panel>
      ) : null}
      <Panel title="Revoke Go Link">
        <OperationForm
          key={linkId}
          fields={[
            {
              name: 'linkId',
              label: 'Go Link reference',
              initialValue: linkId,
              required: true,
            },
            {
              name: 'confirmed',
              label: 'Confirm revocation',
              type: 'checkbox',
            },
          ]}
          submitTone="danger"
          submitLabel="Revoke Go Link"
          onSubmit={async (values) => {
            if (!values['confirmed'])
              throw new Error('Confirm revocation first.');
            return unwrap(
              await client.DELETE(
                '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/go-links/{linkId}',
                {
                  headers,
                  params: {
                    path: {
                      ...path,
                      linkId: formText(values['linkId']).trim(),
                    },
                  },
                },
              ),
            );
          }}
        />
      </Panel>
    </>
  );
}
