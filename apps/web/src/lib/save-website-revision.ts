import { unwrap } from './api.js';
import type { useScopedSdk } from './use-scoped-sdk.js';

type SiteScope = {
  organizationId: string;
  operationId: string;
  siteId: string;
};

/**
 * Save a website: the website on first save, a brand version when its tokens
 * changed, then an immutable revision. Each step keeps its own key, so a
 * retry of the same save repeats none of them.
 */
export async function saveWebsiteRevision(
  client: ReturnType<typeof useScopedSdk>['client'],
  scope: SiteScope,
  input: {
    websiteId: string;
    websiteName: string;
    templateVersionId: string;
    brand: (websiteId: string) => Record<string, unknown>;
    content: (websiteId: string) => Record<string, unknown>;
    latest?:
      | { brandVersionId: string; brandTokens: Record<string, unknown> }
      | undefined;
  },
  idempotencyKey: string,
): Promise<{ websiteId: string; revisionId: string }> {
  const headers = { 'x-becomuna-organization': scope.organizationId };
  const id =
    input.websiteId ||
    unwrap(
      await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
        {
          headers,
          params: { path: scope },
          body: {
            name: input.websiteName,
            idempotencyKey: idempotencyKey + ':website',
          },
        },
      ),
    ).id;
  const tokens = input.brand(id);
  const { latest } = input;
  const brandVersionId =
    latest && JSON.stringify(latest.brandTokens) === JSON.stringify(tokens)
      ? latest.brandVersionId
      : unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/brands',
            {
              headers,
              params: { path: scope },
              body: {
                name: input.websiteName + ' website',
                tokens,
                parentVersionId: latest?.brandVersionId ?? null,
                idempotencyKey: idempotencyKey + ':brand',
              },
            },
          ),
        ).versionId;
  const revision = unwrap(
    await client.POST(
      '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
      {
        headers,
        params: { path: { ...scope, websiteId: id } },
        body: {
          templateVersionId: input.templateVersionId,
          brandVersionId,
          content: input.content(id),
          idempotencyKey: idempotencyKey + ':revision',
        },
      },
    ),
  );
  return { websiteId: id, revisionId: revision.id };
}
