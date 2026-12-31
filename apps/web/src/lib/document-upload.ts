import type { DocumentUploadProgress } from '@becomuna/brentwood';
import type { apiHeaders, createApi } from './api.js';
import { unwrap } from './api-error.js';

type Client = ReturnType<typeof createApi>;
type Headers = ReturnType<typeof apiHeaders>;

/** A short-lived signed PUT the API issues for one declared file. */
export interface UploadTarget {
  url: string;
  headers: Record<string, string>;
}

/** The lowercase hex SHA-256 the API checks the stored bytes against. */
export async function fileSha256(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    await file.arrayBuffer(),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/** The file's own name as the API accepts it, or nothing when it has none. */
function sentName(file: File): { fileName?: string } {
  const name = [...file.name.replace(/\p{Cc}/gu, ' ')]
    .slice(0, 255)
    .join('')
    .trim();
  return name ? { fileName: name } : {};
}

interface Reserved {
  state: string;
  upload?: UploadTarget | null;
}

/**
 * Every document upload follows the same steps: hash the file, reserve an
 * upload with the API, send the bytes to private storage, then have the API
 * verify (and, where `scans`, malware-check) them. Progress is reported in the
 * shape Brentwood's DocumentUploadField shows. Errors carry a message for people.
 */
export async function runDocumentUpload<R extends Reserved, F>(
  file: File,
  steps: {
    reserve: (sha256: string) => Promise<R>;
    /** Sends the bytes to storage; `putToStorage` from api.ts in the app. */
    transfer: (
      target: UploadTarget,
      file: Blob,
      signal?: AbortSignal,
    ) => Promise<void>;
    finish: (reserved: R) => Promise<F>;
    /** The finish step runs a malware check; default true. */
    scans?: boolean;
    /** Cancellation stops transfer and further commands; accepted commands remain authoritative. */
    signal?: AbortSignal;
  },
  onProgress: (progress: DocumentUploadProgress) => void,
): Promise<F> {
  steps.signal?.throwIfAborted();
  onProgress({ kind: 'preparing' });
  const sha256 = await fileSha256(file);
  steps.signal?.throwIfAborted();
  const reserved = await steps.reserve(sha256);
  steps.signal?.throwIfAborted();
  if (reserved.state === 'expired' || reserved.state === 'cancelled') {
    throw new Error(
      'This upload is no longer active. Choose the file again to start a new one.',
    );
  }
  if (reserved.state === 'pending') {
    if (!reserved.upload) throw new Error('Private upload target unavailable.');
    onProgress({ kind: 'uploading' });
    await steps.transfer(reserved.upload, file, steps.signal);
    steps.signal?.throwIfAborted();
    onProgress({ kind: 'uploading', progress: 100 });
  }
  if (steps.scans !== false) onProgress({ kind: 'scanning' });
  steps.signal?.throwIfAborted();
  const finished = await steps.finish(reserved);
  steps.signal?.throwIfAborted();
  onProgress({ kind: 'complete' });
  return finished;
}

/** The failed state for an upload error. */
export function uploadFailed(error: unknown): DocumentUploadProgress {
  return {
    kind: 'failed',
    detail:
      error instanceof Error && error.message
        ? error.message
        : 'The file could not be uploaded.',
  };
}

/** What an operation file upload is for; the server authorizes the actor against it. */
export type DocumentUploadPurpose =
  | { recipientId: string }
  | { assignmentRevisionId: string }
  | Record<string, never>;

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
  /** Sends the bytes to storage; `putToStorage` from api.ts in the app. */
  transfer: (
    target: UploadTarget,
    file: Blob,
    signal?: AbortSignal,
  ) => Promise<void>;
  /** Declared type when the browser's is missing or too loose; defaults to the file's. */
  contentType?: string;
  onProgress?: (progress: DocumentUploadProgress) => void;
  signal?: AbortSignal;
}

export interface DocumentUploadResult {
  uploadId: string;
  /** Present when `scans` was set and the file passed the scan. */
  assetId?: string;
}

/**
 * Begin, transfer, verify and optionally activate one private operation file
 * through the canonical file upload commands. Replays with the same
 * idempotency key resume from the stored upload intent.
 */
export function uploadDocument(
  client: Client,
  headers: Headers,
  input: DocumentUploadInput,
): Promise<DocumentUploadResult> {
  const { operationId, file, idempotencyKey, purpose, scans } = input;
  return runDocumentUpload(
    file,
    {
      scans,
      ...(input.signal ? { signal: input.signal } : {}),
      transfer: input.transfer,
      reserve: async (sha256) => {
        const begun = unwrap(
          await client.POST('/api/v1/files/uploads/batch', {
            headers,
            body: {
              operationId,
              files: [
                {
                  contentType:
                    input.contentType ??
                    (file.type || 'application/octet-stream'),
                  size: file.size,
                  sha256,
                  idempotencyKey,
                  ...sentName(file),
                  ...purpose,
                },
              ],
            },
          }),
        ).items[0];
        if (!begun) throw new Error('No upload was started.');
        return begun;
      },
      finish: async (begun): Promise<DocumentUploadResult> => {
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
      },
    },
    input.onProgress ?? (() => undefined),
  );
}
