import { deterministicId } from '../../foundation/identity.js';

/** A stable id for one part of a command, so a retry finds the same rows. */
export function idFor(kind: string, key: string, ...parts: string[]): string {
  return deterministicId([kind, key, ...parts]);
}
