import { z } from 'zod';
import { deterministicId } from '../../foundation/identity.js';
import type {
  CurriculumPlan,
  CurriculumPlanProblem,
} from './curriculum-plan.js';

/** The assignments, assessments and grading rules a curriculum plan can hold. */

export const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/);
export const title = z.string().trim().min(1).max(300);
const text = (maximum: number) => z.string().trim().min(1).max(maximum);
const points = z
  .number()
  .positive()
  .max(1_000_000)
  .refine((value) => decimals(value, 2), 'Use at most two decimals');
const categoryKey = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9-]{0,39}$/,
    'Use lowercase letters, digits and hyphens, at most 40 characters',
  );
const workKind = z.enum([
  'assignment',
  'assessment',
  'offline_work',
  'participation',
  'presentation',
  'other',
]);
type WorkKind = z.infer<typeof workKind>;

export const plannedAssignment = z.strictObject({
  key,
  title,
  instructions: text(12_000),
  points,
  gradeCategory: categoryKey.optional(),
  rubric: z
    .array(
      z.strictObject({
        title: text(200),
        description: text(2000).optional(),
        points,
      }),
    )
    .min(1)
    .max(20)
    .optional(),
});

const question = {
  key,
  prompt: text(4000),
  instructions: text(2000).optional(),
  points,
  // How a person scores an answer. Learners never receive it.
  criteria: text(4000).optional(),
  // Why the answer is right. A learner reads it once the result is released.
  explanation: text(4000).optional(),
  // The goals of the lesson it checks: 1 is the first of its objectives.
  objectives: z.array(z.number().int().positive()).min(1).max(50).optional(),
};
const choices = z
  .array(z.strictObject({ key, text: text(1000) }))
  .min(2)
  .max(20);
export const plannedQuestion = z.discriminatedUnion('kind', [
  z.strictObject({
    ...question,
    kind: z.literal('single_choice'),
    choices,
    answer: key,
  }),
  z.strictObject({
    ...question,
    kind: z.literal('multiple_choice'),
    choices,
    answer: z.array(key).min(1).max(20),
  }),
  z.strictObject({
    ...question,
    kind: z.literal('true_false'),
    answer: z.boolean(),
  }),
  z.strictObject({
    ...question,
    kind: z.literal('numeric'),
    answer: z
      .number()
      .min(-1e12)
      .max(1e12)
      .refine((value) => decimals(value, 6), 'Use at most six decimals'),
  }),
  z.strictObject({
    ...question,
    kind: z.enum(['short_text', 'long_text']),
    answer: text(4000),
  }),
]);
export type PlannedQuestion = z.infer<typeof plannedQuestion>;

export const plannedAssessment = z.strictObject({
  key,
  title,
  purpose: z.enum(['assessed', 'formative']),
  gradeCategory: categoryKey.optional(),
  // A learner reads the questions of an attempt in one request of up to 99.
  questions: z.array(plannedQuestion).min(1).max(99),
});

export const plannedGrading = z.strictObject({
  method: z.enum(['total_points', 'weighted_categories']),
  categories: z
    .array(
      z.strictObject({
        key: categoryKey,
        name: text(80),
        weight: z
          .number()
          .positive()
          .max(100)
          .refine((value) => decimals(value, 2), 'Use at most two decimals')
          .optional(),
        dropLowest: z.number().int().min(0).max(20).optional(),
        kinds: z.array(workKind).max(6).optional(),
      }),
    )
    .min(1)
    .max(20)
    .optional(),
  missing: z.enum(['block', 'zero', 'percent', 'exclude']).optional(),
  missingPercent: z
    .number()
    .positive()
    .lt(100)
    .refine((value) => decimals(value, 2), 'Use at most two decimals')
    .optional(),
  missingGraceDays: z.number().int().min(0).max(90).optional(),
  ungraded: z.enum(['block', 'exclude']).optional(),
  undated: z.enum(['block', 'exclude']).optional(),
  bands: z
    .array(
      z.strictObject({
        // The grading forms write a grade as "label: percentage".
        label: text(20).regex(/^[^:\n]+$/, 'Leave out colons and line breaks'),
        minPercent: z
          .number()
          .min(0)
          .max(100)
          .refine((value) => decimals(value, 2), 'Use at most two decimals'),
      }),
    )
    .min(1)
    .max(30)
    .optional(),
});

function decimals(value: number, places: number) {
  return Number(value.toFixed(places)) === value;
}

/** A sum of amounts with at most two decimals, without binary rounding. */
export function total(amounts: readonly number[]) {
  return amounts.reduce((sum, value) => sum + Math.round(value * 100), 0) / 100;
}

function repeated(values: readonly string[]) {
  return values.findIndex((value, index) => values.indexOf(value) !== index);
}

function questionProblems(item: PlannedQuestion): [string, string][] {
  if (!('choices' in item)) return [];
  const keys = item.choices.map((choice) => choice.key.toLowerCase());
  const texts = item.choices.map((choice) => choice.text.toLowerCase());
  const answers = [item.answer].flat();
  const problems: [string, string][] = [];
  const sameKey = repeated(keys);
  if (sameKey >= 0) {
    problems.push([`choices.${sameKey}.key`, 'Two choices have this key']);
  }
  const sameText = repeated(texts);
  if (sameText >= 0) {
    problems.push([`choices.${sameText}.text`, 'Two choices read the same']);
  }
  // Scoring finds a choice by its key or by its text.
  texts.forEach((value, index) => {
    const named = keys.indexOf(value);
    if (named >= 0 && named !== index) {
      problems.push([
        `choices.${index}.text`,
        'This is the key of another choice',
      ]);
    }
  });
  if (repeated(answers) >= 0) {
    problems.push(['answer', 'A choice is named twice']);
  }
  for (const answer of answers) {
    if (!item.choices.some((choice) => choice.key === answer)) {
      problems.push(['answer', `No choice has the key ${answer}`]);
    }
  }
  return problems;
}

function gradingProblems(
  grading: z.infer<typeof plannedGrading>,
): [string, string][] {
  const problems: [string, string][] = [];
  const { categories = [], bands } = grading;
  const weighted = grading.method === 'weighted_categories';
  if (weighted && !categories.length) {
    problems.push(['categories', 'Weighted grading needs categories']);
  }
  const names = categories.map((category) => category.name.toLowerCase());
  const taken = new Set<WorkKind>();
  categories.forEach((category, index) => {
    const at = `categories.${index}`;
    if (categories.findIndex((other) => other.key === category.key) !== index) {
      problems.push([`${at}.key`, `Duplicate category ${category.key}`]);
    }
    if (workKind.safeParse(category.key).success) {
      problems.push([`${at}.key`, `${category.key} is a kind of work`]);
    }
    if (names.indexOf(names[index]!) !== index) {
      problems.push([`${at}.name`, `Duplicate category ${category.name}`]);
    }
    if (weighted !== (category.weight !== undefined)) {
      problems.push([
        `${at}.weight`,
        weighted
          ? 'Give every category a weight'
          : 'Only weighted_categories uses weights',
      ]);
    }
    for (const kind of category.kinds ?? []) {
      if (taken.has(kind)) {
        problems.push([`${at}.kinds`, `Two places take ${kind}`]);
      }
      taken.add(kind);
    }
  });
  const weights = total(categories.map((category) => category.weight ?? 0));
  if (weighted && categories.length && weights !== 100) {
    problems.push(['categories', `The weights add up to ${weights}, not 100`]);
  }
  if (
    (grading.missing === 'percent') !==
    (grading.missingPercent !== undefined)
  ) {
    problems.push([
      'missingPercent',
      'Give missingPercent with missing "percent", and only then',
    ]);
  }
  if (bands) {
    if (repeated(bands.map((band) => band.label)) >= 0) {
      problems.push(['bands', 'Two grades have the same label']);
    }
    if (repeated(bands.map((band) => String(band.minPercent))) >= 0) {
      problems.push(['bands', 'Two grades start at the same percentage']);
    }
    if (!bands.some((band) => band.minPercent === 0)) {
      problems.push(['bands', 'One grade must start at 0']);
    }
  }
  return problems;
}

/** The lessons each course teaches, by lesson key. */
function taughtLessons(plan: CurriculumPlan) {
  const modules = new Map(plan.modules.map((item) => [item.key, item]));
  return plan.courses.map((course, index) => ({
    course,
    index,
    lessons: new Set(
      course.lessonKeys ??
        course.moduleKeys.flatMap((id) => modules.get(id)?.lessonKeys ?? []),
    ),
  }));
}

/** What planned work and grading rules get wrong that their shape cannot show. */
export function plannedWorkProblems(
  plan: CurriculumPlan,
): CurriculumPlanProblem[] {
  const problems: CurriculumPlanProblem[] = [];
  const courses = taughtLessons(plan);
  plan.lessons.forEach((lesson, lessonIndex) => {
    const path = `lessons.${lessonIndex}`;
    const report = (at: string, message: string) =>
      problems.push({ path: `${path}.${at}`, message });
    const placed = (at: string, category: string | undefined) => {
      if (!category) return;
      const teaching = courses.filter(({ lessons }) => lessons.has(lesson.key));
      for (const { course } of teaching) {
        if (!course.grading?.categories?.some(({ key }) => key === category)) {
          report(
            `${at}.gradeCategory`,
            `Course ${course.key} has no grading category ${category}`,
          );
        }
      }
    };
    const { assignments = [], assessments = [] } = lesson;
    const work = [
      ...assignments.map((item, index) => [`assignments.${index}`, item.key]),
      ...assessments.map((item, index) => [`assessments.${index}`, item.key]),
    ] as const;
    work.forEach(([at, name], index) => {
      if (work.findIndex(([, other]) => other === name) !== index) {
        report(`${at!}.key`, `Duplicate key in ${lesson.key}: ${name}`);
      }
    });
    assignments.forEach((item, index) => {
      const at = `assignments.${index}`;
      placed(at, item.gradeCategory);
      if (!item.rubric) return;
      const sum = total(item.rubric.map((criterion) => criterion.points));
      if (sum !== item.points) {
        report(
          `${at}.rubric`,
          `The rubric adds up to ${sum}, not the ${item.points} points of the assignment`,
        );
      }
    });
    assessments.forEach((item, index) => {
      const at = `assessments.${index}`;
      placed(at, item.gradeCategory);
      if (item.gradeCategory && item.purpose === 'formative') {
        report(
          `${at}.gradeCategory`,
          'A formative assessment does not count in grades',
        );
      }
      const keys = item.questions.map((asked) => asked.key);
      const same = repeated(keys);
      if (same >= 0) {
        report(
          `${at}.questions.${same}.key`,
          `Duplicate key in ${item.key}: ${keys[same]}`,
        );
      }
      item.questions.forEach((asked, position) => {
        const goals = asked.objectives ?? [];
        goals.forEach((goal, index) => {
          if (goal > lesson.objectives.length) {
            report(
              `${at}.questions.${position}.objectives.${index}`,
              `Lesson ${lesson.key} has ${lesson.objectives.length} objectives, so there is no objective ${goal}`,
            );
          } else if (goals.indexOf(goal) !== index) {
            report(
              `${at}.questions.${position}.objectives.${index}`,
              `Objective ${goal} is named twice`,
            );
          }
        });
        for (const [where, message] of questionProblems(asked)) {
          report(`${at}.questions.${position}.${where}`, message);
        }
      });
    });
  });
  for (const { course, index } of courses) {
    if (!course.grading) continue;
    for (const [at, message] of gradingProblems(course.grading)) {
      problems.push({ path: `courses.${index}.grading.${at}`, message });
    }
  }
  return problems;
}

/** Work no category of a weighted course takes, so a teacher must place it. */
export function plannedWorkWarnings(
  plan: CurriculumPlan,
): CurriculumPlanProblem[] {
  const warnings: CurriculumPlanProblem[] = [];
  for (const { course, lessons } of taughtLessons(plan)) {
    if (course.grading?.method !== 'weighted_categories') continue;
    const taken = new Set(
      course.grading.categories?.flatMap(({ kinds }) => kinds ?? []),
    );
    plan.lessons.forEach((lesson, index) => {
      if (!lessons.has(lesson.key)) return;
      const graded = [
        ...(lesson.assignments ?? []).map((item) => ({
          item,
          kind: 'assignment' as const,
        })),
        ...(lesson.assessments ?? [])
          .filter((item) => item.purpose === 'assessed')
          .map((item) => ({ item, kind: 'assessment' as const })),
      ];
      for (const { item, kind } of graded) {
        if (item.gradeCategory || taken.has(kind)) continue;
        warnings.push({
          path: `lessons.${index}`,
          message: `${item.key} counts in no grading category of course ${course.key}`,
        });
      }
    });
  }
  return warnings;
}

const responseKinds = {
  single_choice: 'single-choice',
  multiple_choice: 'multiple-choice',
  true_false: 'true-false',
  numeric: 'numeric',
  short_text: 'short-text',
  long_text: 'long-text',
} as const;
const itemKinds = {
  single_choice: 'single_choice',
  multiple_choice: 'multiple_choice',
  true_false: 'single_choice',
  numeric: 'numeric',
  short_text: 'text',
  long_text: 'text',
} as const;

/** A question as the item bank stores it: what learners read, and the key. */
function bankItem(asked: PlannedQuestion) {
  const options =
    'choices' in asked
      ? asked.choices.map((choice) => ({ id: choice.key, label: choice.text }))
      : asked.kind === 'true_false'
        ? [
            { id: 'true', label: 'True' },
            { id: 'false', label: 'False' },
          ]
        : undefined;
  return {
    kind: itemKinds[asked.kind],
    prompt: {
      text: asked.prompt,
      responseKind: responseKinds[asked.kind],
      instructions: asked.instructions,
      options,
    },
    maxPoints: asked.points,
    scoringKey: {
      answer: [asked.answer].flat().map(String).join('\n'),
      criteria: asked.criteria,
      explanation: asked.explanation,
    },
  };
}

/**
 * The planned work of a lesson with the ids it will have. An assignment keeps
 * its id between revisions, so a class is never given it twice. A published
 * assessment cannot change, so different content is a different assessment and
 * unchanged content is the same one.
 */
export function compilePlannedWork(
  scope: readonly string[],
  lesson: CurriculumPlan['lessons'][number],
) {
  return {
    assignments: lesson.assignments?.map(({ key: externalKey, ...item }) => ({
      externalKey,
      id: deterministicId([...scope, 'assignment', lesson.key, externalKey]),
      ...item,
    })),
    assessments: lesson.assessments?.map(
      ({ key: externalKey, questions, ...item }) => {
        const items = questions.map((asked) => {
          const content = bankItem(asked);
          const itemScope = [
            ...scope,
            'item',
            lesson.key,
            externalKey,
            asked.key,
            JSON.stringify(content),
          ];
          return {
            externalKey: asked.key,
            itemId: deterministicId([...itemScope, 'item']),
            itemVersionId: deterministicId([...itemScope, 'version']),
            keyId: deterministicId([...itemScope, 'key']),
            // The lesson's, not the question's: they do not make it a new one.
            objectives: asked.objectives?.toSorted((a, b) => a - b),
            ...content,
          };
        });
        const formScope = [
          ...scope,
          'assessment',
          lesson.key,
          externalKey,
          item.title,
          ...items.map((entry) => entry.itemVersionId),
        ];
        return {
          externalKey,
          assessmentId: deterministicId([...formScope, 'assessment']),
          assessmentVersionId: deterministicId([...formScope, 'version']),
          points: total(questions.map((asked) => asked.points)),
          ...item,
          items: items.map((entry, index) => ({
            versionItemId: deterministicId([...formScope, String(index + 1)]),
            ...entry,
          })),
        };
      },
    ),
  };
}
