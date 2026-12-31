import { MyPurchaseReceiptPage as MyPurchaseReceiptView } from '@becomuna/brentwood/pages';
import { useParams } from 'react-router-dom';
import { RecordMessageLink } from '../components/messages/message-record.js';
import { unwrap } from '../lib/api.js';
import { purchaseReceiptDetails } from '../lib/learner-purchase.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

export function MyPurchaseReceiptPage() {
  const { invoiceId = '' } = useParams();
  const { client, scopeKey } = useScopedSdk();
  const invoice = useSdkQuery(
    `${scopeKey}:purchase-invoice:${invoiceId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/invoices/{invoiceId}', {
          signal,
          params: { path: { invoiceId } },
        }),
      ),
  );
  return (
    <MyPurchaseReceiptView
      frameId="main-content"
      purchasesHref="/me/settings/purchases"
      receipt={queryView(invoice, 'Loading the receipt.')}
      {...(invoice.data
        ? { details: purchaseReceiptDetails(invoice.data) }
        : {})}
      onRetry={() => void invoice.refetch()}
      actions={
        <RecordMessageLink record={{ kind: 'invoice', id: invoiceId }}>
          Message the seller
        </RecordMessageLink>
      }
    />
  );
}
