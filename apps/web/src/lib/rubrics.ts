import { gradeNumber } from './grading.js';

export interface RubricCriterion {
  id: string;
  title: string;
  description: string | null;
  points: string;
}

/** A criterion as it is typed. */
export interface CriterionDraft {
  id: string;
  title: string;
  description: string;
  points: string;
}

export interface CriterionScore {
  criterionId: string;
  points: string;
  feedback: string | null;
}

/** A score as it is typed. */
export interface ScoreDraft {
  criterionId: string;
  points: string;
  feedback: string;
}

const POINTS = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/;

/** Typed points without rounding noise, so 0.1 and 0.2 add up to 0.3. */
export function addPoints(values: readonly string[]): number {
  return Number(
    values
      .reduce((sum, value) => sum + (Number(value.trim()) || 0), 0)
      .toFixed(6),
  );
}

export function criterionDrafts(
  criteria: readonly RubricCriterion[] = [],
): CriterionDraft[] {
  return criteria.map(({ id, title, description, points }) => ({
    id,
    title,
    description: description ?? '',
    points: gradeNumber(points),
  }));
}

export function rubricProblem(
  drafts: readonly CriterionDraft[],
  maxPoints: string,
): string | undefined {
  if (!drafts.length) return undefined;
  if (drafts.some((draft) => !draft.title.trim()))
    return 'Name every criterion.';
  if (
    drafts.some(
      ({ points }) => !POINTS.test(points.trim()) || Number(points) <= 0,
    )
  )
    return 'Give every criterion points above zero.';
  const total = addPoints(drafts.map(({ points }) => points));
  return total === Number(maxPoints)
    ? undefined
    : `The criteria add up to ${total} points, and this work is worth ${gradeNumber(maxPoints)}.`;
}

export function rubricBody(drafts: readonly CriterionDraft[]) {
  return drafts.map(({ title, description, points }) => ({
    title: title.trim(),
    ...(description.trim() ? { description: description.trim() } : {}),
    points: points.trim(),
  }));
}

/** One line for each criterion, with the scores already given on it. */
export function scoreDrafts(
  criteria: readonly RubricCriterion[],
  scores: readonly CriterionScore[] = [],
): ScoreDraft[] {
  return criteria.map(({ id }) => {
    const score = scores.find(({ criterionId }) => criterionId === id);
    return {
      criterionId: id,
      points: score ? gradeNumber(score.points) : '',
      feedback: score?.feedback ?? '',
    };
  });
}

/** What is wrong with each criterion's score, by criterion. */
export function scoreProblems(
  criteria: readonly RubricCriterion[],
  drafts: readonly ScoreDraft[],
): Record<string, string> {
  return Object.fromEntries(
    criteria.flatMap(({ id, points }) => {
      const typed =
        drafts.find(({ criterionId }) => criterionId === id)?.points.trim() ??
        '';
      return POINTS.test(typed) && Number(typed) <= Number(points)
        ? []
        : [[id, `Enter 0 to ${gradeNumber(points)} points.`]];
    }),
  );
}

export function scoresBody(drafts: readonly ScoreDraft[]) {
  return drafts.map(({ criterionId, points, feedback }) => ({
    criterionId,
    points: points.trim(),
    ...(feedback.trim() ? { feedback: feedback.trim() } : {}),
  }));
}
