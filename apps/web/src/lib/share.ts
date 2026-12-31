import { toBrowserPath } from './address.js';

/**
 * Sharing helpers. They build links to destinations that already exist and
 * hand text to the person's own clipboard or system share sheet. They never
 * create, authorize or widen access: a shared registration link still obeys
 * its window and the registration page's checks, and an invitation code still
 * has to be redeemed by the invited email address.
 */

/** Absolute URL for an in-application path on the current origin. */
export function applicationUrl(
  path: string,
  origin: string = window.location.origin,
): string {
  return new URL(toBrowserPath(path), origin).href;
}

export interface ShareContent {
  title: string;
  text?: string;
  url?: string;
}

type ShareNavigator = Pick<Navigator, 'share'> & {
  canShare?: (data?: ShareData) => boolean;
};

/** The system share sheet is offered only where the browser provides one. */
export function canShareNatively(
  content: ShareContent,
  host: Partial<ShareNavigator> | undefined = globalThis.navigator,
): boolean {
  if (typeof host?.share !== 'function') return false;
  if (typeof host.canShare !== 'function') return true;
  try {
    return host.canShare(content);
  } catch {
    return false;
  }
}

export type ShareOutcome = 'shared' | 'cancelled' | 'failed';

export async function shareNatively(
  content: ShareContent,
  host: Partial<ShareNavigator> | undefined = globalThis.navigator,
): Promise<ShareOutcome> {
  if (typeof host?.share !== 'function') return 'failed';
  try {
    await host.share(content);
    return 'shared';
  } catch (error) {
    return error instanceof Error && error.name === 'AbortError'
      ? 'cancelled'
      : 'failed';
  }
}

export async function copyText(
  text: string,
  clipboard: Pick<Clipboard, 'writeText'> | undefined = globalThis.navigator
    ?.clipboard,
): Promise<boolean> {
  if (!clipboard) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Instructions an administrator can send to the one invited person. */
export function staffInvitationMessage({
  organizationName,
  role,
  email,
  code,
  expiresAt,
  signInUrl,
}: {
  organizationName: string;
  role: string;
  email: string;
  code: string;
  expiresAt: string;
  signInUrl: string;
}): string {
  return [
    `You have been invited to join ${organizationName} as ${role}.`,
    `Go to ${signInUrl}, choose "Accept an invitation" and use ${email}.`,
    `Your private invitation code is ${code}. It expires ${expiresAt}.`,
    'Do not forward this message; the code works only for your email address.',
  ].join('\n');
}

/** Whether the invited person has the code already, or the reader must send it. */
export function staffInvitationDelivery(
  emailDelivery: 'not_requested' | 'accepted' | 'unconfirmed' | 'unavailable',
  email: string,
): string {
  return emailDelivery === 'accepted'
    ? `We emailed this private code to ${email}. If it does not arrive, share it with them only.`
    : `The email to ${email} was not confirmed. Share this private code with them only.`;
}
