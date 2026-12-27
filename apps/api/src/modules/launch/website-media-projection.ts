import { URL } from 'node:url';
import { ApiError } from '../../foundation/errors.js';
import type { SiteMediaObject } from './contracts.js';

export type DeliveredMedia = Omit<
  SiteMediaObject,
  'organizationId' | 'sha256'
> & {
  url: string;
  expiresInSeconds: number;
};

function identity(
  item: Pick<
    SiteMediaObject,
    'source' | 'purpose' | 'assetId' | 'contentType' | 'size'
  >,
) {
  return JSON.stringify([
    item.source,
    item.purpose,
    item.assetId,
    item.contentType,
    item.size,
  ]);
}

function deliveryFailure(): ApiError {
  // This is an internal authorized-projection fault, not an editable website
  // definition error. Never expose stored media identifiers or signed URLs.
  return new ApiError(
    500,
    'internal_error',
    'Website media delivery could not be completed.',
  );
}

/** Build the immutable snapshot correlation index once per delivery. Only
 * exactly one authorized match may supply the digest for a signed object. */
export function projectWebsiteMedia(
  authorized: readonly SiteMediaObject[],
  delivered: readonly DeliveredMedia[],
) {
  const originals = new Map<string, SiteMediaObject | null>();
  for (const item of authorized) {
    const key = identity(item);
    originals.set(key, originals.has(key) ? null : item);
  }
  const origins = new Set<string>();
  const media = delivered.map((item) => {
    const original = originals.get(identity(item));
    if (!original) throw deliveryFailure();
    try {
      const url = new URL(item.url);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password
      )
        throw deliveryFailure();
      origins.add(url.origin);
    } catch {
      throw deliveryFailure();
    }
    return { ...item, sha256: original.sha256 };
  });
  return { media, mediaOrigins: [...origins] };
}
