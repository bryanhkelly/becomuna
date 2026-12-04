import type { StoredObject } from './storage.js';

/** Provider decisions must refer to the exact immutable object bytes. */
export interface ScanDecision {
  provider: string;
  reference: string;
  sha256: string;
  verdict: 'clean' | 'infected' | 'indeterminate';
}

export interface FileScanner {
  scan(object: Readonly<StoredObject>): Promise<ScanDecision>;
}

/**
 * No default scanner or synthetic success. Production composition must inject
 * an approved scanner with authenticated, object-specific access.
 */
export async function requireCleanObject(
  scanner: FileScanner,
  object: StoredObject,
): Promise<ScanDecision> {
  const expected = Object.freeze({ ...object });
  const result = await scanner.scan(expected);
  if (
    result.verdict !== 'clean' ||
    result.sha256 !== expected.sha256 ||
    !result.provider.trim() ||
    result.provider.length > 128 ||
    !result.reference.trim() ||
    result.reference.length > 512
  ) {
    throw new Error('File quarantine clearance is unavailable');
  }
  return { ...result };
}
