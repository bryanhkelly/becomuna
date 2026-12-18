import type { PersonalCalendarSource } from '@becomuna/sdk';

export function workspaceCalendarSourceLabel(
  source: PersonalCalendarSource,
): string {
  if (source === 'learning') return 'Class session';
  if (source === 'teaching') return 'Teaching';
  if (source === 'conference') return 'Conference';
  if (source === 'supervision') return 'Supervision';
  if (source === 'closure') return 'No classes';
  if (source === 'due') return 'Due date';
  return 'Facilitation';
}

export const workspaceCalendarTitle = 'Workspace calendar';

export const workspaceCalendarSummary =
  'Class sessions you learn or teach, plus conferences, supervision, facilitation, due dates and days with no classes in this workspace. Shown in local time.';

export const workspaceCalendarOmission =
  'Personal appointments and community events stay on My Calendar.';

export const accountCalendarSummary =
  'Class sessions, teaching, conferences, supervision duties, community events, personal appointments on your account and, for guardians, your children’s classes and due dates. Shown in local time.';

export const accountCalendarOmission =
  'Facilitation and the full schedule of this workspace stay on the workspace calendar.';
