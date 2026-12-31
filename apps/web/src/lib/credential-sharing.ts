import { useState } from 'react';
import { unwrap } from './api.js';
import { dayOf } from './calendar-time.js';
import { formatDate } from './format.js';
import type { LearnerCredential } from './learner-record-queries.js';
import { applicationUrl } from './share.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** An award's day at the school that gave it: the same for everyone, and the
 * same as on its certificate. */
export function awardDate(value: string | null, timeZone: string | null) {
  return formatDate(value, {
    empty: 'Not recorded',
    timeZone: timeZone ?? 'UTC',
  });
}

/** The public page that says what an award is and whether it still counts. */
export function credentialUrl(code: string, origin?: string) {
  return applicationUrl(`/verify/${encodeURIComponent(code)}`, origin);
}

/** LinkedIn's own form for adding a certification, filled in. The person
 * reviews it there; nothing is sent from here. */
export function linkedInUrl(
  award: Pick<
    LearnerCredential,
    'title' | 'issuerName' | 'issuedAt' | 'expiresAt' | 'timeZone'
  >,
  url: string,
  code: string,
) {
  const query = new URLSearchParams({
    startTask: 'CERTIFICATION_NAME',
    name: award.title ?? 'Certificate',
    ...(award.issuerName ? { organizationName: award.issuerName } : {}),
    certUrl: url,
    certId: code,
  });
  const day = (prefix: string, value: string | null) => {
    if (!value) return;
    const [year, month] = dayOf(value, award.timeZone ?? 'UTC').split('-');
    query.set(`${prefix}Year`, String(Number(year)));
    query.set(`${prefix}Month`, String(Number(month)));
  };
  day('issue', award.issuedAt);
  day('expiration', award.expiresAt);
  return `https://www.linkedin.com/profile/add?${query.toString()}`;
}

/** What the wallet offers for an award anyone can check. */
export function credentialSharing(item: LearnerCredential) {
  if (!item.verificationCode) return undefined;
  const url = credentialUrl(item.verificationCode);
  return {
    url,
    showsName: item.showsName,
    mayChooseName: item.mayChooseName,
    ...(item.status === 'current'
      ? { linkedInHref: linkedInUrl(item, url, item.verificationCode) }
      : {}),
  };
}

type NameChoice =
  | { kind: 'idle' }
  | { kind: 'pending'; id: string }
  | { kind: 'accepted'; id: string; detail: string }
  | { kind: 'failed'; id: string; detail: string };

/** Shows or hides the learner's name on an award's public page. */
export function useCredentialNameChoice(refresh: () => Promise<void>) {
  const { client, headers } = useScopedSdk();
  const [choice, setChoice] = useState<NameChoice>({ kind: 'idle' });
  async function choose(id: string, showsName: boolean) {
    if (choice.kind === 'pending') return;
    setChoice({ kind: 'pending', id });
    try {
      const saved = unwrap(
        await client.PUT(
          '/api/v1/my-learning/credentials/{issuanceId}/name-choice',
          {
            headers,
            params: { path: { issuanceId: id } },
            body: { showsName },
          },
        ),
      );
      await refresh().catch(() => undefined);
      setChoice({
        kind: 'accepted',
        id,
        detail: saved.showsName
          ? 'The public page now shows the name.'
          : 'The public page no longer shows the name.',
      });
    } catch (error) {
      setChoice({
        kind: 'failed',
        id,
        detail:
          error instanceof Error
            ? error.message
            : 'The choice could not be saved.',
      });
    }
  }
  return { choice, choose };
}
