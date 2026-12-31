import type { paths } from '@becomuna/sdk';

export type VisitOrigin = NonNullable<
  paths['/api/v1/public/programs/{programId}/visits']['post']['requestBody']['content']['application/json']['origin']
>;

const stored = 'becomuna.visit-origin';
const counted = 'becomuna.visits-counted';
const longest = 200;

/** Where a visit came from, read from its address and the page before it. */
export function originOf(
  search: string,
  referrer: string,
  ownHost: string,
): VisitOrigin {
  const query = new URLSearchParams(search);
  const said = (name: string) =>
    query.get(name)?.trim().slice(0, longest) || undefined;
  let host: string | undefined;
  try {
    host = referrer ? new URL(referrer).hostname : undefined;
  } catch {
    host = undefined;
  }
  const source = said('utm_source');
  const medium = said('utm_medium');
  const campaign = said('utm_campaign');
  return {
    ...(source ? { source } : {}),
    ...(medium ? { medium } : {}),
    ...(campaign ? { campaign } : {}),
    ...(host && host !== ownHost ? { referrer: host.slice(0, longest) } : {}),
  };
}

function read(key: string): unknown {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null') as unknown;
  } catch {
    return null;
  }
}
function keep(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Without storage the visit counts as direct from the next page on.
  }
}

/** The origin of this visit, kept until the tab closes. A link that names its
 * source counts again; opening another page of Becomuna does not. */
export function visitOrigin(): VisitOrigin {
  const now = originOf(
    window.location.search,
    document.referrer,
    window.location.hostname,
  );
  const before = read(stored);
  if (!now.source && before && typeof before === 'object') return before;
  keep(stored, now);
  return now;
}

/** The origin of a visit that began on a public page, if this one did. */
export function rememberedOrigin(): VisitOrigin | undefined {
  const before = read(stored);
  return before && typeof before === 'object' ? before : undefined;
}

/** True once for each program in a tab, so a reload is not another visit. */
export function countsAsVisit(programId: string): boolean {
  const before = read(counted);
  const programs = Array.isArray(before) ? (before as string[]) : [];
  if (programs.includes(programId)) return false;
  keep(counted, [...programs, programId]);
  return true;
}

/** A link to a program page that says where its visitors came from. */
export function sharedProgramLink(
  page: string,
  names: { source: string; medium?: string; campaign?: string },
): string {
  const url = new URL(page);
  for (const [key, value] of [
    ['utm_source', names.source],
    ['utm_medium', names.medium],
    ['utm_campaign', names.campaign],
  ] as const)
    if (value?.trim()) url.searchParams.set(key, value.trim());
  return url.href;
}
