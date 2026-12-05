import { formText } from '../components/operation-form.js';

export function surveyConfiguration(values: Record<string, unknown>): {
  kind:
    | 'single_choice'
    | 'multiple_choice'
    | 'rating'
    | 'text'
    | 'number'
    | 'boolean';
  configuration: Record<string, unknown>;
} {
  const kind = formText(values['kind']);
  if (kind === 'single_choice' || kind === 'multiple_choice') {
    const options = formText(values['options'])
      .split('\n')
      .map((value) => value.trim())
      .filter(Boolean);
    if (
      options.length < 2 ||
      options.length > 40 ||
      options.some((option) => option.length > 80) ||
      new Set(options).size !== options.length
    ) {
      throw new Error('Use 2–40 distinct choices of at most 80 characters.');
    }
    return { kind, configuration: { options } };
  }
  if (kind === 'rating') {
    const min = Number(values['minimum']);
    const max = Number(values['maximum']);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
      throw new Error('Rating minimum must be below maximum.');
    }
    return { kind, configuration: { min, max } };
  }
  if (kind === 'text' || kind === 'number' || kind === 'boolean') {
    return { kind, configuration: {} };
  }
  throw new Error('Select a question type.');
}

export function surveyPredicate(kind: string, input: string) {
  let value: string | number | boolean;
  if (kind === 'string') {
    if (!input.trim()) throw new Error('Enter the exact answer.');
    value = input;
  } else if (kind === 'number') {
    if (!input.trim() || !Number.isFinite(Number(input))) {
      throw new Error('Enter a finite number.');
    }
    value = Number(input);
  } else if (kind === 'boolean') {
    if (input !== 'true' && input !== 'false') {
      throw new Error('Enter true or false.');
    }
    value = input === 'true';
  } else {
    throw new Error('Select an answer value type.');
  }
  return { op: 'equals' as const, value };
}
