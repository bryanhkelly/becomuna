import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptListing,
  accountMailbox,
  agreeRevenueShare,
  contextHeaders,
  createAccount,
  foundSite,
  giveOrganizationRole,
  proposeListing,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';
import {
  WEBHOOK_PATH,
  openPaymentWorker,
  signedPaymentEvent,
  signedRefundEvent,
  stripeDouble,
} from './support/stripe.js';

const order =
  '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}' as const;

void test(
  "Seller finance refunds another organization's curriculum purchase, and the license ends once all of it is returned",
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const stripe = stripeDouble();
    const api = await startDisposableApi({
      database: 'becomuna_test_curriculum_refunds',
      poolMax: 4,
      app: (disposable) => {
        const worker = openPaymentWorker(disposable, stripe);
        return {
          ...mailbox.options,
          paymentProvider: worker.provider,
          paymentWebhookTarget: worker.webhookTarget,
        };
      },
    });
    try {
      const { app, client, credentials, database } = api;
      const found = (name: string) =>
        foundSite(api, mailbox, {
          email: `${name.toLowerCase()}@example.test`,
          siteName: `${name} Site`,
        });
      const supplier = await found('Supplier');
      const seller = await found('Seller');
      const buyer = await found('Buyer');
      await giveOrganizationRole(api, {
        organizationId: supplier.organizationId,
        roleCode: 'registrar',
        administrator: supplier,
        person: supplier,
      });
      const revenueShareAgreementId = await agreeRevenueShare(api, {
        supplier,
        distributor: seller,
        supplierShareBps: 7000,
        key: 'geometry',
      });
      const offer = await proposeListing(api, {
        supplier,
        distributor: seller,
        title: 'Harbor geometry',
        key: 'geometry',
        paid: { amount: '100.00', revenueShareAgreementId },
      });
      credentials.replace(seller.credential);
      await acceptListing(api, seller.organizationId, offer.agreementId);
      const joined = await createAccount(api, mailbox, {
        email: 'colleague@example.test',
        purpose: 'personal',
        givenName: 'Grace',
        familyName: 'Hopper',
      });
      const registrar = {
        credential: joined.credential ?? '',
        personId: joined.personId,
      };
      await giveOrganizationRole(api, {
        organizationId: seller.organizationId,
        roleCode: 'registrar',
        administrator: seller,
        person: registrar,
      });

      type Party = Pick<typeof seller, 'credential' | 'organizationId'>;
      const as = (party: Party, orderId: string) => {
        credentials.replace(party.credential);
        return {
          headers: contextHeaders(party.organizationId),
          params: { path: { organizationId: party.organizationId, orderId } },
        };
      };
      const deliver = async (event: ReturnType<typeof signedPaymentEvent>) =>
        (
          await app.inject({
            method: 'POST',
            url: WEBHOOK_PATH,
            headers: event.headers,
            payload: event.payload,
          })
        ).statusCode;
      const refund = (
        party: Party,
        orderId: string,
        idempotencyKey: string,
        amount?: string,
      ) =>
        client.POST(`${order}/refunds`, {
          ...as(party, orderId),
          body: {
            ...(amount ? { amount } : {}),
            idempotencyKey: `refund-${idempotencyKey}`,
          },
        });
      const reconcile = (orderId: string, refundId: string) =>
        client.POST('/api/v1/purchases/{orderId}/refund-allocations', {
          headers: as(seller, orderId).headers,
          params: { path: { orderId } },
          body: { refundId, idempotencyKey: `apply-${refundId}` },
        });
      const read = async (party: Party, orderId: string) => {
        const purchase = await client.GET(order, as(party, orderId));
        assert.equal(purchase.response.status, 200);
        assert.ok(purchase.data);
        return purchase.data;
      };
      const payment = async (party: Party, orderId: string) => {
        const page = await client.GET(
          '/api/v1/organizations/{organizationId}/curriculum-purchase-payments',
          as(party, orderId),
        );
        assert.equal(page.response.status, 200, JSON.stringify(page.error));
        const found = page.data?.items.find((item) => item.orderId === orderId);
        assert.ok(found);
        return found;
      };
      /** Stripe reports that the money of a refund went back. */
      const settle = async (refundId: string) => {
        const reference = [...stripe.refunds].find(
          ([, sent]) => sent.refundId === refundId,
        )?.[0];
        assert.ok(reference, 'the refund reached Stripe');
        assert.equal(
          await deliver(
            signedRefundEvent(`evt_${reference}`, reference, refundId),
          ),
          204,
        );
      };
      /** The buyer orders the course; the seller invoices it. */
      const invoiced = async (key: string) => {
        credentials.replace(buyer.credential);
        const placed = await client.POST(
          '/api/v1/organizations/{organizationId}/curriculum-purchases',
          {
            headers: contextHeaders(buyer.organizationId),
            params: { path: { organizationId: buyer.organizationId } },
            body: { ...offer, idempotencyKey: `order-${key}` },
          },
        );
        assert.ok(placed.data, JSON.stringify(placed.error));
        const { orderId, lineId } = placed.data;
        const invoice = await client.POST(
          '/api/v1/purchases/{orderId}/invoice',
          {
            headers: as(seller, orderId).headers,
            params: { path: { orderId } },
          },
        );
        assert.equal(
          invoice.response.status,
          200,
          JSON.stringify(invoice.error),
        );
        return { orderId, lineId };
      };
      /** The buyer pays it through hosted checkout. */
      const bought = async (key: string) => {
        const placed = await invoiced(key);
        const { orderId } = placed;
        const checkout = await client.POST(
          `${order}/checkout`,
          as(buyer, orderId),
        );
        assert.equal(
          checkout.response.status,
          200,
          JSON.stringify(checkout.error),
        );
        const reference = `pi_${key}`;
        stripe.intents.set(reference, {
          orderId,
          amount: 10_000,
          status: 'succeeded',
        });
        assert.equal(
          await deliver(signedPaymentEvent(`evt_${key}`, reference, orderId)),
          204,
        );
        return { ...placed, reference };
      };
      const issue = ({
        orderId,
        lineId,
      }: {
        orderId: string;
        lineId: string;
      }) =>
        client.POST(`${order}/fulfillment`, {
          ...as(seller, orderId),
          body: { lineId, idempotencyKey: `issue-${orderId}` },
        });

      // An order nobody paid has nothing to refund.
      const unpaid = await invoiced('unpaid');
      const nothing = await refund(seller, unpaid.orderId, 'nothing');
      assert.equal(nothing.response.status, 422);
      assert.equal(
        nothing.error?.message,
        'This order has no online payment to refund.',
      );

      // Paid, but its license was never issued: all of it goes back or none.
      const early = await bought('early');
      const part = await refund(seller, early.orderId, 'part', '40');
      assert.equal(part.response.status, 422);
      assert.equal(
        part.error?.message,
        'Before the license is issued, only the whole payment can be refunded.',
      );
      const whole = await refund(seller, early.orderId, 'whole');
      assert.equal(whole.response.status, 200, JSON.stringify(whole.error));
      assert.equal(Number(whole.data?.amount), 100);
      assert.equal(whole.data?.state, 'pending');
      // The license cannot be issued while the money is on its way back.
      assert.equal((await read(seller, early.orderId)).paymentReady, false);
      assert.equal((await issue(early)).response.status, 422);
      const earlyRefund = whole.data?.refundId ?? '';
      // Nothing is reconciled before the provider confirms it.
      assert.equal(
        (await reconcile(early.orderId, earlyRefund)).response.status,
        422,
      );
      await settle(earlyRefund);
      assert.equal(
        (await reconcile(early.orderId, earlyRefund)).response.status,
        200,
      );
      const returned = await read(buyer, early.orderId);
      assert.equal(Number(returned.refunded), 100);
      assert.equal(Number(returned.netAllocated), 0);
      assert.equal(returned.licenseId, null);
      assert.equal((await issue(early)).response.status, 422);

      // With the license issued, part of the payment can go back.
      const sale = await bought('sale');
      const issued = await issue(sale);
      assert.equal(issued.response.status, 200, JSON.stringify(issued.error));
      const { orderId } = sale;
      assert.equal(Number((await payment(seller, orderId)).refundable), 100);

      // Only finance of the organization that sold it can return the money.
      for (const other of [
        buyer,
        supplier,
        { ...registrar, organizationId: seller.organizationId },
      ]) {
        const refused = await refund(other, orderId, 'not-yours');
        assert.equal(refused.response.status, 404);
      }
      credentials.replace(registrar.credential);
      const hidden = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum-purchase-payments',
        {
          headers: contextHeaders(seller.organizationId),
          params: { path: { organizationId: seller.organizationId } },
        },
      );
      assert.equal(hidden.response.status, 404);

      const tooMuch = await refund(seller, orderId, 'too-much', '100.01');
      assert.equal(tooMuch.response.status, 422);
      assert.equal(
        tooMuch.error?.message,
        'That is more than can still be refunded.',
      );

      // A refund Stripe declines holds nothing back.
      stripe.refundRequests.answer = 'declined';
      const declined = await refund(seller, orderId, 'declined');
      assert.equal(declined.response.status, 422);
      assert.equal(Number((await payment(seller, orderId)).refundable), 100);

      // When the answer is lost, the same request again returns one refund.
      stripe.refundRequests.answer = 'lost';
      const lost = await refund(seller, orderId, 'partial', '40');
      assert.equal(lost.response.status, 503);
      stripe.refundRequests.answer = 'accepted';
      const partial = await refund(seller, orderId, 'partial', '40');
      assert.equal(partial.response.status, 200, JSON.stringify(partial.error));
      const partialId = partial.data?.refundId ?? '';
      assert.equal(
        stripe.refundRequests.received.filter((id) => id === partialId).length,
        2,
      );
      assert.equal(
        [...stripe.refunds.values()].filter(
          (sent) => sent.refundId === partialId && sent.amount === 4_000,
        ).length,
        1,
      );
      assert.equal(
        (await refund(seller, orderId, 'partial', '41')).response.status,
        409,
      );
      // Both sides see it on its way, and only the rest is left to refund.
      for (const party of [seller, buyer]) {
        const waiting = await payment(party, orderId);
        assert.equal(Number(waiting.refundable), 60);
        assert.deepEqual(
          waiting.refunds.map((item) => [item.state, Number(item.amount)]),
          [
            ['cancelled', 100],
            ['pending', 40],
          ],
        );
      }
      await settle(partialId);
      assert.equal((await reconcile(orderId, partialId)).response.status, 200);
      const kept = await read(buyer, orderId);
      assert.equal(Number(kept.refunded), 40);
      assert.equal(kept.licenseEffective, true);

      // A payment the buyer disputes waits for the bank's decision.
      const dispute = async (status: string) => {
        stripe.disputes.set('du_sale', {
          payment_intent: sale.reference,
          amount: 6_000,
          currency: 'usd',
          reason: 'product_not_received',
          status,
        });
        assert.equal(
          await deliver(
            signedPaymentEvent(
              `evt_dispute_${status}`,
              'du_sale',
              orderId,
              status === 'won'
                ? 'charge.dispute.closed'
                : 'charge.dispute.created',
            ),
          ),
          204,
        );
      };
      await dispute('needs_response');
      const disputed = await refund(seller, orderId, 'disputed');
      assert.equal(disputed.response.status, 422);
      assert.equal(
        disputed.error?.message,
        'The buyer disputed this payment with their bank. Wait for the decision before refunding it.',
      );
      await dispute('won');

      // Two requests at once cannot return more than was paid.
      const [first, second] = await Promise.all([
        refund(seller, orderId, 'rest-a', '35'),
        refund(seller, orderId, 'rest-b', '35'),
      ]);
      const accepted = [first, second].filter((item) => item.data);
      assert.equal(accepted.length, 1);
      const thirdId = accepted[0]?.data?.refundId ?? '';
      const last = await refund(seller, orderId, 'last');
      assert.equal(Number(last.data?.amount), 25);
      for (const refundId of [thirdId, last.data?.refundId ?? '']) {
        await settle(refundId);
        const applied = await reconcile(orderId, refundId);
        assert.equal(applied.response.status, 200);
      }
      const ended = await read(buyer, orderId);
      assert.equal(ended.lineState, 'refunded');
      assert.equal(Number(ended.netAllocated), 0);
      assert.equal(ended.licenseStatus, 'revoked');
      assert.equal(ended.licenseEffective, false);
      const over = await refund(seller, orderId, 'over');
      assert.equal(over.response.status, 422);
      assert.equal(
        database.read(
          `SELECT sum(r.amount)::int FROM refunds r JOIN payments p ON p.id=r.payment_id
           WHERE p.external_id='${sale.reference}' AND r.state='settled'`,
        ),
        '100',
      );
    } finally {
      await api.close();
    }
  },
);
