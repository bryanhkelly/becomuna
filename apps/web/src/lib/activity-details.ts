import { codeLabel } from './format.js';

/**
 * The parts of an activity's stored content a learner can read: text, numbers
 * and lists of either. References and settings the application uses are left
 * out, so nothing is shown as raw data.
 */
export function activityDetails(
  configuration: unknown,
): { label: string; value: string; href?: string }[] {
  if (typeof configuration === 'string')
    return configuration.trim()
      ? [{ label: 'Instructions', value: configuration.trim() }]
      : [];
  if (
    typeof configuration !== 'object' ||
    configuration === null ||
    Array.isArray(configuration)
  )
    return [];
  return Object.entries(configuration).flatMap(([key, stored]) => {
    if (/(?:ids?|sha256|version|revision|key)$/i.test(key)) return [];
    const parts = (Array.isArray(stored) ? stored : [stored]) as unknown[];
    if (
      !parts.length ||
      !parts.every(
        (part) => typeof part === 'string' || typeof part === 'number',
      )
    )
      return [];
    const value = parts.join(', ').trim();
    if (!value) return [];
    const label = codeLabel(
      key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase(),
    );
    return [
      {
        label,
        value,
        ...(/^https:\/\/\S+$/.test(value) ? { href: value } : {}),
      },
    ];
  });
}
