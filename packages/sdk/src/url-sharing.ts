import {
  buildNavigationLink,
  type NavigationDestination,
  type NavigationLink,
} from './url-destinations.js';

export interface ShareLink extends NavigationLink {
  absoluteUrl: string;
  access: 'sign-in-required' | 'resolve-managed-link';
}

/**
 * Use a deployment-controlled HTTPS origin, not a pasted URL or Host header.
 * A shareable address is not evidence of destination availability or access.
 * Private links remain private; Go Link targets require server resolution.
 */
export function buildShareLink(
  destination: NavigationDestination,
  configuredOrigin: string,
): ShareLink {
  let origin: URL;
  try {
    origin = new URL(configuredOrigin);
  } catch {
    throw new Error('Invalid sharing origin');
  }
  if (
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.port ||
    (configuredOrigin !== origin.origin &&
      configuredOrigin !== origin.origin + '/')
  ) {
    throw new Error('Invalid sharing origin');
  }
  const link = buildNavigationLink(destination);
  return {
    ...link,
    absoluteUrl: origin.origin + link.href,
    access:
      link.audience === 'private-workspace'
        ? 'sign-in-required'
        : 'resolve-managed-link',
  };
}
