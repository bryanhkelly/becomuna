import type { DocumentUploadProgress } from '@becomuna/brentwood';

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

const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Sends the bytes straight to private storage, reporting how much has gone.
 * A retry after a successful PUT may answer 412; only the API's verification
 * of the stored bytes establishes that they are right.
 */
export function putToStorage(
  target: UploadTarget,
  file: Blob,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const url = new URL(target.url);
  if (url.protocol !== 'https:' && !loopback.has(url.hostname)) {
    return Promise.reject(new Error('Private upload target unavailable.'));
  }
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url.toString());
    request.withCredentials = false;
    for (const [name, value] of Object.entries(target.headers)) {
      request.setRequestHeader(name, value);
    }
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.round((event.loaded / event.total) * 100));
      }
    };
    request.onload = () => {
      if (
        (request.status >= 200 && request.status < 300) ||
        request.status === 412
      ) {
        resolve();
      } else {
        reject(
          new Error('The file upload was not accepted. Retry the same file.'),
        );
      }
    };
    request.onerror = () =>
      reject(
        new Error('The file upload was interrupted. Retry the same file.'),
      );
    request.send(file);
  });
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
export async function uploadDocument<R extends Reserved, F>(
  file: File,
  steps: {
    reserve: (sha256: string) => Promise<R>;
    finish: (reserved: R) => Promise<F>;
    /** The finish step runs a malware check; default true. */
    scans?: boolean;
  },
  onProgress: (progress: DocumentUploadProgress) => void,
): Promise<F> {
  onProgress({ kind: 'preparing' });
  const sha256 = await fileSha256(file);
  const reserved = await steps.reserve(sha256);
  if (reserved.state === 'expired' || reserved.state === 'cancelled') {
    throw new Error(
      'This upload is no longer active. Choose the file again to start a new one.',
    );
  }
  if (reserved.state === 'pending') {
    if (!reserved.upload) throw new Error('Private upload target unavailable.');
    onProgress({ kind: 'uploading', progress: 0 });
    await putToStorage(reserved.upload, file, (progress) =>
      onProgress({ kind: 'uploading', progress }),
    );
  }
  if (steps.scans !== false) onProgress({ kind: 'scanning' });
  const finished = await steps.finish(reserved);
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
