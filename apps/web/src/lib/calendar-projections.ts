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
