import type { WorkspaceSearchGroup } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { familyPath } from './family.js';
import { recordPath } from './record-routes.js';

export type RecordMatch =
  paths['/api/v1/me/record-search']['get']['responses'][200]['content']['application/json']['items'][number];

const groups = [
  { id: 'children', label: 'My Family', kinds: ['child'] },
  { id: 'people', label: 'People', kinds: ['person', 'contact'] },
  { id: 'classes', label: 'Classes', kinds: ['class'] },
  { id: 'programs', label: 'Programs', kinds: ['program'] },
  { id: 'sites', label: 'Sites', kinds: ['site'] },
] as const satisfies readonly {
  id: string;
  label: string;
  kinds: readonly RecordMatch['kind'][];
}[];

/** Where a match opens; null when it names no organization it needs. */
export function matchPath(match: RecordMatch): string | null {
  const { id, organizationId } = match;
  switch (match.kind) {
    case 'child':
      return familyPath(id);
    case 'contact':
      return `/people?person=${encodeURIComponent(id)}`;
    case 'class':
      return recordPath({ kind: 'class', classId: id });
    case 'program':
      return recordPath({ kind: 'program', programId: id });
    case 'person':
      return organizationId
        ? recordPath({ kind: 'person', organizationId, personId: id })
        : null;
    case 'site':
      return organizationId
        ? recordPath({ kind: 'site', organizationId, siteId: id })
        : null;
  }
}

/** Matches grouped by what they are, leaving out empty groups. */
export function recordGroups(
  matches: readonly RecordMatch[],
): WorkspaceSearchGroup[] {
  return groups
    .map(({ id, label, kinds }) => ({
      id: `records-${id}`,
      label,
      items: matches
        .filter((match) =>
          (kinds as readonly RecordMatch['kind'][]).includes(match.kind),
        )
        .flatMap((match) => {
          const href = matchPath(match);
          return href
            ? [
                {
                  id: href,
                  label: match.title,
                  ...(match.detail ? { detail: match.detail } : {}),
                },
              ]
            : [];
        }),
    }))
    .filter((group) => group.items.length > 0);
}
