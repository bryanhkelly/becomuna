import { Notice, Typography } from '@becomuna/brentwood';
import { useDebounced } from '../lib/use-debounced.js';
import { WebsiteContent } from './website-content.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { designPackKind } from '../lib/website-studio.js';

type SiteScope = {
  organizationId: string;
  operationId: string;
  siteId: string;
};

/** A short, stable key for one rendering request. */
function requestKey(value: string) {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1)
    hash = (hash * 33) ^ value.charCodeAt(index);
  return (hash >>> 0).toString(36) + ':' + value.length.toString(36);
}

/**
 * An unsaved design-pack draft rendered by the API's pinned renderer: the
 * studio's wireframes and live preview. Edits settle briefly before the next
 * request, and nothing is stored.
 */
export function WebsiteDraftRendering({
  scope,
  templateVersionId,
  brandTokens,
  content,
  viewport = 'desktop',
}: {
  scope: SiteScope;
  templateVersionId: string;
  brandTokens: Record<string, unknown>;
  content: Record<string, unknown>;
  viewport?: 'desktop' | 'mobile';
}) {
  const { client, scopeKey } = useScopedSdk();
  const body = useDebounced(
    JSON.stringify({ templateVersionId, brandTokens, content }),
    400,
  );
  const rendering = useSdkQuery(
    `${scopeKey}:website-draft-rendering:${scope.siteId}:${requestKey(body)}`,
    async (signal) =>
      unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/website-draft-renderings',
          {
            headers: { 'x-becomuna-organization': scope.organizationId },
            signal,
            params: { path: scope },
            body: JSON.parse(body) as {
              templateVersionId: string;
              brandTokens: Record<string, unknown>;
              content: Record<string, unknown>;
            },
          },
        ),
      ),
  );
  if (rendering.error) {
    return <Notice tone="danger">This design could not be drawn.</Notice>;
  }
  if (!rendering.data) {
    return (
      <Typography as="p" tone="muted">
        Drawing the design.
      </Typography>
    );
  }
  const website = (
    <WebsiteContent
      content={{ renderedWebsite: rendering.data }}
      brandTokens={brandTokens}
      templateContract={{ kind: designPackKind }}
      media={[]}
    />
  );
  return viewport === 'mobile' ? (
    <div className="website-mobile-frame">{website}</div>
  ) : (
    website
  );
}
