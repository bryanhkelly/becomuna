import { ApiError } from '../../foundation/errors.js';
import { requireCleanObject, type FileScanner } from './quarantine.js';
import type { FileStorage, StoredObject } from './storage.js';

/**
 * A private document that belongs to one record (a site certificate, a paper
 * supporting an application). Its bytes go straight to private storage, and
 * it is finished only after they are verified and the scanner clears them.
 */

export const privateDocumentTypes = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;
export const privateDocumentMaxBytes = 26_214_400;

export interface PrivateDocumentRow {
  upload_id: string;
  organization_id: string;
  content_type: string;
  byte_size: number;
  sha256: string;
  state: 'pending' | 'verified' | 'cancelled';
  expires_at: Date;
}

export function requireStorage(storage: FileStorage | undefined): FileStorage {
  if (!storage) {
    throw new ApiError(503, 'unavailable', 'Private storage is unavailable.');
  }
  return storage;
}

export function storedObject(
  row: Pick<
    PrivateDocumentRow,
    'organization_id' | 'upload_id' | 'content_type' | 'byte_size' | 'sha256'
  >,
): StoredObject {
  return {
    organizationId: row.organization_id,
    assetId: row.upload_id,
    contentType: row.content_type,
    size: row.byte_size,
    sha256: row.sha256,
  };
}

/** The reservation a person receives: where to send the bytes, while open. */
export function uploadReceipt(storage: FileStorage, row: PrivateDocumentRow) {
  const remaining = Math.floor((row.expires_at.getTime() - Date.now()) / 1000);
  const open = row.state === 'pending' && remaining >= 1;
  return {
    uploadId: row.upload_id,
    state: row.state === 'pending' && !open ? 'expired' : row.state,
    upload: open
      ? storage.createUpload(storedObject(row), Math.min(180, remaining))
      : null,
  };
}

/** Verifies the stored bytes and has the scanner clear them. */
export async function clearUpload(
  storage: FileStorage | undefined,
  scanner: FileScanner | undefined,
  row: PrivateDocumentRow,
) {
  if (
    row.state === 'cancelled' ||
    (row.state === 'pending' && row.expires_at.getTime() <= Date.now())
  ) {
    throw new ApiError(422, 'invalid_precondition', 'The upload has expired.');
  }
  // The scanner must be configured; the client never supplies a receipt.
  if (!scanner) {
    throw new ApiError(503, 'unavailable', 'File scanning is unavailable.');
  }
  const provider = requireStorage(storage);
  const object = storedObject(row);
  try {
    await provider.verifyUpload(object);
  } catch (error) {
    const refusal = new ApiError(
      422,
      'invalid_precondition',
      'The uploaded file could not be verified.',
    );
    refusal.cause = error;
    throw refusal;
  }
  return requireCleanObject(scanner, object).catch(() => {
    throw new ApiError(
      422,
      'invalid_precondition',
      'The file did not pass the malware check.',
    );
  });
}
