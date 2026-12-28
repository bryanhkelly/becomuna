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
