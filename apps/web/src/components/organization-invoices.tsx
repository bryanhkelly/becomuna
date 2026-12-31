import {
  Button,
  DirectoryTable,
  EmptyState,
  Panel,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { codeLabel, formatDate } from '../lib/format.js';
import { formatAmount } from '../lib/learner-purchase.js';
import { useOrganizationInvoices } from '../lib/organization-queries.js';
import { queryView } from '../lib/page-state.js';
import { publisherHubPath } from '../lib/publisher-hub.js';
import { recordPath } from '../lib/record-routes.js';
import { Pages } from './organization-campaigns.js';

/** Invoices the organization issued or owes. */
export function OrganizationInvoices({
  organizationId,
}: {
  organizationId: string;
}) {
  const [cursor, setCursor] = useState<string>();
  const invoices = useOrganizationInvoices(organizationId, cursor);
  return (
    <Panel
      title="Invoices"
      description="What this organization is owed and owes. Money from online sales is in Sales and payouts."
      actions={
        <Button asChild variant="outline">
          <Link to={publisherHubPath('sales')}>Sales and payouts</Link>
        </Button>
      }
    >
      <DirectoryTable
        label="Invoices"
        caption="Invoices issued or owed by this organization"
        rows={invoices.data?.items ?? []}
        rowKey={(invoice) => invoice.id}
        columns={[
          {
            id: 'parties',
            title: 'Invoice',
            render: (invoice) => (
              <Link
                to={recordPath({
                  kind: 'invoice',
                  organizationId,
                  invoiceId: invoice.id,
                })}
              >
                {invoice.issuerId === organizationId
                  ? `To ${invoice.payerName ?? 'a payer not disclosed'}`
                  : `From ${invoice.issuerName}`}
              </Link>
            ),
          },
          {
            id: 'state',
            title: 'Status',
            render: (invoice) => (
              <StatusBadge>{codeLabel(invoice.state)}</StatusBadge>
            ),
          },
          {
            id: 'total',
            title: 'Total',
            align: 'end',
            render: (invoice) => formatAmount(invoice.total, invoice.currency),
          },
          {
            id: 'outstanding',
            title: 'Outstanding',
            align: 'end',
            render: (invoice) =>
              formatAmount(invoice.outstanding, invoice.currency),
          },
          {
            id: 'issued',
            title: 'Issued',
            render: (invoice) =>
              invoice.issuedAt ? formatDate(invoice.issuedAt) : 'Not issued',
          },
        ]}
        state={queryView(invoices, 'Loading invoices.')}
        onRetry={() => void invoices.refetch()}
        empty={<EmptyState title="No invoices" kind="records" />}
        pagination={
          <Pages
            first={Boolean(cursor)}
            next={invoices.data?.nextCursor ?? undefined}
            onChange={setCursor}
          />
        }
      />
    </Panel>
  );
}
