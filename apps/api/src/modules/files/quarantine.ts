import type { StoredObject } from './storage.js';

/** Provider decisions must refer to the exact immutable object bytes. */
export interface ScanDecision {
  provider: string;
  reference: string;
  sha256: string;
  /** 'skipped' says nobody looked: scanning is switched off on purpose. */
  verdict: 'clean' | 'infected' | 'indeterminate' | 'skipped';
}

export interface FileScanner {
  /** Set only by the scanner that stands in while scanning is switched off. */
  readonly skips?: true;
  scan(object: Readonly<StoredObject>): Promise<ScanDecision>;
}

/**
 * No default scanner or synthetic success. Production composition must inject
 * an approved scanner with authenticated, object-specific access. The one
 * exception is a deployment whose owner switched scanning off: its files pass
 * and their record says that they were not scanned.
 */
export async function requireCleanObject(
  scanner: FileScanner,
  object: StoredObject,
): Promise<ScanDecision> {
  const expected = Object.freeze({ ...object });
  const result = await scanner.scan(expected);
  if (
    (result.verdict !== 'clean' &&
      !(scanner.skips && result.verdict === 'skipped')) ||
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
