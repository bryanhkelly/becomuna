import { formText } from './operation-draft.js';

/** A local date and time that is still to come, as the API stores it. */
export function futureInstant(value: unknown, now = Date.now()): string {
  const date = new Date(formText(value));
  if (!Number.isFinite(date.getTime()))
    throw new Error('Enter a valid date and time.');
  if (date.getTime() <= now) throw new Error('Choose a date still to come.');
  return date.toISOString();
}
