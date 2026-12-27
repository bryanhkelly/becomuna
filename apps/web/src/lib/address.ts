import {
  addressSlug,
  friendlySiteBase,
  namedResourceSegment,
  parseResourceSegment,
  validFriendlySlug,
} from '@becomuna/sdk';
import { matchRoutePattern } from './activity-route-policy.js';

/**
 * The address bar shows readable addresses; pages keep canonical UUIDs.
 *
 * - A record is `/classes/algebra-1-<short id>`. The id opens it and the name
 *   is only for reading, so equal names and renames are safe.
 * - A site whose names are claimed is `/o/<organization>/<site>/settings`.
 *
 * Both directions run at the router boundary (`AddressRouter`), so routes,
 * links and API calls elsewhere use UUIDs and plain UUID addresses still open.
 * An address is never authority: the API checks every read.
 */
export interface SiteAddress {
  organizationId: string;
  siteId: string;
  organizationSlug: string;
  siteSlug: string;
  /** The operation the site's website and launch pages belong to. */
  operationId?: string | undefined;
}

const names = new Map<string, string>();
const sites = new Map<string, SiteAddress>();
/** Every address name seen, old ones included, and the site it opens. */
const siteIds = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

function changed() {
  version += 1;
  for (const listener of listeners) listener();
}

export function subscribeToAddresses(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const addressVersion = () => version;

/**
 * Gives a record's address its name. Never name a person or a personal
 * appointment: addresses are kept in browser history and shared.
 */
export function nameAddress(id: string, name: string): void {
  nameAddresses([[id, name]]);
}

/** Names many records at once, such as the rows of a list. */
export function nameAddresses(
  records: Iterable<readonly [id: string, name: string]>,
): void {
  let learned = false;
  for (const [id, name] of records) {
    const slug = addressSlug(name);
    const key = id.toLowerCase();
    if (!slug || names.get(key) === slug) continue;
    names.set(key, slug);
    learned = true;
  }
  if (learned) changed();
}

/** API fields that hold a record's id and its name. People, support records
 * and personal appointments must never be added here. */
const namedFields = [
  ['classId', 'classTitle'],
  ['classId', 'className'],
  ['deploymentId', 'deploymentName'],
  ['programId', 'programTitle'],
  ['organizationId', 'organizationName'],
] as const;

/** Learns the names a loaded result carries, so links to those records show
 * them before the records are opened. */
export function learnAddressNames(data: unknown): void {
  const found: [string, string][] = [];
  const visit = (value: unknown, depth: number) => {
    if (!value || typeof value !== 'object' || depth > 6) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    const record = value as Record<string, unknown>;
    for (const [idField, nameField] of namedFields) {
      const id = record[idField];
      const name = record[nameField];
      if (
        typeof id === 'string' &&
        typeof name === 'string' &&
        wholeUuid.test(id)
      )
        found.push([id, name]);
    }
    for (const item of Object.values(record)) visit(item, depth + 1);
  };
  visit(data, 0);
  nameAddresses(found);
}

export function registerSiteAddress(site: SiteAddress): void {
  if (
    !validFriendlySlug(site.organizationSlug) ||
    !validFriendlySlug(site.siteSlug)
  )
    return;
  const known = sites.get(site.siteId);
  const next = { ...site, operationId: site.operationId ?? known?.operationId };
  if (
    known?.organizationSlug === next.organizationSlug &&
    known.siteSlug === next.siteSlug &&
    known.operationId === next.operationId
  )
    return;
  sites.set(site.siteId, next);
  siteIds.set(`${next.organizationSlug}/${next.siteSlug}`, site.siteId);
  changed();
}

/** Names belong to the signed-in person; forget them on sign-out. */
export function clearAddresses(): void {
  names.clear();
  sites.clear();
  siteIds.clear();
  changed();
}

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const anyUuid = new RegExp(uuid, 'i');
const wholeUuid = new RegExp(`^${uuid}$`, 'i');
const uuids = new RegExp(uuid, 'gi');
const sitePath = new RegExp(
  `^/organizations/(${uuid})(?:/operations/(${uuid}))?/sites/(${uuid})/(.+)$`,
  'i',
);

/** Site pages that live under the site's operation. */
const operationPages = /^(?:website|launches)(?:\/|$)/;

// Links on one page share a few shapes; match each shape once.
const patterns = new Map<string, string | undefined>();
function patternFor(pathname: string): string | undefined {
  const shape = pathname.replace(uuids, '00000000-0000-4000-8000-000000000000');
  if (!patterns.has(shape)) patterns.set(shape, matchRoutePattern(shape));
  return patterns.get(shape);
}

/** Rewrites only the segments the route declares as record ids. */
function mapIds(
  pathname: string,
  pattern: string | undefined,
  map: (segment: string, param: string) => string,
): string {
  if (!pattern) return pathname;
  const params = pattern.split('/');
  return pathname
    .split('/')
    .map((segment, index) => {
      const param = params[index];
      return param?.startsWith(':') && param.endsWith('Id')
        ? map(segment, param)
        : segment;
    })
    .join('/');
}

function friendlySitePath(pathname: string): string | null {
  const match = sitePath.exec(pathname);
  if (!match) return null;
  const [, organizationId, operationId, siteId = '', page = ''] = match;
  const site = sites.get(siteId.toLowerCase());
  if (!site || site.organizationId !== organizationId?.toLowerCase())
    return null;
  // The short form drops the operation, so it must be the one read back.
  if (
    operationId
      ? operationId.toLowerCase() !== site.operationId ||
        !operationPages.test(page)
      : operationPages.test(page)
  )
    return null;
  const rest = page
    .split('/')
    .map((part) => (wholeUuid.test(part) ? namedResourceSegment(part) : part))
    .join('/');
  return `${friendlySiteBase(site)}/${rest}`;
}

function toBrowserPathname(pathname: string): string {
  if (!anyUuid.test(pathname)) return pathname;
  return (
    friendlySitePath(pathname) ??
    mapIds(pathname, patternFor(pathname), (segment) =>
      wholeUuid.test(segment)
        ? namedResourceSegment(segment, names.get(segment.toLowerCase()))
        : segment,
    )
  );
}

function fromFriendlySite(pathname: string): string {
  const [, , organizationSlug, siteSlug, ...parts] = pathname.split('/');
  const site = sites.get(siteIds.get(`${organizationSlug}/${siteSlug}`) ?? '');
  if (!site) return pathname;
  const page =
    parts
      .map((part, index) =>
        index === 1 && parts[0] === 'launches'
          ? (parseResourceSegment(part)?.id ?? part)
          : part,
      )
      .join('/') || 'settings';
  const inOperation = operationPages.test(page);
  if (inOperation && !site.operationId) return pathname;
  const operation = inOperation ? `/operations/${site.operationId}` : '';
  return `/organizations/${site.organizationId}${operation}/sites/${site.siteId}/${page}`;
}

function toAppPathname(pathname: string): string {
  if (pathname.startsWith('/o/')) return fromFriendlySite(pathname);
  return mapIds(pathname, matchRoutePattern(pathname), (segment, param) => {
    const record = parseResourceSegment(segment);
    if (!record) return segment;
    // Keep the name the address came with until the page supplies its own.
    if (record.slug && param !== ':personId' && !names.has(record.id))
      names.set(record.id, record.slug);
    return record.id;
  });
}

/** Query values that select a record. Tokens and free text are left alone. */
const selectors = new Set([
  'assignment',
  'class',
  'deployment',
  'enrollment',
  'organization',
  'person',
  'program',
  'run',
  'submission',
]);

function mapSearch(search: string, map: (value: string) => string): string {
  if (!search) return search;
  return search
    .split('&')
    .map((pair) => {
      const [, start = '', key = '', value] =
        /^(\??)([^=]*)=(.*)$/.exec(pair) ?? [];
      return value && (selectors.has(key) || /[a-z]Id$/.test(key))
        ? `${start}${key}=${map(value)}`
        : pair;
    })
    .join('&');
}

export interface AddressParts {
  pathname: string;
  search: string;
  hash: string;
}

export function splitAddress(path: string): AddressParts {
  const match = /^([^?#]*)(\?[^#]*)?(#.*)?$/s.exec(path);
  return {
    pathname: match?.[1] ?? path,
    search: match?.[2] ?? '',
    hash: match?.[3] ?? '',
  };
}

export const joinAddress = (parts: AddressParts) =>
  parts.pathname + parts.search + parts.hash;

export function toBrowserParts<T extends AddressParts>(parts: T): T {
  return {
    ...parts,
    pathname: toBrowserPathname(parts.pathname),
    search: mapSearch(parts.search, (value) =>
      wholeUuid.test(value) ? namedResourceSegment(value) : value,
    ),
  };
}

export function toAppParts<T extends AddressParts>(parts: T): T {
  return {
    ...parts,
    pathname: toAppPathname(parts.pathname),
    search: mapSearch(parts.search, (value) =>
      value.length === 22 ? (parseResourceSegment(value)?.id ?? value) : value,
    ),
  };
}

/** The address people see and share for an application path. */
export const toBrowserPath = (path: string) =>
  joinAddress(toBrowserParts(splitAddress(path)));

/** The canonical application path a browser address opens. */
export const toAppPath = (path: string) =>
  joinAddress(toAppParts(splitAddress(path)));
