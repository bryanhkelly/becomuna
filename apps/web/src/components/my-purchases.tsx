import {
  DisclosureSection,
  Notice,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { MyPurchasesContent } from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { formatPrice, isZeroAmount } from '../lib/learner-purchase.js';
import { queryView } from '../lib/page-state.js';
import { scopedResourceKey, useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { recordPath } from '../lib/record-routes.js';
import { RecordMessageLink } from './messages/message-record.js';
import { MyFunding } from './my-funding.js';
import { MyMaterials } from './my-materials.js';
import { MyTutoring } from './my-tutoring.js';

/** The signed-in person's own access and receipts, hosted in Settings under Billing. */
export function MyPurchases() {
  const { client, scopeKey } = useScopedSdk();
  const [cursor, setCursor] = useState<string>();
  const [asking, setAsking] = useState(false);
  const invoices = useSdkQuery(
    scopedResourceKey(scopeKey, 'my-purchases', [cursor ?? null]),
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/invoices', {
          signal,
          params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
        }),
      ),
  );
  const entitlements = useSdkQuery(
    scopedResourceKey(scopeKey, 'my-entitlements'),
    (signal) =>
      iterateCollection(
        async (after) =>
          unwrap(
            await client.GET('/api/v1/entitlements', {
              signal,
              params: {
                query: { limit: 50, ...(after ? { cursor: after } : {}) },
              },
            }),
          ),
        { signal },
      ),
  );
  return (
    <Stack>
      <MyTutoring />
      <MyMaterials />
      <MyFunding />
      {entitlements.data?.complete === false ? (
        <Notice tone="attention">
          Not all access records were loaded. Reload to retry the complete read.
        </Notice>
      ) : null}
      <MyPurchasesContent
        access={queryView(entitlements, 'Loading your access.')}
        accessItems={(entitlements.data?.items ?? []).map((entitlement) => ({
          id: entitlement.id,
          title: entitlement.title,
          state: entitlement.state,
          active: entitlement.state === 'active',
          ...(entitlement.validTo
            ? { validUntil: formatDate(entitlement.validTo) }
            : {}),
        }))}
        onRetryAccess={() => void entitlements.refetch()}
        receipts={queryView(invoices, 'Loading your purchases.')}
        receiptItems={(invoices.data?.items ?? []).map((invoice) => ({
          id: invoice.id,
          href: recordPath({ kind: 'purchase', invoiceId: invoice.id }),
          total: formatPrice(invoice.total, invoice.currency),
          ...(isZeroAmount(invoice.outstanding)
            ? {}
            : { due: formatPrice(invoice.outstanding, invoice.currency) }),
          ...(invoice.issuedAt
            ? { issuedAt: formatDate(invoice.issuedAt) }
            : {}),
        }))}
        onRetryReceipts={() => void invoices.refetch()}
        canGoToFirstPage={Boolean(cursor) && !invoices.loading}
        canGoToNextPage={
          Boolean(invoices.data?.nextCursor) && !invoices.loading
        }
        onFirstPage={() => setCursor(undefined)}
        onNextPage={() => setCursor(invoices.data?.nextCursor || undefined)}
      />
      {invoices.data?.items.some((invoice) => invoice.issuedAt) ? (
        <DisclosureSection
          id="purchase-questions"
          title="Ask about a purchase"
          description="Choose a purchase to message the people who handle billing."
          open={asking}
          onOpenChange={setAsking}
        >
          {asking ? (
            <RecordList label="Purchases to ask about" presentation="plain">
              {invoices.data.items
                .filter((invoice) => invoice.issuedAt)
                .map((invoice) => (
                  <RecordRow
                    key={invoice.id}
                    title={formatPrice(invoice.total, invoice.currency)}
                    detail={`Issued ${formatDate(invoice.issuedAt)}`}
                  >
                    <RecordMessageLink
                      record={{ kind: 'invoice', id: invoice.id }}
                      unavailable="Messages to billing are not available for this purchase."
                    >
                      Message billing
                    </RecordMessageLink>
                  </RecordRow>
                ))}
            </RecordList>
          ) : null}
        </DisclosureSection>
      ) : null}
    </Stack>
  );
}
