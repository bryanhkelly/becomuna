import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDate } from '../lib/format.js';
import {
  OrganizationBillingPage as BrentwoodOrganizationBillingPage,
  OrganizationInvoicePage as BrentwoodOrganizationInvoicePage,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import { organizationRecordLink } from '../lib/person-record-links.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { recordPath } from '../lib/record-routes.js';

function money(currency: string, amount: string | null) {
  return amount === null ? 'Unavailable' : currency + ' ' + amount;
}

export function OrganizationBillingPage() {
  const { organizationId = '' } = useParams();
  const { session, scopeKey } = useSession();
  if (
    !session?.workspace.capabilities.includes('read_finance') ||
    session.workspace.organizationId !== organizationId
  ) {
    return (
      <BrentwoodOrganizationBillingPage frameId="main-content" unavailable />
    );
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
    <BrentwoodOrganizationBillingPage
      frameId="main-content"
      navigation={[
        {
          href: recordPath({
            kind: 'organization',
            organizationId: organizationId,
          }),
          label: 'Organization overview',
        },
        {
          href: `/organizations/${organizationId}/online-sales`,
          label: 'Online sales',
        },
        ...(session?.workspace.capabilities.includes('write_finance')
          ? [
              {
                href: `/organizations/${organizationId}/purchasing`,
                label: 'Purchasing and licensing',
              },
            ]
          : []),
      ]}
      invoices={queryView(invoices, 'Loading invoices.')}
      items={(invoices.data?.items ?? []).map((invoice) => ({
        id: invoice.id,
        href: recordPath({
          kind: 'invoice',
          organizationId: organizationId,
          invoiceId: invoice.id,
        }),
        state: invoice.state,
        issuer: {
          label: invoice.issuerName,
          href: organizationRecordLink(invoice.issuerId).href,
        },
        payer: invoice.payerOrganizationId
          ? {
              label: invoice.payerName || 'Organization',
              href: organizationRecordLink(invoice.payerOrganizationId).href,
            }
          : { label: invoice.payerName ?? 'Not disclosed' },
        total: invoice.currency + ' ' + invoice.total,
        outstanding: invoice.currency + ' ' + invoice.outstanding,
        issued: invoice.issuedAt ? formatDate(invoice.issuedAt) : 'Not issued',
      }))}
      onRetry={() => void invoices.refetch()}
      canGoToFirstPage={Boolean(cursor) && !invoices.loading}
      canGoToNextPage={Boolean(invoices.data?.nextCursor) && !invoices.loading}
      onFirstPage={() => setCursor(undefined)}
      onNextPage={() => setCursor(invoices.data?.nextCursor || undefined)}
    />
  );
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
      invoicesHref={`/organizations/${organizationId}/billing`}
      invoice={queryView(invoice, 'Loading invoice.')}
      onRetry={() => void invoice.refetch()}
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
