import type { RecordFact } from '@becomuna/brentwood';
import type { CommandFormState } from '@becomuna/brentwood/pages';
import { useState } from 'react';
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
  const [result, setResult] = useState<{ value: R }>();
  const { onAccepted, receipt = receiptFacts } = options;
  const form = useAdministrationForm<D, R>({
    ...options,
    onAccepted: async (value) => {
      setResult({ value });
      await onAccepted?.(value);
    },
  });
  return {
    ...form,
    ...(form.command.kind === 'accepted' && result
      ? { receipt: receipt(result.value) }
      : {}),
  };
}
