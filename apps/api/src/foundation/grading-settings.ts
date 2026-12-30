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

const gradingMethod = {
  type: 'string',
  enum: ['total_points', 'weighted_categories'],
  description:
    'Every point counts the same, or each category counts for its weight.',
} as const;
/** The kinds of work a category may take without being chosen by hand. */
const workKinds = {
  type: 'array',
  uniqueItems: true,
  items: {
    type: 'string',
    enum: [
      'assignment',
      'assessment',
      'offline_work',
      'participation',
      'presentation',
      'other',
    ],
  },
} as const;
export const gradeCategoryKey = {
  type: 'string',
  pattern: '^[a-z0-9][a-z0-9-]{0,39}$',
} as const;

/** Shared by class results (Learning) and period grading policies (SIS). */
export const gradingSettingsSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    method: {
      ...gradingMethod,
      description: `${gradingMethod.description} Sending a method or categories replaces both.`,
    },
    categories: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      description:
        'Weights are required with weighted_categories, where they add up to 100, and refused otherwise.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'name'],
        properties: {
          key: gradeCategoryKey,
          name: { type: 'string', minLength: 1, maxLength: 80 },
          weight: { type: 'number', exclusiveMinimum: 0, maximum: 100 },
          dropLowest: { type: 'integer', minimum: 0, maximum: 20 },
          kinds: workKinds,
        },
      },
    },
    missing: missingWork,
    missingPercent: { type: 'number', exclusiveMinimum: 0, maximum: 99.99 },
    missingGraceDays: { type: 'integer', minimum: 0, maximum: 90 },
    ungraded: blockOrExclude,
    undated: blockOrExclude,
  },
} as const;

export const gradingSettingsView = recordSchemaOf({
  method: gradingMethod,
  categories: {
    type: 'array',
    items: recordSchemaOf({
      key: { type: 'string' },
      name: { type: 'string' },
      weight: { type: 'number', nullable: true },
      dropLowest: { type: 'integer' },
      kinds: workKinds,
    }),
  },
  missing: missingWork,
  missingPercent: { type: 'number', nullable: true },
  missingGraceDays: { type: 'integer' },
  ungraded: blockOrExclude,
  undated: blockOrExclude,
});

type WorkKind = (typeof workKinds)['items']['enum'][number];

interface GradeCategory {
  key: string;
  name: string;
  weight?: number;
  dropLowest?: number;
  kinds?: WorkKind[];
}

export interface GradingSettings {
  method?: (typeof gradingMethod)['enum'][number];
  categories?: GradeCategory[];
  missing?: 'block' | 'zero' | 'percent' | 'exclude';
  missingPercent?: number;
  missingGraceDays?: number;
  ungraded?: 'block' | 'exclude';
  undated?: 'block' | 'exclude';
}

/** The settings a person can see and choose. */
export function gradingSettingsOf(settings: Record<string, unknown>) {
  const percent = settings['missingPercent'];
  const categories = (settings['categories'] ?? []) as GradeCategory[];
  return {
    method: settings['method'] as NonNullable<GradingSettings['method']>,
    categories: categories.map((category) => ({
      key: category.key,
      name: category.name,
      weight: category.weight ?? null,
      dropLowest: category.dropLowest ?? 0,
      kinds: category.kinds ?? [],
    })),
    missing: settings['missing'] as NonNullable<GradingSettings['missing']>,
    missingPercent: typeof percent === 'number' ? percent : null,
    missingGraceDays: Number(settings['missingGraceDays']),
    ungraded: settings['ungraded'] as NonNullable<GradingSettings['ungraded']>,
    undated: settings['undated'] as NonNullable<GradingSettings['undated']>,
  };
}
