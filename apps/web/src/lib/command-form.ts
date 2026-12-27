import type { RecordFact } from '@becomuna/brentwood';
import type { CommandFormState } from '@becomuna/brentwood/pages';
import { receiptFacts } from '../components/operation-receipt.js';
import { useAdministrationForm } from './administration-form.js';

/**
 * `useAdministrationForm` with the accepted record's references as a receipt,
 * as `OperationForm` shows them, for Brentwood command forms.
 */
export function useCommandForm<D, R = unknown>(
  options: Parameters<typeof useAdministrationForm<D, R>>[0] & {
    /** The accepted record's facts; by default its references and states. */
    receipt?: (result: R) => RecordFact[];
  },
): CommandFormState<D> {
  const { receipt = receiptFacts, ...formOptions } = options;
  const { acceptedResult, ...form } = useAdministrationForm<D, R>(formOptions);
  return {
    ...form,
    ...(form.command.kind === 'accepted' && acceptedResult !== undefined
      ? { receipt: receipt(acceptedResult) }
      : {}),
  };
}
