import { decodeUuidPathParam } from '@becomuna/sdk';

/**
 * Creating an account from a program returns to that program. The address is
 * only ever a program or Class page here, or an emailed invitation to a
 * program; anything else is ignored.
 */
export function programPath(value: string | null): string | undefined {
  const match = /^\/(discover|register|program-invitations)\/([^/?#\\]+)$/.exec(
    value ?? '',
  );
  const id = match?.[2] ? decodeUuidPathParam(match[2]) : undefined;
  return match && id ? `/${match[1]}/${id}` : undefined;
}

/** The emailed invitation a new account returns to, if it came from one. */
export function invitationToken(next: string | undefined): string | undefined {
  return next?.startsWith('/program-invitations/')
    ? next.slice('/program-invitations/'.length)
    : undefined;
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
