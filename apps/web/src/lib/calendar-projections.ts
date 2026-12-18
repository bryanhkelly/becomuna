import type { PersonalCalendarSource } from '@becomuna/sdk';

export function workspaceCalendarSourceLabel(
  source: PersonalCalendarSource,
): string {
  if (source === 'learning') return 'Class session';
  if (source === 'teaching') return 'Teaching';
  if (source === 'conference') return 'Conference';
  if (source === 'supervision') return 'Supervision';
  return 'Facilitation';
}

export const workspaceCalendarTitle = 'Workspace calendar';

export const workspaceCalendarSummary =
  'Class sessions you learn or teach, plus conferences, supervision, and facilitation in this workspace. Shown in local time.';

export const workspaceCalendarOmission =
  'Personal appointments and community events stay on My Calendar.';

export const accountCalendarSummary =
  'Class sessions, teaching, conferences, supervision duties, community events and personal appointments on your account. Shown in local time.';

export const accountCalendarOmission =
  'Facilitation and the full schedule of this workspace stay on the workspace calendar.';
