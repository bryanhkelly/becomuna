import { Panel, RecordFacts, StatusBadge } from '@becomuna/brentwood';
import {
  formatPrice,
  paymentStatus,
  receiptFacts,
  type LearnerInvoice,
} from '../lib/learner-purchase.js';
import { formatDate } from '../lib/format.js';

const statusLabel = {
  paid: 'Paid',
  awaiting: 'Payment not yet received',
  closed: 'Closed',
} as const;

/** Receipt from the authoritative invoice ledger, not from provider redirects. */
export function PurchaseReceipt({ invoice }: { invoice: LearnerInvoice }) {
  const status = paymentStatus(invoice);
  return (
    <Panel
      title="Receipt"
      description={
        invoice.issuedAt
          ? `Issued ${formatDate(invoice.issuedAt)}`
          : 'Not yet issued'
      }
      actions={
        <StatusBadge tone={status === 'paid' ? 'success' : 'attention'}>
          {statusLabel[status]}
        </StatusBadge>
      }
    >
      <RecordFacts columns={3} items={receiptFacts(invoice)} />
      <ul className="workspace-list">
        {invoice.lines.map((line) => (
          <li key={line.id}>
            <strong>{line.description || 'Purchase'}</strong>
            <p>
              {line.amount === null
                ? 'Amount not disclosed'
                : formatPrice(line.amount, invoice.currency)}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
