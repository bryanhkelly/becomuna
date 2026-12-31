import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';

const dom = installTestDom();
const dialogPrototype = dom.window.HTMLDialogElement.prototype;
dialogPrototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute('open', '');
};
dialogPrototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute('open');
};
for (const name of ['sessionStorage', 'localStorage'] as const)
  Object.defineProperty(globalThis, name, {
    value: dom.window[name],
    configurable: true,
  });
// Vite supplies the API address at build time; tests run without Vite.
registerHooks({
  load: (url, context, next) =>
    /\/src\/lib\/config\.ts(?:\?|$)/.test(url)
      ? {
          format: 'module',
          shortCircuit: true,
          source:
            "export const webConfiguration = { apiBaseUrl: 'https://api.example' };",
        }
      : next(url, context),
});
const { cleanup, fireEvent, render, waitFor } =
  await import('@testing-library/react');
const { MemoryRouter } = await import('react-router-dom');
const { ApiContextProvider } = await import('../src/lib/api-context.js');
const { SessionProvider } = await import('../src/lib/session.js');
const { CurriculumPurchasesPanel } =
  await import('../src/components/curriculum-purchases-panel.js');

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  dom.window.sessionStorage.clear();
  globalThis.fetch = realFetch;
});
after(() => dom.window.close());

const id = (digit: number) =>
  `${String(digit).repeat(8)}-1111-4111-8111-111111111111`;
const seller = id(1);
const buyer = id(2);
const orderId = id(3);

const purchase = {
  orderId,
  createdAt: '2026-12-18T00:00:00Z',
  buyerOrganizationId: buyer,
  sellerOrganizationId: seller,
  orderState: 'completed',
  lineId: id(4),
  lineState: 'fulfilled',
  title: 'Harbor geometry',
  currency: 'USD',
  unitAmount: '100',
  invoiceId: id(5),
  invoiceState: 'issued',
  grossAllocated: '100',
  refunded: '0',
  netAllocated: '100',
  invoiceOutstanding: '0',
  licenseId: id(6),
  licenseEffective: true,
  paymentReady: false,
};

interface Refund {
  refundId: string;
  amount: string;
  state: string;
  occurredAt: string;
  reconciled: string;
}

/** The curriculum orders of one side, over an API that keeps the refunds. */
function show(
  side: 'seller' | 'buyer',
  input: {
    canAct?: boolean;
    order?: Partial<typeof purchase>;
    refunds?: Refund[];
    declines?: boolean;
  } = {},
) {
  const organizationId = side === 'seller' ? seller : buyer;
  const refunds = [...(input.refunds ?? [])];
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  const returned = () =>
    refunds
      .filter(({ state }) => state === 'pending' || state === 'settled')
      .reduce((total, { amount }) => total + Number(amount), 0);
  globalThis.fetch = async (target, init) => {
    const request = new Request(target, init);
    const path = new URL(request.url).pathname;
    const page = (items: unknown[]) =>
      Response.json({ items, nextCursor: null });
    if (request.method === 'GET') {
      if (path.endsWith('/curriculum-purchases'))
        return page([{ ...purchase, ...input.order }]);
      if (path.endsWith('/curriculum-purchase-payments'))
        return page([
          {
            paymentId: id(7),
            orderId,
            buyerOrganizationId: buyer,
            sellerOrganizationId: seller,
            paid: '100',
            currency: 'USD',
            settledAt: '2026-12-19T00:00:00Z',
            refundable: String(100 - returned()),
            refunds,
          },
        ]);
      return page([]);
    }
    const body = (await request.json()) as Record<string, unknown>;
    sent.push({ path, body });
    if (input.declines)
      return Response.json(
        {
          code: 'invalid_precondition',
          message: 'The payment provider declined this refund.',
          correlationId: 'reference',
        },
        { status: 422 },
      );
    const refund = {
      refundId: id(8),
      amount:
        (body['amount'] as string | undefined) ?? String(100 - returned()),
      state: 'pending',
    };
    if (path.endsWith('/refunds'))
      refunds.push({
        ...refund,
        occurredAt: '2026-12-20T00:00:00Z',
        reconciled: '0',
      });
    return Response.json({ orderId, currency: 'USD', ...refund });
  };
  dom.window.sessionStorage.setItem(
    'becomuna.session',
    JSON.stringify({
      credential: 'token',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      actor: { personId: 'person' },
      context: { grantId: `grant-${sent.length}-${Math.random()}` },
      workspace: {
        state: 'resolved',
        organizationId,
        operationIds: [],
        capabilities: [],
      },
    }),
  );
  const view = render(
    <ApiContextProvider>
      <SessionProvider>
        <MemoryRouter>
          <CurriculumPurchasesPanel
            organizationId={organizationId}
            side={side}
            canAct={input.canAct ?? true}
            canReadPayments
          />
        </MemoryRouter>
      </SessionProvider>
    </ApiContextProvider>,
  );
  return { view, sent };
}

void test('seller finance refunds part of a curriculum order and sees it on its way', async () => {
  const { view, sent } = show('seller');
  fireEvent.click(await view.findByRole('button', { name: 'Refund' }));
  const amount = await view.findByLabelText(/Amount/);
  assert.ok(view.getByText(/keeps its license until all of it is refunded/));
  fireEvent.change(amount, { target: { value: '40' } });
  fireEvent.click(view.getByRole('button', { name: 'Request refund' }));
  await view.findByText(/Refund requested/);
  assert.equal(sent.length, 1);
  assert.equal(
    sent[0]?.path,
    `/api/v1/organizations/${seller}/curriculum-purchases/${orderId}/refunds`,
  );
  assert.equal(sent[0]?.body['amount'], '40');
  await view.findByText('Refund USD 40.00');
  assert.ok(view.getByText('Pending'));
});

void test('before the license is issued only the whole payment is offered back', async () => {
  const { view, sent } = show('seller', {
    order: { orderState: 'accepted', lineState: 'open', paymentReady: true },
  });
  fireEvent.click(await view.findByRole('button', { name: 'Refund' }));
  await view.findByText(/the license will not be issued/);
  assert.equal(view.queryByLabelText(/Amount/), null);
  fireEvent.click(view.getByRole('button', { name: 'Request refund' }));
  await waitFor(() => assert.equal(sent.length, 1));
  assert.equal('amount' in (sent[0]?.body ?? {}), false);
});

void test('a declined refund says so', async () => {
  const { view } = show('seller', { declines: true });
  fireEvent.click(await view.findByRole('button', { name: 'Refund' }));
  fireEvent.click(await view.findByRole('button', { name: 'Request refund' }));
  await view.findByText(/The payment provider declined this refund/);
});

const settled = {
  refundId: id(8),
  amount: '100',
  state: 'settled',
  occurredAt: '2026-12-20T00:00:00Z',
  reconciled: '0',
};

void test('seller finance applies a settled refund after confirming it', async () => {
  const { view, sent } = show('seller', { refunds: [settled] });
  fireEvent.click(
    await view.findByRole('button', { name: 'Reconcile refund' }),
  );
  await view.findByText(/the buyer loses its license/);
  const dialog = view.container.ownerDocument.querySelector('dialog[open]');
  const confirm = view
    .getAllByRole('button', { name: 'Reconcile refund' })
    .find((button) => dialog?.contains(button));
  assert.ok(confirm);
  fireEvent.click(confirm);
  await view.findByText('Refund reconciled.');
  assert.equal(
    sent[0]?.path,
    `/api/v1/purchases/${orderId}/refund-allocations`,
  );
  assert.equal(sent[0]?.body['refundId'], settled.refundId);
});

void test('the buyer and finance readers see a refund but cannot act on it', async () => {
  for (const [side, canAct] of [
    ['buyer', true],
    ['seller', false],
  ] as const) {
    const { view } = show(side, { canAct, refunds: [settled] });
    await view.findByText('Refund USD 100.00');
    assert.equal(view.queryByRole('button', { name: /[Rr]efund/ }), null);
    cleanup();
  }
});
