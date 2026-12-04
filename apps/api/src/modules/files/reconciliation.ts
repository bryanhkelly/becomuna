import { randomUUID } from 'node:crypto';
import type { StoredObject } from './storage.js';

export interface AbandonedUpload {
  object: StoredObject;
  claimId: string;
  claimExpiresAt: Date;
}

/** Implement using the dedicated maintenance role, not the API app role. */
export interface AbandonedUploadRepository {
  claim(claimId: string, limit: number): Promise<AbandonedUpload[]>;
  confirm(uploadId: string, claimId: string): Promise<boolean>;
}

interface CleanupStorage {
  deleteAbandonedObject(object: StoredObject): Promise<void>;
}

/**
 * A bounded worker pass. Failures leave the claim available for later retry.
 * No object keys or provider URLs are returned to ordinary users.
 */
export async function reconcileAbandonedUploads(
  repository: AbandonedUploadRepository,
  storage: CleanupStorage,
  limit = 20,
  clock: () => Date = () => new Date(),
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Invalid cleanup batch size');
  }
  const claimId = randomUUID();
  const claims = await repository.claim(claimId, limit);
  let confirmed = 0;
  let deferred = 0;
  for (const claim of claims) {
    // Allow enough lease time for both bounded provider operations.
    if (
      claim.claimId !== claimId ||
      claim.claimExpiresAt.getTime() - clock().getTime() < 65_000
    ) {
      deferred++;
      continue;
    }
    try {
      await storage.deleteAbandonedObject(claim.object);
      if (await repository.confirm(claim.object.assetId, claimId)) {
        confirmed++;
      } else {
        deferred++;
      }
    } catch {
      deferred++;
    }
  }
  return { claimed: claims.length, confirmed, deferred };
}
