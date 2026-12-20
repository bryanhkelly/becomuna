import type { apiHeaders, createApi } from './api.js';
import { unwrap } from './api-error.js';

type Client = ReturnType<typeof createApi>;
type Headers = ReturnType<typeof apiHeaders>;

/** What the upload is for; the server authorizes the actor against it. */
export type DocumentUploadPurpose =
  | { recipientId: string }
  | { assignmentRevisionId: string }
  | Record<string, never>;

/** Sends the bytes to the storage target the upload command authorized. */
export type UploadTransfer = (
  url: string,
  headers: Record<string, string> | undefined,
  body: Blob,
) => Promise<Response>;

export interface DocumentUploadInput {
  operationId: string;
  file: File;
  idempotencyKey: string;
  purpose: DocumentUploadPurpose;
  /**
   * Activate the verified upload, which has the server scan it for malware.
   * Consumers that need an activated asset (for example a submission
   * attachment) must set this.
   */
  scans: boolean;
  /** Production callers pass `putAuthorizedUpload` from the API module. */
  transfer: UploadTransfer;
}

export interface DocumentUploadResult {
  uploadId: string;
  /** Present when `scans` was set and the file passed the scan. */
  assetId?: string;
}

async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    await file.arrayBuffer(),
  );
  return Array.from(new Uint8Array(digest))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Begin, transfer, verify and optionally activate one private file through
 * the canonical file upload commands. Replays with the same idempotency key
 * resume from the stored upload intent.
 */
export async function uploadDocument(
  client: Client,
  headers: Headers,
  input: DocumentUploadInput,
): Promise<DocumentUploadResult> {
  const { operationId, file, idempotencyKey, purpose, scans, transfer } = input;
  const begun = unwrap(
    await client.POST('/api/v1/files/uploads/batch', {
      headers,
      body: {
        operationId,
        files: [
          {
            contentType: file.type || 'application/octet-stream',
            size: file.size,
            sha256: await sha256(file),
            idempotencyKey,
            ...purpose,
          },
        ],
      },
    }),
  ).items[0];
  if (!begun) throw new Error('No upload was started.');
  if (begun.state === 'expired' || begun.state === 'cancelled') {
    throw new Error(
      'The upload is no longer active. Select the file again to retry.',
    );
  }
  if (begun.state === 'pending') {
    if (!begun.upload)
      throw new Error('No authorized upload target was returned.');
    const response = await transfer(
      begun.upload.url,
      begun.upload.headers,
      file,
    );
    // A retried PUT after an earlier success may answer 412; only server
    // verification establishes that the stored bytes are correct.
    if (!response.ok && response.status !== 412) {
      throw new Error('The file upload was not accepted. Retry the same file.');
    }
  }
  const params = { path: { operationId, uploadId: begun.uploadId } };
  const verified = unwrap(
    await client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
      { headers, params },
    ),
  );
  if (verified.state !== 'verified') {
    throw new Error('The uploaded file could not be verified.');
  }
  if (!scans) return { uploadId: begun.uploadId };
  const activated = unwrap(
    await client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
      { headers, params },
    ),
  );
  return { uploadId: begun.uploadId, assetId: activated.assetId };
}
