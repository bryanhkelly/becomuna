import { ApiError, requireMutationReceipt } from '../../foundation/errors.js';

/** Refuses to report a message command the database did not confirm. */
export function receipt(rows: { id: string }[], expected: string) {
  requireMutationReceipt(rows[0]?.id, expected, {
    exact: true,
    failure: new ApiError(503, 'unavailable', 'Message receipt unavailable.'),
  });
}
