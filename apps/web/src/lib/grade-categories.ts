import type { GradingSettings, GradingSettingsView } from './grading.js';
import { formText } from './operation-draft.js';

type Requested = NonNullable<GradingSettings['categories']>[number];
export type WorkKind = NonNullable<Requested['kinds']>[number];

/** One category as it is being typed. The id is the key it keeps when renamed. */
export interface GradeCategoryDraft {
  id: string;
  name: string;
  weight: string;
  dropLowest: string;
  kinds: readonly WorkKind[];
}

export const workKinds: readonly { value: WorkKind; label: string }[] = [
  { value: 'assignment', label: 'Assignments' },
  { value: 'assessment', label: 'Assessments' },
  { value: 'offline_work', label: 'Paper or offline work' },
  { value: 'participation', label: 'Participation' },
  { value: 'presentation', label: 'Presentations' },
  { value: 'other', label: 'Other work' },
];

export const gradingMethods = [
  { value: 'total_points', label: 'Total points: every point counts the same' },
  {
    value: 'weighted_categories',
    label: 'Weighted categories: each counts for a percentage',
  },
] as const;

export function gradeCategoryDrafts(
  categories: GradingSettingsView['categories'],
): GradeCategoryDraft[] {
  return categories.map((category) => ({
    id: category.key,
    name: category.name,
    weight: category.weight === null ? '' : String(category.weight),
    dropLowest: String(category.dropLowest),
    kinds: category.kinds,
  }));
}

/** Each kind of work goes to one category, so choosing one leaves the others. */
export function assignKind(
  drafts: readonly GradeCategoryDraft[],
  kind: WorkKind,
  categoryId: string,
): GradeCategoryDraft[] {
  return drafts.map((draft) => {
    const others = draft.kinds.filter((value) => value !== kind);
    return {
      ...draft,
      kinds: draft.id === categoryId ? [...others, kind] : others,
    };
  });
}

/** The weights entered so far, without the noise of adding decimals. */
export function totalWeight(drafts: readonly GradeCategoryDraft[]): number {
  const hundredths = drafts.reduce(
    (sum, draft) => sum + Math.round((Number(draft.weight) || 0) * 100),
    0,
  );
  return hundredths / 100;
}

/** What is wrong with the categories, if anything. */
export function gradeCategoriesProblem(
  drafts: readonly GradeCategoryDraft[],
  method: unknown,
): string | undefined {
  const weighted = method === 'weighted_categories';
  if (weighted && !drafts.length) return 'Add at least one category.';
  const names = drafts.map((draft) => draft.name.trim().toLowerCase());
  if (names.includes('')) return 'Name every category.';
  if (new Set(names).size !== names.length)
    return 'Give each category a different name.';
  if (
    drafts.some(
      ({ dropLowest }) =>
        !/^\d+$/.test(dropLowest.trim() || '0') || Number(dropLowest) > 20,
    )
  )
    return 'Enter how many scores to drop as a whole number from 0 to 20.';
  if (!weighted) return undefined;
  if (
    drafts.some(
      ({ weight }) =>
        !/^\d+(\.\d{1,2})?$/.test(weight.trim()) || Number(weight) <= 0,
    )
  )
    return 'Give every category a weight above zero.';
  const total = totalWeight(drafts);
  return total === 100
    ? undefined
    : `The weights add up to ${total}%. They must add up to 100%.`;
}

/**
 * The method and categories a form asks for: its own edits, or else the ones
 * the settings already have, which a change to other settings must keep.
 */
export function gradeCategorySettings(
  values: Readonly<Record<string, unknown>>,
): Pick<GradingSettings, 'method' | 'categories'> {
  const method = gradingMethods.find(
    ({ value }) => value === values['method'],
  )?.value;
  if (!method) return {};
  const drafts = (values['gradeCategories'] ??
    gradeCategoryDrafts(
      (values['categories'] ?? []) as GradingSettingsView['categories'],
    )) as readonly GradeCategoryDraft[];
  if (!drafts.length) return { method };
  return {
    method,
    categories: drafts.map((draft) => ({
      key: draft.id,
      name: draft.name.trim(),
      ...(method === 'weighted_categories'
        ? { weight: Number(draft.weight) }
        : {}),
      dropLowest: Number(formText(draft.dropLowest).trim() || 0),
      kinds: [...draft.kinds],
    })),
  };
}

/** How the grade is worked out, in one line. */
export function gradeCategoriesText(
  settings: Pick<GradingSettingsView, 'method' | 'categories'>,
): string {
  if (!settings.categories.length) return 'Total points';
  const list = settings.categories.map(({ name, weight, dropLowest }) =>
    [
      weight === null ? name : `${name} ${weight}%`,
      dropLowest ? `(lowest ${dropLowest} dropped)` : '',
    ]
      .filter(Boolean)
      .join(' '),
  );
  return `${settings.method === 'weighted_categories' ? 'Weighted' : 'Total points'}: ${list.join(', ')}`;
}
