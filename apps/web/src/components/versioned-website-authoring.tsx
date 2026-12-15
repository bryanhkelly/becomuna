import { Notice, Panel } from '@becomuna/brentwood';
import { OperationForm, formText } from './operation-form.js';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  buildVersionedBrand,
  buildVersionedWebsite,
} from '../lib/versioned-website-draft.js';

type SiteScope = {
  organizationId: string;
  operationId: string;
  siteId: string;
};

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
          {
            name: 'parent',
            label: 'Parent brand version reference (optional)',
          },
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
  scope,
  websiteId,
  brandVersionId,
  templates,
  onCreated,
}: {
  scope: SiteScope;
  websiteId: string;
  brandVersionId: string;
  templates: VersionedTemplateOption[];
  onCreated: (revisionId: string) => void;
}) {
  const { client } = useScopedSdk();
  const headers = { 'x-becomuna-organization': scope.organizationId };
  return (
    <Panel title="Versioned website draft">
      <Notice tone="info">
        Use an installed design pack and a versioned brand. Enter only text
        intended for public review. Program names here are plans, not published
        offerings. Forms, registration, and contributor releases are managed
        separately.
      </Notice>
      <OperationForm
        draftKey={brandVersionId}
        fields={[
          {
            name: 'templateVersionId',
            label: 'Installed design pack',
            type: 'select',
            options: templates.map(({ value, label }) => ({ value, label })),
            required: true,
          },
          {
            name: 'brandVersionId',
            label: 'Versioned brand reference',
            initialValue: brandVersionId,
            required: true,
          },
          { name: 'identity', label: 'Institution name', required: true },
          { name: 'headline', label: 'Headline', required: true },
          {
            name: 'summary',
            label: 'Introduction',
            type: 'textarea',
            required: true,
          },
          { name: 'about', label: 'About', type: 'textarea', required: true },
          {
            name: 'audience',
            label: 'Who we serve',
            type: 'textarea',
            required: true,
          },
          {
            name: 'programs',
            label: 'Planned programs (one per line)',
            type: 'textarea',
          },
          {
            name: 'contact',
            label: 'Public contact',
            type: 'textarea',
            required: true,
          },
        ]}
        submitLabel="Create versioned website draft"
        onSubmit={async (values) => {
          const template = templates.find(
            (item) => item.value === values['templateVersionId'],
          );
          if (!template) throw new Error('Select an available design pack.');
          const result = unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
              {
                headers,
                params: { path: { ...scope, websiteId } },
                body: {
                  templateVersionId: template.value,
                  brandVersionId: formText(values['brandVersionId']).trim(),
                  content: buildVersionedWebsite(
                    values,
                    template.contract,
                    websiteId,
                  ),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              },
            ),
          );
          onCreated(result.id);
          return result;
        }}
      />
    </Panel>
  );
}
