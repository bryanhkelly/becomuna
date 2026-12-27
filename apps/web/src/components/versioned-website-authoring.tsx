import { Notice, Panel } from '@becomuna/brentwood';
import { OperationForm, formText } from './operation-form.js';
import { choiceField } from './record-choice.js';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { buildVersionedBrand } from '../lib/versioned-website-draft.js';
import type { paths } from '@becomuna/sdk';

type SiteScope = {
  organizationId: string;
  operationId: string;
  siteId: string;
};

type LaunchTarget = {
  organizationId: string;
  operationId: string;
  siteId: string;
  launchId: string;
};

const fromBriefPath =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/websites/{websiteId}/revisions/from-brief' as const;

export interface VersionedTemplateOption {
  value: string;
  label: string;
  contract: Record<string, unknown>;
}

export function VersionedBrandForm({
  scope,
  onCreated,
}: {
  scope: SiteScope;
  onCreated: (versionId: string) => void;
}) {
  const { client } = useScopedSdk();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  return (
    <Panel title="Versioned website brand">
      <OperationForm
        fields={[
          { name: 'name', label: 'Brand name', required: true },
          { name: 'primary', label: 'Primary link color', required: true },
          { name: 'surface', label: 'Background color', required: true },
          { name: 'ink', label: 'Text color', required: true },
          {
            name: 'font',
            label: 'Typography',
            type: 'select',
            required: true,
            options: [
              { value: 'serif', label: 'Editorial serif' },
              { value: 'sans', label: 'Sans serif' },
            ],
          },
          choiceField(
            { name: 'parent', label: 'Based on (optional)' },
            scope.organizationId,
            'brand_version',
          ),
        ]}
        submitLabel="Publish versioned brand"
        onSubmit={async (values) => {
          const result = unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/brands',
              {
                headers,
                params: { path: scope },
                body: {
                  name: formText(values['name']).trim(),
                  tokens: buildVersionedBrand(values),
                  parentVersionId: formText(values['parent']).trim() || null,
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              },
            ),
          );
          onCreated(result.versionId);
          return result;
        }}
      />
    </Panel>
  );
}

export function VersionedWebsiteDraftForm({
  launch,
  scope,
  websiteId,
  brandVersionId,
  briefRevision,
  generationReady,
  templates,
  onCreated,
}: {
  launch: LaunchTarget;
  scope: SiteScope;
  websiteId: string;
  brandVersionId: string;
  briefRevision: number;
  generationReady: boolean;
  templates: VersionedTemplateOption[];
  onCreated: (revisionId: string) => void;
}) {
  const { client } = useScopedSdk();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  type FromBriefBody =
    paths[typeof fromBriefPath]['post']['requestBody']['content']['application/json'];
  return (
    <Panel title="Versioned website draft from Launch brief">
      <Notice tone="info">
        Public website content is compiled on the server from the persisted
        Website &amp; Brand brief (revision {briefRevision}). Edit the brief in
        Launch Studio; do not re-enter public copy here.
      </Notice>
      {!generationReady ? (
        <Notice tone="attention">
          The brief is not ready for compilation. Resolve missing, unknown or
          undecided required fields in Launch Studio first.
        </Notice>
      ) : null}
      <OperationForm
        draftKey={`${briefRevision}:${brandVersionId}`}
        fields={[
          {
            name: 'templateVersionId',
            label: 'Installed design pack',
            type: 'select',
            options: templates.map(({ value, label }) => ({ value, label })),
            required: true,
          },
          choiceField(
            {
              name: 'brandVersionId',
              label: 'Brand',
              initialValue: brandVersionId,
              required: true,
            },
            scope.organizationId,
            'brand_version',
          ),
        ]}
        submitLabel="Compile draft from brief"
        onSubmit={async (values) => {
          if (!generationReady) {
            throw new Error(
              'Complete the Website & Brand brief before compiling a draft.',
            );
          }
          const body: FromBriefBody = {
            templateVersionId: formText(values['templateVersionId']),
            brandVersionId: formText(values['brandVersionId']).trim(),
            briefRevision,
            idempotencyKey: formText(values['idempotencyKey']),
          };
          const result = unwrap(
            await client.POST(fromBriefPath, {
              headers,
              params: { path: { ...launch, websiteId } },
              body,
            }),
          );
          onCreated(result.id);
          return result;
        }}
      />
    </Panel>
  );
}
