import type { paths } from '@becomuna/sdk';

const progressPath =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/setup-progress' as const;

export type LaunchSetupProgress =
  paths[typeof progressPath]['get']['responses'][200]['content']['application/json'];

export { progressPath as launchSetupProgressPath };

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * What each part of setup has so far, read from the site's own records, and
 * whether that part counts as done. Launch Studio's sections and site
 * settings' setup list show the same words.
 */
export function setupStatus(progress: LaunchSetupProgress | undefined) {
  if (!progress) return undefined;
  const missingLabel: Record<string, string> = {
    description: 'a description',
    contact: 'public contact',
    address: 'the physical address',
    mailing_address: 'a mailing address',
  };
  const {
    websites,
    publishedWebsites,
    invitationsSent,
    invitationsAccepted,
    programs,
    classes,
  } = progress;
  return {
    siteDetails: {
      done: progress.siteDetails.missing.length === 0,
      summary:
        progress.siteDetails.missing.length === 0
          ? 'Complete'
          : `Add ${progress.siteDetails.missing
              .map((item) => missingLabel[item] ?? item)
              .join(' and ')}`,
    },
    website: {
      done: publishedWebsites > 0,
      summary:
        publishedWebsites > 0
          ? 'Website published'
          : websites > 0
            ? 'Website not published yet'
            : 'No website yet',
    },
    team: {
      done: invitationsAccepted > 0,
      summary:
        invitationsSent === 0
          ? 'No invitations yet'
          : `${plural(invitationsSent, 'invitation', 'invitations')} sent, ${invitationsAccepted} accepted`,
    },
    programs: {
      done: programs > 0 && classes > 0,
      summary:
        programs === 0
          ? 'No programs yet'
          : `${plural(programs, 'program', 'programs')}, ${
              classes === 0
                ? 'no classes yet'
                : plural(classes, 'class', 'classes')
            }`,
    },
  };
}

const studioPattern =
  /^\/organizations\/[^/?#]+\/operations\/[^/?#]+\/sites\/[^/?#]+\/launches\/[^/?#]+\/studio(\?[^#]*)?$/;

/**
 * The Launch Studio page a destination was opened from, when its `return`
 * search parameter names one. Only a Launch Studio path in this app is
 * accepted, so the link can't lead anywhere else.
 */
export function launchReturnHref(search: URLSearchParams): string | undefined {
  const value = search.get('return');
  return value && studioPattern.test(value) ? value : undefined;
}

/** A destination link that offers the way back to this Launch Studio page. */
export function withLaunchReturn(href: string, studioHref: string): string {
  const separator = href.includes('?') ? '&' : '?';
  return `${href}${separator}return=${encodeURIComponent(studioHref)}`;
}
