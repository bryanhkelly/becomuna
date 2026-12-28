import { decodeUuidPathParam } from '@becomuna/sdk';

/**
 * Creating an account from a program returns to that program. The address is
 * only ever a program or Class page here; anything else is ignored.
 */
export function programPath(value: string | null): string | undefined {
  const match = /^\/(discover|register)\/([^/?#\\]+)$/.exec(value ?? '');
  const id = match?.[2] ? decodeUuidPathParam(match[2]) : undefined;
  return match && id ? `/${match[1]}/${id}` : undefined;
}

/** Where to create an account, remembering the program a person came from. */
export function accountStartHref(
  purpose: 'personal' | 'family',
  from: string,
): string {
  const path = purpose === 'family' ? '/start/family' : '/start';
  const next = programPath(from);
  return next ? `${path}?${new URLSearchParams({ next }).toString()}` : path;
}
