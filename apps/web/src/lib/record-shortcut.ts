import type { paths } from '@becomuna/sdk';
import { recordPath, type RecordKind } from './record-routes.js';

/** A record's name as its own page would show it now, from the API. */
export type RecordName =
  paths['/api/v1/me/favorites']['get']['responses'][200]['content']['application/json']['items'][number];
type ShortcutKind = RecordName['kind'] & RecordKind;

const kindLabels: Record<ShortcutKind, string> = {
  organization: 'Organization',
  class: 'Class',
  deployment: 'Site program',
  program: 'Program',
  event: 'Event',
  person: 'Person',
};

export interface RecordShortcut {
  href: string;
  title: string;
  kindLabel: string;
  detail: string | null;
  favorite: boolean;
}

export function recordShortcut({
  kind,
  id,
  organizationId,
  title,
  detail,
  favorite,
}: RecordName): RecordShortcut {
  const shortcut = { title, detail, favorite, kindLabel: kindLabels[kind] };
  switch (kind) {
    case 'organization':
      return { ...shortcut, href: recordPath({ kind, organizationId: id }) };
    case 'class':
      return { ...shortcut, href: recordPath({ kind, classId: id }) };
    case 'deployment':
      return { ...shortcut, href: recordPath({ kind, deploymentId: id }) };
    case 'program':
      return { ...shortcut, href: recordPath({ kind, programId: id }) };
    case 'event':
      return { ...shortcut, href: recordPath({ kind, eventId: id }) };
    case 'person':
      return {
        ...shortcut,
        href: recordPath({ kind, organizationId, personId: id }),
      };
  }
}
