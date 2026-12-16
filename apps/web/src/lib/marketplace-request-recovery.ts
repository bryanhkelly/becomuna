interface PurchaseScope {
  apiBaseUrl: string;
  actorId: string;
  organizationId: string;
  listingId: string;
  priceId: string;
}

interface RequestStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Call under the origin-wide listing lock. Never replace an uncertain key. */
export function retainMarketplaceRequest(
  storage: RequestStorage,
  storageKey: string,
  priceFingerprint: string,
  nextId: () => string,
): string {
  const saved = storage.getItem(storageKey);
  if (saved !== null) {
    let record: unknown;
    try {
      record = JSON.parse(saved);
    } catch {
      throw new Error(
        'Purchase recovery record is unreadable. Contact finance.',
      );
    }
    if (
      !record ||
      typeof record !== 'object' ||
      !('key' in record) ||
      typeof record.key !== 'string' ||
      !uuid.test(record.key) ||
      !('price' in record) ||
      record.price !== priceFingerprint
    ) {
      throw new Error(
        'An earlier purchase request needs reconciliation. Contact finance.',
      );
    }
    return record.key;
  }
  const key = nextId();
  if (!uuid.test(key))
    throw new Error('Purchase request identity unavailable.');
  storage.setItem(storageKey, JSON.stringify({ key, price: priceFingerprint }));
  return key;
}

async function digest(values: string[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(values));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/** Same browser, same actor and organization. Persist only opaque identities.
 * Cross-device recovery requires an authorized server order readback.
 * Refuse to submit if the browser cannot safely retain a request identity.
 */
export async function reserveMarketplaceRequest(scope: PurchaseScope) {
  if (!navigator.locks || !crypto.subtle || !crypto.randomUUID) {
    throw new Error('Secure purchase recovery is unavailable in this browser.');
  }
  const namespace = await digest([
    scope.apiBaseUrl.replace(/\/$/, ''),
    scope.actorId,
    scope.organizationId,
    scope.listingId,
  ]);
  const price = await digest([scope.priceId]);
  const key = 'becomuna.marketplace.request.v1.' + namespace;
  return navigator.locks.request(key, () =>
    retainMarketplaceRequest(localStorage, key, price, () =>
      crypto.randomUUID(),
    ),
  );
}
