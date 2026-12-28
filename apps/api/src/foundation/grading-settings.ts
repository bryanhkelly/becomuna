import { recordSchemaOf } from './http.js';

export const missingWork = {
  type: 'string',
  enum: ['block', 'zero', 'percent', 'exclude'],
  description:
    'Missing work: the teacher decides, counts as zero, counts as missingPercent, or is left out.',
} as const;
export const blockOrExclude = {
  type: 'string',
  enum: ['block', 'exclude'],
} as const;

/** Shared by class results (Learning) and period grading policies (SIS). */
export const gradingSettingsSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    missing: missingWork,
    missingPercent: { type: 'number', exclusiveMinimum: 0, maximum: 99.99 },
    missingGraceDays: { type: 'integer', minimum: 0, maximum: 90 },
    ungraded: blockOrExclude,
    undated: blockOrExclude,
  },
} as const;

export const gradingSettingsView = recordSchemaOf({
  missing: missingWork,
  missingPercent: { type: 'number', nullable: true },
  missingGraceDays: { type: 'integer' },
  ungraded: blockOrExclude,
  undated: blockOrExclude,
});

export interface GradingSettings {
  missing?: 'block' | 'zero' | 'percent' | 'exclude';
  missingPercent?: number;
  missingGraceDays?: number;
  ungraded?: 'block' | 'exclude';
  undated?: 'block' | 'exclude';
}

/** The settings a person can see and choose; the calculation method is fixed. */
export function gradingSettingsOf(settings: Record<string, unknown>) {
  const percent = settings['missingPercent'];
  return {
    missing: settings['missing'] as NonNullable<GradingSettings['missing']>,
    missingPercent: typeof percent === 'number' ? percent : null,
    missingGraceDays: Number(settings['missingGraceDays']),
    ungraded: settings['ungraded'] as NonNullable<GradingSettings['ungraded']>,
    undated: settings['undated'] as NonNullable<GradingSettings['undated']>,
  };
}
