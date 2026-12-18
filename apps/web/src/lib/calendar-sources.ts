import type { PersonalCalendarSource } from '@becomuna/sdk';

export function calendarSources(
  capabilities: readonly string[],
  roles: readonly string[],
): PersonalCalendarSource[] {
  const sources: PersonalCalendarSource[] = [];
  if (capabilities.includes('read_learner')) sources.push('learning', 'due');
  if (
    roles.some((role) =>
      /teacher|instructor|educator|facilitator|scorer|assessor|supervisor/i.test(
        role,
      ),
    )
  ) {
    sources.push('teaching', 'facilitation', 'supervision');
  }
  if (
    capabilities.includes('guardian_relationship') ||
    capabilities.includes('write_conference')
  )
    sources.push('conference');
  if (sources.length) sources.push('closure');
  return sources;
}
