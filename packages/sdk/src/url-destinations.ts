import { compactResourceId } from './url-identity.js';

export interface FriendlySiteIdentity {
  organizationSlug: string;
  siteSlug: string;
}

export type SiteDestination =
  | 'site'
  | 'site-profile'
  | 'site-launch'
  | 'site-website';

export type NavigationDestination =
  | {
      kind: SiteDestination;
      siteId: string;
      identity?: FriendlySiteIdentity;
    }
  | { kind: 'class'; classId: string }
  | { kind: 'assignment'; assignmentId: string }
  | { kind: 'action'; actionId: string }
  | { kind: 'go'; code: string };

export interface NavigationLink {
  href: string;
  audience: 'private-workspace' | 'managed-distribution';
}

/** Friendly names are route identities, not credentials or public tokens. */
export function validFriendlySlug(value: string): boolean {
  return value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

export function friendlySiteBase(identity: FriendlySiteIdentity): string {
  if (
    !validFriendlySlug(identity.organizationSlug) ||
    !validFriendlySlug(identity.siteSlug)
  ) {
    throw new Error('Invalid site route identity');
  }
  return '/o/' + identity.organizationSlug + '/' + identity.siteSlug;
}

/**
 * Canonical browser-path conventions, not API paths or an authorization
 * decision. A future browser router must resolve the reference through the
 * authorized domain API. A Go Link is managed separately from private routes.
 */
export function buildNavigationLink(
  destination: NavigationDestination,
): NavigationLink {
  const workspace = (href: string): NavigationLink => ({
    href,
    audience: 'private-workspace',
  });
  switch (destination.kind) {
    case 'site':
    case 'site-profile':
    case 'site-launch':
    case 'site-website': {
      const id = compactResourceId(destination.siteId);
      const base = destination.identity
        ? friendlySiteBase(destination.identity)
        : '/sites/' + id;
      switch (destination.kind) {
        case 'site':
          return workspace(base);
        case 'site-profile':
          return workspace(base + '/profile');
        case 'site-launch':
          return workspace(
            destination.identity
              ? base + '/launch'
              : '/launch/site?siteId=' + id,
          );
        case 'site-website':
          return workspace(
            destination.identity
              ? base + '/website'
              : '/site-website?siteId=' + id,
          );
      }
      throw new Error('Unsupported site destination');
    }
    case 'class':
      return workspace('/class/' + compactResourceId(destination.classId));
    case 'assignment':
      return workspace(
        '/student/assignments/' + compactResourceId(destination.assignmentId),
      );
    case 'action':
      return workspace('/actions/' + compactResourceId(destination.actionId));
    case 'go':
      if (!/^[A-Za-z0-9_-]{6,80}$/.test(destination.code)) {
        throw new Error('Invalid Go Link code');
      }
      return {
        href: '/go/' + destination.code,
        audience: 'managed-distribution',
      };
  }
}
