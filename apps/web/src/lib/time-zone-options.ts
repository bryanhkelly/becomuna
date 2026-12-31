import { timeZoneLabel } from './calendar-time.js';

const unitedStates = [
  { value: 'America/New_York', label: 'Eastern' },
  { value: 'America/Chicago', label: 'Central' },
  { value: 'America/Denver', label: 'Mountain' },
  { value: 'America/Phoenix', label: 'Arizona, no daylight saving time' },
  { value: 'America/Los_Angeles', label: 'Pacific' },
  { value: 'America/Anchorage', label: 'Alaska' },
  { value: 'America/Adak', label: 'Aleutian Islands' },
  { value: 'Pacific/Honolulu', label: 'Hawaii' },
  { value: 'America/Puerto_Rico', label: 'Puerto Rico and Virgin Islands' },
  { value: 'Pacific/Guam', label: 'Guam and Northern Mariana Islands' },
  { value: 'Pacific/Pago_Pago', label: 'American Samoa' },
];

/** Every time zone of the United States, and the ones a school already uses. */
export function timeZoneOptions(...used: (string | null | undefined)[]) {
  const others = [...new Set(used)].filter(
    (zone): zone is string =>
      Boolean(zone) && !unitedStates.some((item) => item.value === zone),
  );
  return [
    ...unitedStates,
    ...others.map((zone) => ({ value: zone, label: timeZoneLabel(zone) })),
  ];
}
