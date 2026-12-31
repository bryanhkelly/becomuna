import type { QuestionDefinition, QuestionResponse } from '@becomuna/brentwood';
import { formatDateTime } from './format.js';

/**
 * A stored assessment item as the question a person reads, and its stored
 * response and key in words. Stored responses hold one `value`: an option id,
 * a list of option ids, or what was typed.
 */

export type AnswerValue = string | readonly string[];

type StoredOption = { id: string; label: string };

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function words(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function optionsOf(prompt: Record<string, unknown>): StoredOption[] {
  const options = prompt['options'];
  return Array.isArray(options)
    ? options.flatMap((option) => {
        const { id, label } = record(option);
        return typeof id === 'string' && typeof label === 'string'
          ? [{ id, label }]
          : [];
      })
    : [];
}

function responseOf(prompt: Record<string, unknown>): QuestionResponse {
  const kind = prompt['responseKind'];
  const options = optionsOf(prompt);
  if (options.length)
    return {
      kind: kind === 'multiple-choice' ? 'multiple-choice' : 'single-choice',
      options,
    };
  switch (kind) {
    case 'short-text':
    case 'numeric':
    case 'date':
    case 'time':
    case 'date-time':
      return { kind };
    default:
      return { kind: 'long-text' };
  }
}

/** Stored points without trailing zeros: "5.000000" reads "5 points". */
export function pointsText(points: string): string {
  const value = Number(points);
  return `${value} ${value === 1 ? 'point' : 'points'}`;
}

export function assessmentQuestion(item: {
  id: string;
  position: number;
  prompt: unknown;
  maxPoints?: string | undefined;
}): QuestionDefinition {
  const prompt = record(item.prompt);
  const title = words(prompt['text']) || words(item.prompt);
  const instructions = [
    words(prompt['instructions']),
    item.maxPoints ? `Worth ${pointsText(item.maxPoints)}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return {
    id: item.id,
    number: String(item.position),
    title: title || `Question ${item.position}`,
    ...(instructions ? { instructions } : {}),
    response: responseOf(prompt),
  };
}

/** The value a stored response puts back into its question. */
export function answerValue(
  question: QuestionDefinition,
  response: unknown,
): AnswerValue {
  const value = record(response)['value'];
  if (question.response.kind === 'multiple-choice')
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : [];
  if (typeof value === 'number') return String(value);
  return typeof value === 'string' ? value : '';
}

export function answerEmpty(value: AnswerValue): boolean {
  return typeof value === 'string' ? !value.trim() : !value.length;
}

/** What was answered, in words: option labels rather than stored ids. */
export function answerText(
  question: QuestionDefinition,
  response: unknown,
): string {
  const value = answerValue(question, response);
  if (answerEmpty(value)) {
    const stored = record(response);
    return Object.keys(stored).some((key) => key !== 'value')
      ? JSON.stringify(stored, null, 2)
      : 'No answer';
  }
  const options =
    'options' in question.response ? question.response.options : [];
  const label = (id: string) =>
    options.find((option) => option.id === id)?.label ?? id;
  if (question.response.kind === 'date-time' && typeof value === 'string')
    return formatDateTime(value);
  return typeof value === 'string' ? label(value) : value.map(label).join(', ');
}

/** The answer key and marking criteria a scorer may see. */
export function scoringKeyFacts(
  key: unknown,
): { label: string; value: string }[] {
  const stored = record(key);
  return [
    { label: 'Answer', value: words(stored['answer']) || 'No answer key' },
    ...(words(stored['criteria'])
      ? [{ label: 'What to look for', value: words(stored['criteria']) }]
      : []),
    ...(words(stored['explanation'])
      ? [{ label: 'Explanation', value: words(stored['explanation']) }]
      : []),
  ];
}
