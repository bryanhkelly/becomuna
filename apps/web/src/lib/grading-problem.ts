import { ApiRequestError } from './api-error.js';
import { messageOf } from './error-message.js';

/** Why a grade was not saved. Being the teacher of a class is not enough to
 * grade in it: each learner's gradebook is opened to the teacher by an
 * administrator, and without that the server only says "not found". */
export function gradingProblem(cause: unknown): string {
  const code = cause instanceof ApiRequestError ? cause.body?.code : undefined;
  if (code === 'not_found')
    return 'The grade was not saved. You do not have access to record grades for this learner yet. Ask an administrator to open the learner under People, choose Learning, and share the gradebook with you.';
  if (code === 'invalid_precondition')
    return 'The grade was not saved. Check that the points are not more than the maximum for this assignment.';
  return messageOf(cause, 'The grade was not saved.');
}
