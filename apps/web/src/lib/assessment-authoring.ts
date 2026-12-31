import type {
  QuestionDefinition,
  QuestionResponseKind,
} from '@becomuna/brentwood';

/**
 * Pure assessment authoring and administration rules. The canonical API
 * returns only command receipts for items, forms, administrations and
 * results, so the Class workspace keeps the accepted identifiers of this
 * session's lifecycle; the server remains authoritative for every transition.
 */

export type ItemKind =
  | 'single_choice'
  | 'multiple_choice'
  | 'text'
  | 'numeric'
  | 'file'
  | 'practical'
  | 'other';

export type ItemReceipt = {
  questionId: string;
  title: string;
  itemId: string;
  versionId: string;
  maxPoints: string;
  /** The authored payload; an edited question is authored as a new item. */
  signature: string;
  state: 'draft' | 'published';
};

export type FormReceipt = {
  assessmentId?: string;
  versionId: string;
  title: string;
  state: 'draft' | 'published';
  /** What the course plans it for; a teacher can choose otherwise. */
  purpose?: AdministrationReceipt['purpose'];
};

export type AdministrationReceipt = {
  administrationId: string;
  title: string;
  purpose: 'formative' | 'assessed';
  requiresAccessGrant: boolean;
  requiresResultReview: boolean;
  state: 'draft' | 'open';
};

/** An administration set up in an earlier visit, as the record list names it:
 * its reference holds the purpose, then the rules that apply. */
export function earlierAdministration(record: {
  id: string;
  label: string;
  state: string | null;
  reference: string | null;
}): AdministrationReceipt {
  const settings = (record.reference ?? '').split(' ');
  return {
    administrationId: record.id,
    title: record.label,
    purpose: settings.includes('formative') ? 'formative' : 'assessed',
    requiresAccessGrant: settings.includes('access_grant'),
    requiresResultReview: settings.includes('result_review'),
    state: record.state === 'open' ? 'open' : 'draft',
  };
}

export type LifecycleRecord = { id: string; label: string };

export type AssessmentLifecycle = {
  items: readonly ItemReceipt[];
  form?: FormReceipt | undefined;
  administration?: AdministrationReceipt | undefined;
  scorers: readonly LifecycleRecord[];
  grants: readonly LifecycleRecord[];
};

export const emptyLifecycle: AssessmentLifecycle = {
  items: [],
  scorers: [],
  grants: [],
};

/** The Brentwood reference lifecycle, in order. */
export const assessmentStages = [
  'none',
  'item',
  'itemPublished',
  'form',
  'formPublished',
  'administration',
  'open',
] as const;
export type AssessmentStage = (typeof assessmentStages)[number];

export const stageLabels: Record<AssessmentStage, string> = {
  none: 'Author assessment item',
  item: 'Publish item version',
  itemPublished: 'Author assessment form',
  form: 'Publish assessment form',
  formPublished: 'Create administration',
  administration: 'Open administration',
  open: 'Appoint scorers and grant access',
};

export function lifecycleStage(state: AssessmentLifecycle): AssessmentStage {
  if (state.administration)
    return state.administration.state === 'open' ? 'open' : 'administration';
  if (state.form)
    return state.form.state === 'published' ? 'formPublished' : 'form';
  if (state.items.some((item) => item.state === 'published'))
    return 'itemPublished';
  return state.items.length ? 'item' : 'none';
}

/** Brentwood response kinds the item contract represents directly. */
const kindMap: Partial<Record<QuestionResponseKind, ItemKind>> = {
  'short-text': 'text',
  'long-text': 'text',
  'rich-text': 'text',
  'single-choice': 'single_choice',
  'true-false': 'single_choice',
  'image-choice': 'single_choice',
  'multiple-choice': 'multiple_choice',
  numeric: 'numeric',
  file: 'file',
  'media-response': 'practical',
};

export function itemKind(kind: QuestionResponseKind): ItemKind {
  return kindMap[kind] ?? 'other';
}

const POINTS = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/;
const UUID =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function pointsError(value: string): string | undefined {
  const text = value.trim();
  if (!text) return 'Enter the maximum points.';
  if (!POINTS.test(text) || Number(text) <= 0)
    return 'Enter a positive number with at most six decimal places.';
  return undefined;
}

export function referenceError(value: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  return !text || UUID.test(text)
    ? undefined
    : 'Enter the complete reference shown on the accepted receipt.';
}

/** Default maximum points for a question whose points are not set. */
export function questionPoints(question: QuestionDefinition): string {
  return question.points != null && question.points > 0
    ? String(question.points)
    : '1';
}

/** The canonical item body; the scoring key stays separate from the prompt. */
export function itemBody(question: QuestionDefinition) {
  const response = question.response;
  const options =
    'options' in response
      ? response.options.map((option) => ({
          id: option.id,
          label: option.label,
        }))
      : response.kind === 'true-false'
        ? [
            { id: 'true', label: response.trueLabel },
            { id: 'false', label: response.falseLabel },
          ]
        : undefined;
  return {
    kind: itemKind(response.kind),
    prompt: {
      text: question.title.trim(),
      responseKind: response.kind,
      ...(question.instructions?.trim()
        ? { instructions: question.instructions.trim() }
        : {}),
      ...(options ? { options } : {}),
    },
    maxPoints: questionPoints(question),
    scoringKey: {
      answer: question.answerKey?.trim() ?? '',
      ...(question.evaluationCriteria?.trim()
        ? { criteria: question.evaluationCriteria.trim() }
        : {}),
    },
  };
}

export function itemSignature(bankId: string, question: QuestionDefinition) {
  return JSON.stringify([bankId.trim(), itemBody(question)]);
}

/** Questions not yet authored with their current content. */
export function pendingQuestions(
  questions: readonly QuestionDefinition[],
  bankId: string,
  items: readonly ItemReceipt[],
): QuestionDefinition[] {
  return questions.filter(
    (question) =>
      !items.some(
        (item) =>
          item.questionId === question.id &&
          item.signature === itemSignature(bankId, question),
      ),
  );
}

export type ReadinessIssue = { label: string; message: string };

/** Authoring checks shown before any item command is sent. */
export function authoringIssues(
  bankId: string,
  questions: readonly QuestionDefinition[],
): ReadinessIssue[] {
  const issues: ReadinessIssue[] = [];
  const bankError = bankId.trim()
    ? referenceError(bankId)
    : 'Choose the item bank.';
  if (bankError) issues.push({ label: 'Item bank', message: bankError });
  if (!questions.length)
    issues.push({ label: 'Items', message: 'Add at least one item.' });
  for (const [index, question] of questions.entries()) {
    const name = `Item ${index + 1}`;
    if (!question.title.trim())
      issues.push({ label: name, message: `${name} needs a prompt.` });
    if (!question.answerKey?.trim())
      issues.push({ label: name, message: `${name} needs a scoring key.` });
    const points = pointsError(questionPoints(question));
    if (points) issues.push({ label: name, message: `${name}: ${points}` });
  }
  return issues;
}

/** Replace a question's receipt, keeping one receipt per question. */
export function withItemReceipt(
  items: readonly ItemReceipt[],
  receipt: ItemReceipt,
): ItemReceipt[] {
  return [
    ...items.filter((item) => item.questionId !== receipt.questionId),
    receipt,
  ];
}

export function publishedItemVersions(items: readonly ItemReceipt[]) {
  return items.filter((item) => item.state === 'published');
}
