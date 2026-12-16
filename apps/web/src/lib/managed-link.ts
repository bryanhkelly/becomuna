import { decodeUuidPathParam, type paths } from '@becomuna/sdk';

type ResolvedLink =
  paths['/api/v1/go/{code}/destination']['get']['responses'][200]['content']['application/json'];

export function resolvedLearningPath(link: ResolvedLink): string | null {
  if (
    link.kind === 'website' &&
    link.websiteId &&
    link.classId === null &&
    link.siteId === null &&
    link.destination
  )
    return managedBrowserDestination(link.destination);
  if (
    link.kind !== 'class' ||
    link.websiteId !== null ||
    link.siteId !== null ||
    link.destination !== null ||
    !link.classId
  )
    return null;
  const id = decodeUuidPathParam(link.classId);
  return id && id === link.classId.toLowerCase() ? `/register/${id}` : null;
}

export function classLinkWindow(start: string, end: string) {
  const startsAt = new Date(start);
  const expiresAt = end ? new Date(end) : null;
  if (
    !Number.isFinite(startsAt.getTime()) ||
    (expiresAt &&
      (!Number.isFinite(expiresAt.getTime()) || expiresAt <= startsAt))
  )
    throw new Error('Choose a valid start and an expiration after the start.');
  return {
    startsAt: startsAt.toISOString(),
    expiresAt: expiresAt?.toISOString() ?? null,
  };
}

/** Map only established browser destinations. A resolution is not access. */
export function managedBrowserDestination(destination: string): string | null {
  switch (destination) {
    case '/learn/enroll':
      return '/discover';
    case '/learn/activity':
    case '/learn/my-activity':
    case '/learn/my-courses':
    case '/learn/my-programs':
      return '/learning';
    default:
      return null;
  }
}

export function validManagedCode(code: string): boolean {
  return /^[A-Za-z0-9_-]{6,80}$/.test(code);
}

/** Project only meaningful transitions; the canonical command rechecks authority and eligibility. */
export function classLinkActions(
  state: string,
): ('pause' | 'resume' | 'revoke')[] {
  switch (state) {
    case 'active':
    case 'scheduled':
      return ['pause', 'revoke'];
    case 'paused':
      return ['resume', 'revoke'];
    case 'expired':
    case 'unavailable':
      return ['revoke'];
    default:
      return [];
  }
}
