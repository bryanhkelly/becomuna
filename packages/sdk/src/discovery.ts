import {
  createBecomunaClient,
  type BecomunaClientOptions,
  type Page,
} from './index.js';

export type DiscoveryKind =
  | 'person'
  | 'operation'
  | 'site'
  | 'program'
  | 'teaching_class'
  | 'learning_class';

export interface DiscoveryHit {
  kind: DiscoveryKind;
  id: string;
  title: string;
}

export interface DiscoveryQuery {
  organizationId: string;
  operationId?: string;
  siteId?: string;
  query: string;
  kinds: readonly DiscoveryKind[];
  maxPagesPerKind?: number;
  signal?: AbortSignal;
}

export interface DiscoveryResult {
  items: DiscoveryHit[];
  sources: {
    kind: DiscoveryKind;
    state: 'complete' | 'truncated' | 'restricted' | 'unavailable';
  }[];
}

type Client = ReturnType<typeof createBecomunaClient>;
type SourcePage = Page<DiscoveryHit> | 'restricted' | 'unavailable';

function normalize(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase();
}

const discoveryKinds: readonly DiscoveryKind[] = [
  'person',
  'operation',
  'site',
  'program',
  'teaching_class',
  'learning_class',
];

function relevance(title: string, query: string): number {
  const value = normalize(title);
  if (value === query) return 3;
  if (value.startsWith(query)) return 2;
  if (value.includes(query)) return 1;
  return 0;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function project<T>(
  data: Page<T> | undefined,
  status: number,
  kind: DiscoveryKind,
  identity: (item: T) => { id: string; title: string },
): SourcePage {
  if (!data) {
    return [401, 403, 404].includes(status) ? 'restricted' : 'unavailable';
  }
  return {
    items: data.items.map((item) => ({ kind, ...identity(item) })),
    nextCursor: data.nextCursor,
  };
}

async function sourcePage(
  client: Client,
  input: DiscoveryQuery,
  kind: DiscoveryKind,
  cursor: string | null,
): Promise<SourcePage> {
  const header = {
    'x-becomuna-organization': input.organizationId,
    ...(input.operationId ? { 'x-becomuna-operation': input.operationId } : {}),
    ...(input.siteId ? { 'x-becomuna-site': input.siteId } : {}),
  };
  const query = { limit: 50, ...(cursor ? { cursor } : {}) };
  const path = { organizationId: input.organizationId };
  const options = input.signal ? { signal: input.signal } : {};
  switch (kind) {
    case 'person': {
      const r = await client.GET(
        '/api/v1/organizations/{organizationId}/people',
        {
          ...options,
          params: { header, path, query: { ...query, name: input.query } },
        },
      );
      return project(r.data, r.response.status, kind, (item) => ({
        id: item.personId,
        title: item.givenName + ' ' + item.familyName,
      }));
    }
    case 'operation': {
      const r = await client.GET(
        '/api/v1/organizations/{organizationId}/operations',
        { ...options, params: { header, path, query } },
      );
      return project(r.data, r.response.status, kind, (item) => ({
        id: item.id,
        title: item.name,
      }));
    }
    case 'site': {
      const r = await client.GET(
        '/api/v1/organizations/{organizationId}/sites',
        { ...options, params: { header, path, query } },
      );
      return project(r.data, r.response.status, kind, (item) => ({
        id: item.id,
        title: item.name,
      }));
    }
    case 'program': {
      const r = await client.GET('/api/v1/programs', {
        ...options,
        params: { header, query },
      });
      return project(r.data, r.response.status, kind, (item) => ({
        id: item.id,
        title: item.title,
      }));
    }
    case 'teaching_class':
    case 'learning_class': {
      const endpoint =
        kind === 'teaching_class'
          ? '/api/v1/teaching-classes'
          : '/api/v1/learning-classes';
      const r = await client.GET(endpoint, {
        ...options,
        params: { header, query },
      });
      return project(r.data, r.response.status, kind, (item) => ({
        id: item.id,
        title: item.title,
      }));
    }
  }
}

/** Bounded discovery over existing authorized domain APIs, not a global index.
 * Pin the credential and workspace for the entire search; discard on change.
 * A truncated or denied source never claims exhaustive search.
 */
export async function discoverWorkspace(
  options: BecomunaClientOptions,
  input: Readonly<DiscoveryQuery>,
): Promise<DiscoveryResult> {
  const query = input.query.trim();
  const normalizedQuery = normalize(query);
  const pages = input.maxPagesPerKind ?? 2;
  if (
    query.length < 2 ||
    query.length > 80 ||
    normalizedQuery.length < 2 ||
    normalizedQuery.length > 80 ||
    /[%_\\\p{Cc}]/u.test(normalizedQuery) ||
    !Number.isInteger(pages) ||
    pages < 1 ||
    pages > 10 ||
    input.kinds.length < 1 ||
    input.kinds.length > discoveryKinds.length ||
    input.kinds.some((kind) => !discoveryKinds.includes(kind))
  ) {
    throw new Error('Invalid discovery query');
  }
  const criteria = { ...input, query, kinds: [...input.kinds] };
  const credential = options.accessToken?.();
  if (!credential) throw new Error('Discovery unavailable');
  const client = createBecomunaClient({
    ...options,
    accessToken: () => credential,
  });
  function requireCurrentCredential() {
    if (criteria.signal?.aborted || options.accessToken?.() !== credential) {
      throw new Error('Discovery cancelled');
    }
  }
  requireCurrentCredential();
  const items: DiscoveryHit[] = [];
  const sources: DiscoveryResult['sources'] = [];
  for (const kind of new Set(criteria.kinds)) {
    let cursor: string | null = null;
    let state: DiscoveryResult['sources'][number]['state'] = 'truncated';
    const seen = new Set<string>();
    const candidates = new Map<string, DiscoveryHit>();
    for (let i = 0; i < pages; i += 1) {
      requireCurrentCredential();
      let page: SourcePage;
      try {
        page = await sourcePage(client, criteria, kind, cursor);
      } catch {
        requireCurrentCredential();
        page = 'unavailable';
      }
      requireCurrentCredential();
      if (typeof page === 'string') {
        candidates.clear();
        state = page;
        break;
      }
      for (const hit of page.items) {
        if (kind === 'person' || relevance(hit.title, normalizedQuery) > 0) {
          candidates.set(hit.id, hit);
        }
      }
      cursor = page.nextCursor;
      if (!cursor) {
        state = 'complete';
        break;
      }
      if (seen.has(cursor)) break;
      seen.add(cursor);
    }
    items.push(...candidates.values());
    sources.push({ kind, state });
  }
  requireCurrentCredential();
  items.sort(
    (left, right) =>
      relevance(right.title, normalizedQuery) -
        relevance(left.title, normalizedQuery) ||
      compareText(normalize(left.title), normalize(right.title)) ||
      compareText(left.kind, right.kind) ||
      compareText(left.id, right.id),
  );
  return { items, sources };
}
