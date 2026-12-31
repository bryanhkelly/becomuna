#!/usr/bin/env node
// Establish South Hayward Community University through canonical APIs.
//
// Every command runs as a signed-in person: the bearer session token is read
// from BECOMUNA_SESSION_TOKEN and is never printed. There is no direct
// database access. Reruns read back existing records and replay idempotent
// commands, so a partial run can be resumed.
//
//   node scripts/shcu-production-setup.mjs --dry-run
//   # Owner: accept platform role, establish org/operation/site/route,
//   # brand, website and draft revision; publishes once approved.
//   BECOMUNA_API_BASE_URL=... BECOMUNA_SESSION_TOKEN=<owner> \
//     SHCU_ORGANIZATION_EMAIL=... node scripts/shcu-production-setup.mjs --apply
//   # An SHCU administrator, who may be the owner:
//   BECOMUNA_API_BASE_URL=... BECOMUNA_SESSION_TOKEN=<administrator> \
//     node scripts/shcu-production-setup.mjs --approve
//   # It approves the revision that holds exactly this content. To name another,
//   # add SHCU_WEBSITE_ID and SHCU_REVISION_ID; to cite a document of the
//   # review, add SHCU_REVIEW_EVIDENCE_VERSION_ID.
//   # Owner again: --apply publishes the approved revision.
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath, URL } from 'node:url';

/**
 * Fixed identities. UUIDv5 values derived from the namespace
 * uuidv5(URL, 'https://becomuna.com/tenants/south-hayward-community-university')
 * = 6434f04c-72e8-54e5-923d-21bd313a225c, names 'organization', 'operation'
 * and 'site'. Constants so that every rerun targets the same records.
 */
export const SHCU = Object.freeze({
  namespace: '6434f04c-72e8-54e5-923d-21bd313a225c',
  platformOrganizationId: '10000000-0000-4000-8000-000000000001',
  ownerPersonId: 'fbd2760d-c528-4f66-a8ee-f7f337ef9c52',
  ownerAssignmentId: '0ec835cc-fc2a-49e8-92c3-fc8d22b7164d',
  organization: {
    id: '8b6c3b74-c9dc-5158-963b-712eff3665c3',
    name: 'South Hayward Community University',
    legalName: 'South Hayward Community University',
  },
  timezone: 'America/Los_Angeles',
  operation: {
    id: 'edf7d206-c6ec-5c31-ab7a-dd70859c5aca',
    name: 'SHCU Community Education',
    kind: 'community_learning',
  },
  site: {
    id: 'a27b1174-5fcb-59f2-8135-47dd675683d3',
    name: 'Glad Tidings Family Life Complex',
    kind: 'physical',
  },
  organizationSlug: 'shcu',
  siteSlug: 'family-life-complex',
  websiteName: 'South Hayward Community University',
  templateCode: 'adult-learning',
  // Published v1 adult-learning version verified in becomuna_v1. The seed
  // derives it as md5(template id || ':contract:v1'), so disposable databases
  // carry the same identifier.
  templateVersionId: '805b5e1e-65dd-f3d9-b4ad-6d17a79b652f',
  keys: {
    brand: 'shcu-brand-v1',
    website: 'shcu-website-v1',
  },
});

export const contentPath = fileURLToPath(
  new URL('./shcu/website-content.json', import.meta.url),
);

/** RFC 4122 name-based UUID (SHA-1). */
export function uuidV5(name, namespace = SHCU.namespace) {
  const hash = createHash('sha1')
    .update(Buffer.from(namespace.replaceAll('-', ''), 'hex'))
    .update(name)
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

const shortDigest = (value) =>
  createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, 24);

const nonEmptyText = (value) =>
  typeof value === 'string' && value.trim().length > 0 && !value.includes('\0');

/** Validate the reviewed file against the v1 adult-learning slot contract. */
export function loadSetupDocument(path = contentPath) {
  const document = JSON.parse(readFileSync(path, 'utf8'));
  const { content, brand, template } = document ?? {};
  if (template?.code !== SHCU.templateCode) {
    throw new Error(`Content targets ${String(template?.code)}.`);
  }
  for (const slot of template.requiredSlots ?? []) {
    if (!Object.hasOwn(content ?? {}, slot)) {
      throw new Error(`Content is missing required slot ${slot}.`);
    }
  }
  const textSlots = ['identity', 'about', 'contact'];
  const listSlots = ['programs', 'audiences', 'actions'];
  const known = new Set([...textSlots, ...listSlots]);
  for (const key of Object.keys(content)) {
    if (!known.has(key)) throw new Error(`Unexpected content field ${key}.`);
  }
  for (const slot of textSlots) {
    if (!nonEmptyText(content[slot]) || content[slot].length > 5000) {
      throw new Error(`Slot ${slot} must contain 1–5000 characters.`);
    }
  }
  for (const slot of listSlots) {
    const list = content[slot];
    if (
      !Array.isArray(list) ||
      list.length > 30 ||
      !list.every((item) => nonEmptyText(item) && item.length <= 500) ||
      new Set(list).size !== list.length
    ) {
      throw new Error(`Slot ${slot} must be up to 30 unique text entries.`);
    }
  }
  for (const action of content.actions) {
    if (!/^\/(?!\/)[^\\]*$/.test(action)) {
      throw new Error('Action paths must be local website paths.');
    }
  }
  if (/https?:\/\//i.test(JSON.stringify(content))) {
    throw new Error('Content must not reference external URLs.');
  }
  const colors = brand?.tokens?.colors ?? {};
  if (
    !nonEmptyText(brand?.name) ||
    ![colors.primary, colors.secondary].every((color) =>
      /^#[0-9a-f]{6}$/i.test(color ?? ''),
    )
  ) {
    throw new Error('Brand requires a name and six-digit hex colors.');
  }
  return { content, brand };
}

export class SetupError extends Error {
  constructor(step, status, body) {
    const detail =
      body && typeof body === 'object'
        ? [
            body.code,
            body.message,
            body.details?.fields && JSON.stringify(body.details.fields),
            body.correlationId && `correlation ${body.correlationId}`,
          ]
            .filter(Boolean)
            .join(' · ')
        : '';
    super(`${step} failed with HTTP ${status}${detail ? `: ${detail}` : ''}`);
    this.step = step;
    this.status = status;
    this.body = body;
  }
}

function expectOk(step, result, statuses = [200, 201]) {
  if (!statuses.includes(result.response.status)) {
    throw new SetupError(step, result.response.status, result.error);
  }
  return result.data;
}

/** Revision idempotency key: a changed payload produces a new revision. */
function revisionKeyFor(ids, { brand, content }) {
  return `shcu-revision-${shortDigest({
    templateVersionId: ids.templateVersionId,
    brand,
    content,
  })}`;
}

const launchPath =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}';

/**
 * Run (or plan) the owner setup. `client` is a generated SDK client already
 * bound to the owner's session; it is not used in dry-run mode.
 */
export async function runShcuSetup({
  client,
  dryRun,
  organizationEmail,
  log = (line) => console.log(line),
  ids = SHCU,
  document = loadSetupDocument(),
}) {
  const { content, brand } = document;
  const org = ids.organization.id;
  const orgHeaders = { 'X-Becomuna-Organization': org };
  const siteHeaders = orgHeaders;
  const scope = {
    organizationId: org,
    operationId: ids.operation.id,
    siteId: ids.site.id,
  };
  const email = organizationEmail?.trim().toLowerCase();
  if (!dryRun && (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new Error('SHCU_ORGANIZATION_EMAIL must be a real contact email.');
  }
  const settingsEventId = uuidV5(
    `organization-settings:${email ?? 'unset'}:${ids.timezone}`,
    ids.namespace,
  );
  const revisionKey = revisionKeyFor(ids, document);
  const summary = {
    organizationId: org,
    operationId: ids.operation.id,
    siteId: ids.site.id,
    organizationSlug: ids.organizationSlug,
    siteSlug: ids.siteSlug,
    templateVersionId: ids.templateVersionId,
    revisionIdempotencyKey: revisionKey,
  };
  const step = (name, detail) =>
    log(
      `${dryRun ? '[plan]' : '[run] '} ${name}${detail ? ` — ${detail}` : ''}`,
    );

  if (dryRun) {
    step(
      'POST /api/v1/role-assignments/{assignmentId}/acceptance',
      `acceptRoleAssignment ${ids.ownerAssignmentId}`,
    );
    step(
      'GET /api/v1/website-templates',
      `require ${ids.templateCode} = ${ids.templateVersionId}`,
    );
    step(
      'GET /api/v1/organizations',
      'refuse a different organization with the same name',
    );
    step('POST /api/v1/organizations', JSON.stringify(ids.organization));
    step(
      'PUT /api/v1/organizations/{organizationId}/settings',
      JSON.stringify({
        id: settingsEventId,
        email: email ?? '<SHCU_ORGANIZATION_EMAIL>',
        timezone: ids.timezone,
      }),
    );
    step(
      'POST /api/v1/organizations/{organizationId}/operations',
      JSON.stringify(ids.operation),
    );
    step(
      'POST /api/v1/organizations/{organizationId}/sites',
      JSON.stringify({
        ...ids.site,
        operationId: ids.operation.id,
        timezone: ids.timezone,
      }),
    );
    step(
      'POST /api/v1/organizations/{organizationId}/sites/{siteId}/route-identity',
      JSON.stringify({
        organizationSlug: ids.organizationSlug,
        siteSlug: ids.siteSlug,
      }),
    );
    step(
      `POST ${launchPath}/brands`,
      JSON.stringify({
        name: brand.name,
        tokens: brand.tokens,
        parentVersionId: null,
        idempotencyKey: ids.keys.brand,
      }),
    );
    step(
      `POST ${launchPath}/websites`,
      JSON.stringify({
        name: ids.websiteName,
        idempotencyKey: ids.keys.website,
      }),
    );
    step(
      `POST ${launchPath}/websites/{websiteId}/revisions`,
      JSON.stringify({
        templateVersionId: ids.templateVersionId,
        brandVersionId: '<from brand>',
        idempotencyKey: revisionKey,
        content,
      }),
    );
    step(
      `POST ${launchPath}/websites/{websiteId}/revisions/{revisionId}/approval`,
      'separate --approve run by an SHCU administrator with an evidence document version',
    );
    step(
      `POST ${launchPath}/websites/{websiteId}/revisions/{revisionId}/publication`,
      'on the owner rerun once the revision is approved',
    );
    return { ...summary, dryRun: true };
  }

  // 1. Platform operator authority (idempotent once active).
  const accepted = expectOk(
    'acceptRoleAssignment',
    await client.POST('/api/v1/role-assignments/{assignmentId}/acceptance', {
      params: { path: { assignmentId: ids.ownerAssignmentId } },
    }),
  );
  step('acceptRoleAssignment', `${accepted.assignmentId} ${accepted.state}`);

  // 2. The pinned template must be published with the expected slot contract.
  const templates = expectOk(
    'listWebsiteTemplates',
    await client.GET('/api/v1/website-templates', {}),
  );
  const template = templates.find((row) => row.code === ids.templateCode);
  if (!template || template.versionId !== ids.templateVersionId) {
    throw new Error(
      `Template ${ids.templateCode} is not published as ${ids.templateVersionId}.`,
    );
  }
  const slots = template.contract['requiredSlots'];
  if (
    !Array.isArray(slots) ||
    slots.some((slot) => !Object.hasOwn(content, slot))
  ) {
    throw new Error('Content does not satisfy the template slot contract.');
  }
  step('listWebsiteTemplates', `${template.code} ${template.versionId}`);

  // 3. Organization: read back, refuse a duplicate institution.
  const existing = await client.GET('/api/v1/organizations/{organizationId}', {
    params: { path: { organizationId: org } },
  });
  if (existing.response.status === 200) {
    if (existing.data.name !== ids.organization.name) {
      throw new Error('Organization id exists with a different name.');
    }
    step('getOrganization', `exists ${org}`);
  } else if ([403, 404].includes(existing.response.status)) {
    const visible = [];
    let cursor;
    do {
      const page = expectOk(
        'listOrganizations',
        await client.GET('/api/v1/organizations', {
          params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
        }),
      );
      visible.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    const duplicate = visible.find(
      (item) =>
        item.id !== org &&
        item.name.trim().toLowerCase() === ids.organization.name.toLowerCase(),
    );
    if (duplicate) {
      throw new Error(
        `A different organization ${duplicate.id} already uses this name.`,
      );
    }
    const created = expectOk(
      'createOrganization',
      await client.POST('/api/v1/organizations', { body: ids.organization }),
    );
    step('createOrganization', `${created.id} ${created.status}`);
  } else {
    throw new SetupError(
      'getOrganization',
      existing.response.status,
      existing.error,
    );
  }

  // 4. Organization settings.
  const settings = expectOk(
    'getOrganizationSettings',
    await client.GET('/api/v1/organizations/{organizationId}/settings', {
      headers: orgHeaders,
      params: { path: { organizationId: org } },
    }),
  );
  if (settings.email === email && settings.timezone === ids.timezone) {
    step('getOrganizationSettings', 'already current');
  } else {
    expectOk(
      'updateOrganizationSettings',
      await client.PUT('/api/v1/organizations/{organizationId}/settings', {
        headers: orgHeaders,
        params: { path: { organizationId: org } },
        body: { id: settingsEventId, email, timezone: ids.timezone },
      }),
    );
    step('updateOrganizationSettings', ids.timezone);
  }

  // 5. Operation.
  const operations = expectOk(
    'listOperations',
    await client.GET('/api/v1/organizations/{organizationId}/operations', {
      headers: orgHeaders,
      params: { path: { organizationId: org }, query: { limit: 50 } },
    }),
  );
  if (operations.items.some((item) => item.id === ids.operation.id)) {
    step('listOperations', `exists ${ids.operation.id}`);
  } else {
    const operation = expectOk(
      'createOperation',
      await client.POST('/api/v1/organizations/{organizationId}/operations', {
        headers: orgHeaders,
        params: { path: { organizationId: org } },
        body: ids.operation,
      }),
    );
    step('createOperation', `${operation.id} ${operation.kind}`);
  }

  // 6. Site.
  const site = await client.GET(
    '/api/v1/organizations/{organizationId}/sites/{siteId}',
    {
      headers: orgHeaders,
      params: { path: { organizationId: org, siteId: ids.site.id } },
    },
  );
  if (site.response.status === 200) {
    if (site.data.operationId !== ids.operation.id) {
      throw new Error('Site exists under a different operation.');
    }
    step('getSite', `exists ${ids.site.id}`);
  } else {
    const created = expectOk(
      'createSite',
      await client.POST('/api/v1/organizations/{organizationId}/sites', {
        headers: orgHeaders,
        params: { path: { organizationId: org } },
        body: {
          ...ids.site,
          operationId: ids.operation.id,
          timezone: ids.timezone,
        },
      }),
    );
    step('createSite', `${created.id} ${created.timezone}`);
  }

  // 7. Friendly route identity.
  const route = await client.GET(
    '/api/v1/site-route-identities/{organizationSlug}/{siteSlug}',
    {
      headers: orgHeaders,
      params: {
        path: {
          organizationSlug: ids.organizationSlug,
          siteSlug: ids.siteSlug,
        },
      },
    },
  );
  if (route.response.status === 200) {
    if (
      route.data.siteId !== ids.site.id ||
      route.data.organizationId !== org
    ) {
      throw new Error('The route identity belongs to another site.');
    }
    step('resolveFriendlySiteIdentity', 'already claimed');
  } else {
    const claimed = expectOk(
      'claimFriendlySiteIdentity',
      await client.POST(
        '/api/v1/organizations/{organizationId}/sites/{siteId}/route-identity',
        {
          headers: orgHeaders,
          params: { path: { organizationId: org, siteId: ids.site.id } },
          body: {
            organizationSlug: ids.organizationSlug,
            siteSlug: ids.siteSlug,
          },
        },
      ),
    );
    step(
      'claimFriendlySiteIdentity',
      `${claimed.organizationSlug}/${claimed.siteSlug}`,
    );
  }

  // 8. Brand (server-derived ids from the idempotency key; replay-safe).
  const brandVersion = expectOk(
    'publishSiteBrand',
    await client.POST(`${launchPath}/brands`, {
      headers: siteHeaders,
      params: { path: scope },
      body: {
        name: brand.name,
        tokens: brand.tokens,
        parentVersionId: null,
        idempotencyKey: ids.keys.brand,
      },
    }),
  );
  step(
    'publishSiteBrand',
    `${brandVersion.id} version ${brandVersion.versionId}`,
  );

  // 9. Website.
  const website = expectOk(
    'createLaunchWebsite',
    await client.POST(`${launchPath}/websites`, {
      headers: siteHeaders,
      params: { path: scope },
      body: { name: ids.websiteName, idempotencyKey: ids.keys.website },
    }),
  );
  step('createLaunchWebsite', `${website.id} ${website.state}`);
  const websitePath = { ...scope, websiteId: website.id };

  // 10. Revision keyed by its exact payload: changed content creates a new revision.
  const revision = expectOk(
    'createWebsiteRevision',
    await client.POST(`${launchPath}/websites/{websiteId}/revisions`, {
      headers: siteHeaders,
      params: { path: websitePath },
      body: {
        templateVersionId: ids.templateVersionId,
        brandVersionId: brandVersion.versionId,
        content,
        idempotencyKey: revisionKey,
      },
    }),
  );
  step(
    'createWebsiteRevision',
    `${revision.id} r${revision.revision} ${revision.state}`,
  );
  const revisionPath = { ...websitePath, revisionId: revision.id };
  const result = {
    ...summary,
    brandId: brandVersion.id,
    brandVersionId: brandVersion.versionId,
    websiteId: website.id,
    revisionId: revision.id,
    revision: revision.revision,
    siteRoutePath: `/o/${ids.organizationSlug}/${ids.siteSlug}`,
    websiteWorkspacePath: `/o/${ids.organizationSlug}/${ids.siteSlug}/website`,
    publicWebsitePath:
      '/public/websites/{hostname} (requires an active website domain)',
  };

  // 11. Publication. Approval is a separate decision (see
  // approveShcuRevision) that any SHCU administrator may make, the owner
  // included; it cites an organization-owned evidence document.
  if (revision.state === 'draft') {
    step(
      'approveWebsiteRevision',
      'awaiting approval (run --approve as an SHCU administrator)',
    );
    return { ...result, status: 'awaiting_approval' };
  }
  const history = expectOk(
    'listWebsitePublicationHistory',
    await client.GET(`${launchPath}/websites/{websiteId}/publications`, {
      headers: siteHeaders,
      params: { path: websitePath, query: { limit: 50 } },
    }),
  );
  const current = history.items.find(
    (item) => item.revisionId === revision.id && item.withdrawnAt === null,
  );
  if (current) {
    step('publishWebsiteRevision', `already current ${current.id}`);
    return { ...result, status: 'published', publicationId: current.id };
  }
  if (revision.state !== 'approved') {
    throw new Error(
      `Revision ${revision.id} is ${revision.state}; refusing to publish.`,
    );
  }
  const publication = expectOk(
    'publishWebsiteRevision',
    await client.POST(
      `${launchPath}/websites/{websiteId}/revisions/{revisionId}/publication`,
      {
        headers: siteHeaders,
        params: { path: revisionPath },
        body: { idempotencyKey: `${revisionKey}-publication` },
      },
    ),
  );
  step(
    'publishWebsiteRevision',
    `${publication.id} at ${publication.publishedAt}`,
  );
  return { ...result, status: 'published', publicationId: publication.id };
}

/** Reads a paged list until an item matches. */
async function findListed(name, read, matches) {
  let cursor;
  do {
    const page = expectOk(
      name,
      await read({ limit: 50, ...(cursor ? { cursor } : {}) }),
    );
    const found = page.items.find(matches);
    if (found) return found;
    cursor = page.nextCursor;
  } while (cursor);
  return undefined;
}

/**
 * The review. Runs with the session of any SHCU administrator, the one who
 * made the revision included. Without ids it finds the SHCU website and its
 * newest revision with exactly the content of this script, so nobody needs an
 * id no screen shows. A document of the review may be cited.
 */
export async function approveShcuRevision({
  client,
  websiteId,
  revisionId,
  evidenceVersionId,
  log = (line) => console.log(line),
  ids = SHCU,
  document = loadSetupDocument(),
}) {
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  for (const [name, value] of Object.entries({
    websiteId,
    revisionId,
    evidenceVersionId,
  })) {
    if (value && !uuid.test(value)) throw new Error(`${name} must be a UUID.`);
  }
  if (revisionId && !websiteId)
    throw new Error('Name the website of that revision too.');
  const headers = { 'X-Becomuna-Organization': ids.organization.id };
  const scope = {
    organizationId: ids.organization.id,
    operationId: ids.operation.id,
    siteId: ids.site.id,
  };
  if (!websiteId) {
    const website = await findListed(
      'listSiteWebsites',
      (query) =>
        client.GET(`${launchPath}/websites`, {
          headers,
          params: { path: scope, query },
        }),
      (item) => item.name === ids.websiteName,
    );
    if (!website)
      throw new Error('There is no website yet. Run --apply first.');
    websiteId = website.id;
  }
  if (!revisionId) {
    const revision = await findListed(
      'listWebsiteRevisions',
      (query) =>
        client.GET(`${launchPath}/websites/{websiteId}/revisions`, {
          headers,
          params: { path: { ...scope, websiteId }, query },
        }),
      (item) => isDeepStrictEqual(item.content, document.content),
    );
    if (!revision)
      throw new Error(
        'No revision of the website has this content. Run --apply first.',
      );
    revisionId = revision.id;
    log(
      `[run]  listWebsiteRevisions — revision ${revision.revision}, ${revision.state}`,
    );
  }
  const key = `${revisionKeyFor(ids, document)}-approval`;
  const approval = expectOk(
    'approveWebsiteRevision',
    await client.POST(
      `${launchPath}/websites/{websiteId}/revisions/{revisionId}/approval`,
      {
        headers,
        params: { path: { ...scope, websiteId, revisionId } },
        body: { evidenceId: evidenceVersionId || null, idempotencyKey: key },
      },
    ),
  );
  log(
    `[run]  approveWebsiteRevision — ${approval.state} review ${approval.reviewId}`,
  );
  return {
    revisionId: approval.id,
    state: approval.state,
    reviewId: approval.reviewId,
  };
}

const usage =
  'Usage: shcu-production-setup.mjs (--dry-run | --apply | --approve)';

function sessionClient(createBecomunaClient) {
  const baseUrl = process.env.BECOMUNA_API_BASE_URL;
  const token = process.env.BECOMUNA_SESSION_TOKEN;
  if (!baseUrl || !/^https?:\/\//.test(baseUrl)) {
    throw new Error('BECOMUNA_API_BASE_URL is required.');
  }
  if (!token) throw new Error('BECOMUNA_SESSION_TOKEN is required.');
  return createBecomunaClient({
    baseUrl: baseUrl.replace(/\/+$/, ''),
    accessToken: () => token,
  });
}

async function main(argv) {
  const modes = ['--dry-run', '--apply', '--approve'];
  if (argv.length !== 1 || !modes.includes(argv[0])) throw new Error(usage);
  const document = loadSetupDocument();
  if (argv[0] === '--dry-run') {
    const result = await runShcuSetup({
      client: undefined,
      dryRun: true,
      organizationEmail: process.env.SHCU_ORGANIZATION_EMAIL,
      document,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const { createBecomunaClient } = await import('@becomuna/sdk');
  const client = sessionClient(createBecomunaClient);
  const result =
    argv[0] === '--apply'
      ? await runShcuSetup({
          client,
          dryRun: false,
          organizationEmail: process.env.SHCU_ORGANIZATION_EMAIL,
          document,
        })
      : await approveShcuRevision({
          client,
          websiteId: process.env.SHCU_WEBSITE_ID,
          revisionId: process.env.SHCU_REVISION_ID,
          evidenceVersionId: process.env.SHCU_REVIEW_EVIDENCE_VERSION_ID,
          document,
        });
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : 'Setup failed.');
    process.exitCode = 1;
  });
}
