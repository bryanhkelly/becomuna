import { momentOfInput } from './calendar-time.js';
import { formText } from './operation-draft.js';

/** A date and time on the reader's clock that is still to come, as the API stores it. */
export function futureInstant(value: unknown, now = Date.now()): string {
  const date = momentOfInput(formText(value));
  if (!date) throw new Error('Enter a valid date and time.');
  if (date.getTime() <= now) throw new Error('Choose a date still to come.');
  return date.toISOString();
}
