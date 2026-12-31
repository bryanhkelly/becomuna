import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OrganizationInvoicePage as BrentwoodOrganizationInvoicePage } from '@becomuna/brentwood/pages';
import { useParams } from 'react-router-dom';
import { RecordMessageLink } from '../components/messages/message-record.js';
import { unwrap } from '../lib/api.js';
import { organizationSectionPath } from '../lib/organization-sections.js';
import { queryView } from '../lib/page-state.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

function money(currency: string, amount: string | null) {
  return amount === null ? 'Unavailable' : currency + ' ' + amount;
}

export function OrganizationInvoicePage() {
  const { organizationId = '', invoiceId = '' } = useParams();
  const { session, scopeKey } = useSession();
  if (
    !session?.workspace.capabilities.includes('read_finance') ||
    session.workspace.organizationId !== organizationId
  ) {
    return (
      <BrentwoodOrganizationInvoicePage
        presentation="record"
        frameId="main-content"
        unavailable
      />
    );
  }
  return (
    <InvoiceDetail
      key={`${scopeKey}:${organizationId}:${invoiceId}`}
      organizationId={organizationId}
      invoiceId={invoiceId}
    />
  );
}

function InvoiceDetail({
  organizationId,
  invoiceId,
}: {
  organizationId: string;
  invoiceId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const invoice = useSdkQuery(
    `${scopeKey}:billing:${organizationId}:${invoiceId}`,
    async (signal) => {
      const record = unwrap(
        await client.GET('/api/v1/invoices/{invoiceId}', {
          headers: { 'x-becomuna-organization': organizationId },
          params: { path: { invoiceId } },
          signal,
        }),
      );
      if (
        record.issuerId !== organizationId &&
        record.payerOrganizationId !== organizationId
      ) {
        throw new Error('Invoice unavailable in this organization.');
      }
      return record;
    },
  );
  const record = invoice.data;
  return (
    <BrentwoodOrganizationInvoicePage
      presentation="record"
      frameId="main-content"
      invoicesHref={organizationSectionPath(organizationId, 'finance')}
      invoice={queryView(invoice, 'Loading invoice.')}
      onRetry={() => void invoice.refetch()}
      actions={
        <RecordMessageLink record={{ kind: 'invoice', id: invoiceId }}>
          Write about this invoice
        </RecordMessageLink>
      }
      {...(record
        ? {
            record: {
              issuer: {
                label: record.issuerName,
                href: organizationRecordLink(record.issuerId).href,
              },
              ...(record.payerOrganizationId
                ? {
                    payer: {
                      label: 'Organization',
                      href: organizationRecordLink(record.payerOrganizationId)
                        .href,
                    },
                  }
                : {}),
              state: record.state,
              reference: record.id,
              total: record.currency + ' ' + record.total,
              allocated: record.currency + ' ' + record.allocated,
              outstanding: record.currency + ' ' + record.outstanding,
              lines: record.lines.map((line) => ({
                id: line.id,
                description: line.description || 'Invoice line',
                amount: money(record.currency, line.amount),
                allocated: money(record.currency, line.allocated),
                outstanding: money(record.currency, line.outstanding),
              })),
            },
          }
        : {})}
    />
  );
}
