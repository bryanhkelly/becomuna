import { gradingSettingsOf, gradingSettingsView } from './grading-settings.js';
import { recordSchemaOf } from './http.js';

/** The grading rules a curriculum plan recommends for its classes. */
export const plannedGradingView = {
  ...recordSchemaOf({
    settings: gradingSettingsView,
    bands: {
      type: 'array',
      items: recordSchemaOf({
        label: { type: 'string' },
        minPercent: { type: 'number' },
      }),
    },
  }),
  nullable: true,
} as const;

/** The rules as planned, with what the plan leaves out at its default. */
export function plannedGradingOf(grading: Record<string, unknown> | null) {
  if (!grading) return null;
  const { bands, ...settings } = grading;
  return {
    settings: gradingSettingsOf({
      missing: 'block',
      missingGraceDays: 0,
      ungraded: 'block',
      undated: 'block',
      ...settings,
    }),
    bands: (bands ?? []) as { label: string; minPercent: number }[],
  };
}
