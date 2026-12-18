import { formText } from './operation-draft.js';

export type GoLinkAction = 'pause' | 'resume' | 'revoke';

/** The actions a link in this state accepts; revoking is final. */
export function goLinkActions(state: string): GoLinkAction[] {
  if (state === 'active') return ['pause', 'revoke'];
  if (state === 'paused') return ['resume', 'revoke'];
  return [];
}

/** The database's code rule, checked before the request. */
export function goLinkCodeError(value: unknown): string | undefined {
  return /^[A-Za-z0-9_-]{6,80}$/.test(formText(value).trim())
    ? undefined
    : 'Use 6 to 80 letters, numbers, hyphens or underscores.';
}
