import { deterministicId } from '../../foundation/identity.js';

/** A stable id for one actor's command, so a retry finds the same row. */
export function commandId(actorId: string, kind: string, key: string): string {
  return deterministicId(['ws05-sis', kind, actorId, key]);
}
