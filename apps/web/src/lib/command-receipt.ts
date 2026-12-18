import type { PageCommandState } from '@becomuna/brentwood';
import { receiptFacts } from '../components/operation-receipt.js';

/** An accepted command's references, as the former operation receipt listed them. */
export function withReceipt(
  command: PageCommandState,
  result: unknown,
): PageCommandState {
  if (command.kind !== 'accepted') return command;
  const facts = receiptFacts(result)
    .map(
      (fact) =>
        `${fact.label}: ${typeof fact.value === 'string' || typeof fact.value === 'number' ? fact.value : ''}.`,
    )
    .join(' ');
  return facts ? { ...command, detail: `${command.detail} ${facts}` } : command;
}
