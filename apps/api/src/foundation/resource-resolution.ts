import { createHash } from 'node:crypto';
import { isIP } from 'node:net';

export type ResourceProvider =
  | 'zoom'
  | 'teams'
  | 'google_meet'
  | 'youtube'
  | 'vimeo'
  | 'loom'
  | 'google_drive'
  | 'microsoft_files'
  | 'web';

export type ResourceKind =
  | 'meeting'
  | 'recording'
  | 'video'
  | 'playlist'
  | 'document'
  | 'file'
  | 'website';

export interface ResourceDescriptor {
  provider: ResourceProvider;
  kind: ResourceKind;
  externalKey: string;
  canonicalUrl: string;
  resolution: 'recognized' | 'unclassified';
  access: 'unknown';
  presentation: readonly ('external' | 'embed_candidate' | 'sdk_candidate')[];
}

/** Access URLs can contain bearer-like secrets. Never return them in a public
 * descriptor, log them, or use them as a globally unique resource identity.
 */
export interface ResourceResolution {
  descriptor: ResourceDescriptor;
  restrictedAccessUrl: string;
}

const token = /^[A-Za-z0-9_-]{1,200}$/;
const videoId = /^[A-Za-z0-9_-]{11}$/;
const meetingCode = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function under(host: string, domain: string): boolean {
  return host === domain || host.endsWith('.' + domain);
}

function externalUrl(input: string): URL {
  if (
    input.length > 4096 ||
    input !== input.trim() ||
    [...input].some((character) => {
      const code = character.charCodeAt(0);
      return code <= 32 || code === 127 || character === '\\';
    })
  ) {
    throw new Error('Resource URL is invalid');
  }
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error('Resource URL is invalid');
  }
  const host = url.hostname;
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    isIP(host.replace(/^\[|\]$/g, '')) ||
    !host.includes('.') ||
    host.endsWith('.') ||
    /(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(host)
  ) {
    throw new Error('Resource URL is invalid');
  }
  return url;
}

/** Pure recognition only. No DNS, redirects, metadata fetching or rights
 * decisions. A candidate presentation mode is not an authorization grant.
 */
export function resolveResourceUrl(input: string): ResourceResolution {
  const url = externalUrl(input);
  const host = url.hostname;
  const path = url.pathname;
  const make = (
    provider: ResourceProvider,
    kind: ResourceKind,
    externalKey: string,
    canonicalUrl: string,
    presentation: ResourceDescriptor['presentation'] = ['external'],
  ): ResourceResolution => ({
    descriptor: {
      provider,
      kind,
      externalKey,
      canonicalUrl,
      resolution: provider === 'web' ? 'unclassified' : 'recognized',
      access: 'unknown',
      presentation,
    },
    restrictedAccessUrl: url.href,
  });

  if (under(host, 'zoom.us') || under(host, 'zoomgov.com')) {
    const meeting = path.match(/^\/(?:j|w)\/(\d{9,11})\/?$/);
    if (meeting?.[1]) {
      const key = host + ':' + meeting[1];
      return make('zoom', 'meeting', key, url.origin + path, [
        'external',
        'sdk_candidate',
      ]);
    }
    const personal = path.match(/^\/my\/([A-Za-z0-9._-]{1,200})\/?$/);
    if (personal?.[1]) {
      return make(
        'zoom',
        'meeting',
        host + ':personal:' + personal[1].toLowerCase(),
        url.origin + path,
        ['external', 'sdk_candidate'],
      );
    }
    if (/^\/rec\/(?:share|play)\//.test(path)) {
      return make('zoom', 'recording', digest(url.href), url.origin);
    }
  }
  if (host === 'teams.microsoft.com' || host === 'teams.live.com') {
    if (/^\/l\/meetup-join\/[^/]+\/\d+\/?$/.test(path)) {
      const key = digest(url.origin + path);
      return make('teams', 'meeting', key, url.origin, [
        'external',
        'sdk_candidate',
      ]);
    }
    if (/^\/meet\/[A-Za-z0-9_-]+\/?$/.test(path)) {
      return make('teams', 'meeting', digest(url.origin + path), url.origin);
    }
  }
  if (host === 'meet.google.com') {
    const code = path.slice(1);
    if (meetingCode.test(code)) {
      return make('google_meet', 'meeting', code, url.origin + '/' + code);
    }
  }
  if (host === 'youtu.be' || under(host, 'youtube.com')) {
    const list = url.searchParams.get('list');
    const id =
      host === 'youtu.be'
        ? path.slice(1)
        : path === '/watch'
          ? url.searchParams.get('v')
          : path.match(/^\/(?:live|embed|shorts)\/([^/]+)$/)?.[1];
    if (id && videoId.test(id)) {
      return make(
        'youtube',
        'video',
        id,
        'https://www.youtube.com/watch?v=' + id,
        ['external', 'embed_candidate'],
      );
    }
    if (path === '/playlist' && list && token.test(list)) {
      return make(
        'youtube',
        'playlist',
        list,
        'https://www.youtube.com/playlist?list=' + list,
        ['external', 'embed_candidate'],
      );
    }
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = path.match(/^\/(?:video\/)?(\d{1,15})(?:\/[a-z0-9]+)?\/?$/)?.[1];
    if (id) {
      return make('vimeo', 'video', id, 'https://vimeo.com/' + id, [
        'external',
        'embed_candidate',
      ]);
    }
  }
  if (host === 'www.loom.com' || host === 'loom.com') {
    const id = path.match(/^\/(?:share|embed)\/([a-f0-9]{32})\/?$/)?.[1];
    if (id) {
      return make('loom', 'recording', id, 'https://www.loom.com/share/' + id, [
        'external',
        'embed_candidate',
      ]);
    }
  }
  if (host === 'docs.google.com' || host === 'drive.google.com') {
    const match = path.match(
      /^\/(document|spreadsheets|presentation|file)\/d\/([^/]+)/,
    );
    if (match?.[1] && match[2] && token.test(match[2])) {
      const kind = match[1] === 'file' ? 'file' : 'document';
      const canonical = url.origin + '/' + match[1] + '/d/' + match[2];
      return make('google_drive', kind, match[2], canonical);
    }
  }
  if (host === '1drv.ms' || under(host, 'sharepoint.com')) {
    return make('microsoft_files', 'file', digest(url.href), url.origin);
  }
  // Opaque URLs may contain secret path components as well as query tokens.
  return make('web', 'website', digest(url.href), url.origin);
}
