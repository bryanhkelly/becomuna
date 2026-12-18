import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDate } from '../lib/format.js';
import {
  Button,
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  Panel,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { recordPath } from '../lib/record-routes.js';

function FinanceUnavailable() {
  return (
    <PageFrame id="main-content" tabIndex={-1}>
      <EmptyState title="Finance workspace unavailable" kind="records" />
    </PageFrame>
  );
}

export function OrganizationBillingPage() {
  const { organizationId = '' } = useParams();
  const { session, scopeKey } = useSession();
  if (
    !session?.workspace.capabilities.includes('read_finance') ||
    session.workspace.organizationId !== organizationId
  ) {
    return <FinanceUnavailable />;
  }
  return (
    <BillingDirectory
      key={`${scopeKey}:${organizationId}`}
      organizationId={organizationId}
    />
  );
}

function BillingDirectory({ organizationId }: { organizationId: string }) {
  const { client, scopeKey, session } = useScopedSdk();
  const [cursor, setCursor] = useState<string>();
  const invoices = useSdkQuery(
    `${scopeKey}:billing:${organizationId}:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/invoices', {
          headers: { 'x-becomuna-organization': organizationId },
          signal,
          params: {
            path: { organizationId },
            query: { limit: 50, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Institutional administration"
        title="Billing"
        subtitle="Authorized invoice records, payments allocated and outstanding balances."
      />
      <nav aria-label="Finance navigation" className="action-row">
        <Link
          to={recordPath({
            kind: 'organization',
            organizationId: organizationId,
          })}
        >
          Organization overview
        </Link>
        <Link to={`/organizations/${organizationId}/online-sales`}>
          Online sales
        </Link>
        {session?.workspace.capabilities.includes('write_finance') ? (
          <Link to={`/organizations/${organizationId}/purchasing`}>
            Purchasing and licensing
          </Link>
        ) : null}
      </nav>
      <Panel title="Invoices">
        <QueryState
          loading={invoices.loading ? 'Loading invoices.' : undefined}
          error={
            invoices.error instanceof Error ? invoices.error.message : undefined
          }
          onRetry={() => void invoices.refetch()}
          isEmpty={!invoices.loading && invoices.data?.items.length === 0}
          empty={<EmptyState title="No available invoices" kind="records" />}
        >
          <ul className="workspace-list">
            {invoices.data?.items.map((invoice) => (
              <li key={invoice.id}>
                <Link
                  to={recordPath({
                    kind: 'invoice',
                    organizationId: organizationId,
                    invoiceId: invoice.id,
                  })}
                >
                  {invoice.state}
                </Link>
                <p>
                  Issuer:{' '}
                  <Link to={organizationRecordLink(invoice.issuerId).href}>
                    {invoice.issuerName}
                  </Link>
                </p>
                <p>
                  Payer:{' '}
                  {invoice.payerOrganizationId ? (
                    <Link
                      to={
                        organizationRecordLink(invoice.payerOrganizationId).href
                      }
                    >
                      {invoice.payerName || 'Organization'}
                    </Link>
                  ) : (
                    (invoice.payerName ?? 'Not disclosed')
                  )}
                </p>
                <p>
                  Total: {invoice.currency} {invoice.total} · Outstanding:{' '}
                  {invoice.currency} {invoice.outstanding}
                </p>
                <small>
                  {invoice.issuedAt
                    ? formatDate(invoice.issuedAt)
                    : 'Not issued'}
                </small>
              </li>
            ))}
          </ul>
          <div className="action-row">
            <Button
              type="button"
              variant="outline"
              disabled={!cursor || invoices.loading}
              onClick={() => setCursor(undefined)}
            >
              First page
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!invoices.data?.nextCursor || invoices.loading}
              onClick={() => setCursor(invoices.data?.nextCursor || undefined)}
            >
              Next page
            </Button>
          </div>
        </QueryState>
      </Panel>
    </PageFrame>
  );
}

export function OrganizationInvoicePage() {
  const { organizationId = '', invoiceId = '' } = useParams();
  const { session, scopeKey } = useSession();
  if (
    !session?.workspace.capabilities.includes('read_finance') ||
    session.workspace.organizationId !== organizationId
  ) {
    return <FinanceUnavailable />;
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
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader eyebrow="Billing" title="Invoice details" />
      <Link to={`/organizations/${organizationId}/billing`}>
        Back to invoices
      </Link>
      <QueryState
        loading={invoice.loading ? 'Loading invoice.' : undefined}
        error={
          invoice.error instanceof Error ? invoice.error.message : undefined
        }
        onRetry={() => void invoice.refetch()}
      >
        {record ? (
          <>
            <Panel title="Invoice">
              <p>
                Issuer:{' '}
                <Link to={organizationRecordLink(record.issuerId).href}>
                  {record.issuerName}
                </Link>
              </p>
              {record.payerOrganizationId ? (
                <p>
                  Payer:{' '}
                  <Link
                    to={organizationRecordLink(record.payerOrganizationId).href}
                  >
                    Organization
                  </Link>
                </p>
              ) : null}
              <p>State: {record.state}</p>
              <p>Invoice reference: {record.id}</p>
              <p>
                Total: {record.currency} {record.total}
              </p>
              <p>
                Allocated: {record.currency} {record.allocated}
              </p>
              <p>
                Outstanding: {record.currency} {record.outstanding}
              </p>
            </Panel>
            <Panel title="Invoice lines">
              {record.lines.length ? (
                <ul className="workspace-list">
                  {record.lines.map((line) => (
                    <li key={line.id}>
                      <strong>{line.description || 'Invoice line'}</strong>
                      <p>
                        Amount:{' '}
                        {line.amount === null
                          ? 'Unavailable'
                          : record.currency + ' ' + line.amount}
                      </p>
                      <p>
                        Allocated:{' '}
                        {line.allocated === null
                          ? 'Unavailable'
                          : record.currency + ' ' + line.allocated}
                      </p>
                      <p>
                        Outstanding:{' '}
                        {line.outstanding === null
                          ? 'Unavailable'
                          : record.currency + ' ' + line.outstanding}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState title="No invoice lines" kind="records" />
              )}
            </Panel>
          </>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
