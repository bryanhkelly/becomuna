import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  becomunaError,
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createDatabase } from '../../src/foundation/database.js';
import type { IdentityVerifier } from '../../src/foundation/identity.js';

const DATABASE = 'becomuna_test_ws08';
const ISSUER = 'https://identity.test.becomuna.local';
const PASSWORD = 'foundation-test';
const suppliedRuntimeUrl = process.env['BECOMUNA_RUNTIME_URL'];
const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const runtimeUrl = suppliedRuntimeUrl
  ? (() => {
      const url = new URL(suppliedRuntimeUrl);
      url.pathname = `/${DATABASE}`;
      return url.toString();
    })()
  : `postgresql://becomuna_api_runtime:${PASSWORD}@127.0.0.1:5432/${DATABASE}`;

const IDS = {
  harbor: 'f1000000-0000-4000-8000-000000000001',
  harborOperation: 'f1000000-0000-4000-8000-000000000006',
  harborDeployment: 'f1000000-0000-4000-8000-000000000010',
  offeringVersion: 'f1000000-0000-4000-8000-00000000000e',
  ada: 'f1000000-0000-4000-8000-000000000020',
  fern: 'f1000000-0000-4000-8000-000000000025',
  paidPrice: 'f8000000-0000-4000-8000-000000000001',
  freePrice: 'f8000000-0000-4000-8000-000000000002',
  paidPaymentA: 'f8000000-0000-4000-8000-000000000010',
  paidPaymentB: 'f8000000-0000-4000-8000-000000000011',
  eventA: 'f8000000-0000-4000-8000-000000000012',
  eventB: 'f8000000-0000-4000-8000-000000000013',
  refundA: 'f8000000-0000-4000-8000-000000000020',
  refundB: 'f8000000-0000-4000-8000-000000000021',
  refundC: 'f8000000-0000-4000-8000-000000000022',
  refundEventA: 'f8000000-0000-4000-8000-000000000023',
  refundEventB: 'f8000000-0000-4000-8000-000000000024',
  refundEventC: 'f8000000-0000-4000-8000-000000000025',
} as const;

function assertDisposable(name: string): void {
  if (
    name === 'becomuna_v1' ||
    name === 'becomuna_dev' ||
    name === 'becomuna_integration' ||
    !name.startsWith('becomuna_test_')
  ) {
    throw new Error(`Refusing to use database ${name}.`);
  }
  if (process.env['BECOMUNA_DISPOSABLE'] !== '1') {
    throw new Error('BECOMUNA_DISPOSABLE=1 is required.');
  }
}

function psql(database: string, sql: string, file?: string): string {
  if (database !== 'postgres') {
    assertDisposable(database);
  }
  const command = file ? ['-f', file] : ['-At', '-c', sql];
  const prefix = ['-v', 'ON_ERROR_STOP=1', '-X'];
  if (adminUrl) {
    const url = new URL(adminUrl);
    url.pathname = `/${database}`;
    return execFileSync('psql', [...prefix, '-d', url.toString(), ...command], {
      encoding: 'utf8',
    });
  }
  return execFileSync(
    'sudo',
    ['-u', 'postgres', 'psql', ...prefix, '-d', database, ...command],
    { encoding: 'utf8' },
  );
}

function resetDatabase(): void {
  assertDisposable(DATABASE);
  if (suppliedRuntimeUrl && !adminUrl) {
    throw new Error('An explicit admin URL is required with a runtime URL.');
  }
  psql('postgres', `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  psql('postgres', `CREATE DATABASE ${DATABASE}`);
  const migrationUrl = adminUrl
    ? new URL(adminUrl)
    : new URL(`postgresql:///${DATABASE}`);
  migrationUrl.pathname = `/${DATABASE}`;
  execFileSync(process.execPath, ['scripts/db-migrate.mjs'], {
    cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: migrationUrl.toString(),
      BECOMUNA_ALLOW_DATABASE_MIGRATION: '1',
    },
    stdio: 'inherit',
  });
  if (suppliedRuntimeUrl) {
    psql(
      DATABASE,
      `GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime`,
    );
  } else {
    psql(
      DATABASE,
      `DO $$ BEGIN
         CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${PASSWORD}'
           NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
       EXCEPTION WHEN duplicate_object THEN
         ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
       END $$;
       GRANT becomuna_app TO becomuna_api_runtime;
       GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime;`,
    );
  }
  const seed = fileURLToPath(
    new URL(
      '../../../../packages/database/schema/fixtures/api_foundation_seed.sql',
      import.meta.url,
    ),
  );
  psql(DATABASE, '', seed);
  psql(
    DATABASE,
    `INSERT INTO prices(id, offering_version_id, currency, amount, valid_from)
     VALUES ('${IDS.paidPrice}', '${IDS.offeringVersion}', 'USD', 120, now() - interval '1 day'),
            ('${IDS.freePrice}', '${IDS.offeringVersion}', 'USD', 0, now() - interval '1 day')`,
  );
  psql(
    DATABASE,
    `INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
     SELECT gen_random_uuid(),guardian_id,dependent_id,'{"purchase":true}'::jsonb,verified_by,now()
     FROM guardian_authorities
     WHERE id='f1000000-0000-4000-8000-000000000054'`,
  );
}

function value(data: unknown, key: string): string {
  if (!data || typeof data !== 'object') {
    throw new Error(`Expected response data for ${key}.`);
  }
  const result = (data as Record<string, unknown>)[key];
  if (typeof result === 'string' || typeof result === 'number') {
    return String(result);
  }
  throw new Error(`Expected ${key} on ${JSON.stringify(data)}`);
}

if (
  process.env['CI'] === 'true' &&
  process.env['BECOMUNA_DISPOSABLE'] !== '1'
) {
  throw new Error('CI must run the disposable API integration suite.');
}

void test(
  'API-E2E-10 purchase, settlement, refund, replay and free fulfillment',
  {
    skip:
      process.env['BECOMUNA_DISPOSABLE'] === '1'
        ? false
        : 'disposable database not requested',
  },
  async () => {
    resetDatabase();
    const subjects = new Map([
      ['identity-token-learner-a', 'learner-a'],
      ['identity-token-finance-a', 'finance-a'],
      ['identity-token-guardian-a', 'guardian-a'],
    ]);
    const verifier: IdentityVerifier = {
      verify(token) {
        const subject = subjects.get(token);
        if (!subject) {
          throw new Error(`Unexpected identity token ${token}`);
        }
        return Promise.resolve({
          issuer: ISSUER,
          subject,
          expiresAt: new Date(Date.now() + 60_000),
          emailVerified: false,
        });
      },
    };
    const database = createDatabase({
      connectionString: runtimeUrl,
      runtimeRole: 'becomuna_api_runtime',
      appRole: 'becomuna_app',
      databaseName: DATABASE,
      poolMax: 3,
    });
    const app = await createApp(
      loadConfig({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: '3000',
        LOG_LEVEL: 'fatal',
        DATABASE_URL: runtimeUrl,
        DATABASE_NAME: DATABASE,
        DB_POOL_MAX: '3',
      }),
      { database, verifier },
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    if (!address || typeof address === 'string') {
      throw new Error('API did not bind to a TCP port.');
    }
    const credentials = credentialStore();
    const client = createBecomunaClient({
      baseUrl: `http://127.0.0.1:${address.port}`,
      accessToken: credentials.accessToken,
    });
    const signIn = async (token: string) => {
      const opened = await client.POST('/api/v1/auth/sessions', {
        body: { idToken: token },
      });
      assert.equal(opened.response.status, 201);
      const credential = opened.data?.credential;
      assert.equal(typeof credential, 'string');
      credentials.replace(credential ?? '');
    };

    try {
      await signIn('identity-token-guardian-a');
      const guardianPurchase = await client.POST('/api/v1/guardian-purchases', {
        body: {
          deploymentId: IDS.harborDeployment,
          priceId: IDS.paidPrice,
          beneficiaryId: IDS.ada,
          idempotencyKey: 'f8000000-0000-4000-8000-00000000002e',
        },
      });
      assert.equal(guardianPurchase.response.status, 200);
      assert.equal(
        psql(
          DATABASE,
          `SELECT buyer_person_id::text || '|' || beneficiary_person_id::text
           FROM purchase_orders o
           JOIN purchase_order_lines l ON l.order_id=o.id
           WHERE o.id='${value(guardianPurchase.data, 'orderId')}'`,
        ).trim(),
        'f1000000-0000-4000-8000-000000000022|f1000000-0000-4000-8000-000000000020',
      );

      await signIn('identity-token-finance-a');
      const institutionalPurchase = await client.POST(
        '/api/v1/institutional-purchases',
        {
          body: {
            organizationId: IDS.harbor,
            deploymentId: IDS.harborDeployment,
            priceId: IDS.paidPrice,
            quantity: 5,
            idempotencyKey: 'f8000000-0000-4000-8000-00000000002f',
          },
        },
      );
      assert.equal(institutionalPurchase.response.status, 200);
      assert.equal(value(institutionalPurchase.data, 'quantity'), '5');
      assert.equal(
        psql(
          DATABASE,
          `SELECT buyer_organization_id::text || '|' ||
                  beneficiary_organization_id::text
           FROM purchase_orders o
           JOIN purchase_order_lines l ON l.order_id=o.id
           WHERE o.id='${value(institutionalPurchase.data, 'orderId')}'`,
        ).trim(),
        `${IDS.harbor}|${IDS.harbor}`,
      );

      await signIn('identity-token-learner-a');
      const requestBody = {
        deploymentId: IDS.harborDeployment,
        priceId: IDS.paidPrice,
        idempotencyKey: 'purchase:learner-a-paid-030',
      };
      const [purchase, concurrentPurchase] = await Promise.all([
        client.POST('/api/v1/purchases', { body: requestBody }),
        client.POST('/api/v1/purchases', { body: requestBody }),
      ]);
      assert.equal(concurrentPurchase.response.status, 200);
      assert.equal(purchase.response.status, 200);
      assert.equal(value(purchase.data, 'currency'), 'USD');
      assert.equal(value(purchase.data, 'unitAmount'), '120.000000');
      const orderId = value(purchase.data, 'orderId');
      const lineId = value(purchase.data, 'lineId');
      assert.equal(value(concurrentPurchase.data, 'orderId'), orderId);
      assert.equal(value(concurrentPurchase.data, 'lineId'), lineId);
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM purchase_order_lines WHERE order_id='${orderId}'`,
        ).trim(),
        '1',
      );
      const replay = await client.POST('/api/v1/purchases', {
        body: requestBody,
      });
      assert.equal(replay.response.status, 200);
      assert.equal(value(replay.data, 'orderId'), orderId);
      assert.equal(value(replay.data, 'lineId'), lineId);
      const conflict = await client.POST('/api/v1/purchases', {
        body: { ...requestBody, priceId: IDS.freePrice },
      });
      assert.equal(conflict.response.status, 409);
      const invalidKey = await client.POST('/api/v1/purchases', {
        body: { ...requestBody, idempotencyKey: 'short' },
      });
      assert.equal(invalidKey.response.status, 400);

      const invoice = await client.POST('/api/v1/purchases/{orderId}/invoice', {
        params: { path: { orderId } },
      });
      assert.equal(invoice.response.status, 200);
      const invoiceId = value(invoice.data, 'invoiceId');
      assert.equal(value(invoice.data, 'total'), '120.000000');

      psql(
        DATABASE,
        `INSERT INTO payments(
           id, invoice_id, provider, external_id, amount, currency, state,
           settled_at, provider_account, request_key
         ) VALUES
           ('${IDS.paidPaymentA}', '${invoiceId}', 'synthetic', 'paid-a', 75, 'USD', 'settled', now(), 'ws08', 'f8000000-0000-4000-8000-000000000040'),
           ('${IDS.paidPaymentB}', '${invoiceId}', 'synthetic', 'paid-b', 45, 'USD', 'settled', now(), 'ws08', 'f8000000-0000-4000-8000-000000000041');
         INSERT INTO payment_provider_events(
           id, provider, provider_account, external_event_id, payment_id,
           verified_at, event_kind, payload_digest, state
         ) VALUES
           ('${IDS.eventA}', 'synthetic', 'ws08', 'event-a', '${IDS.paidPaymentA}', now(), 'payment.settled', 'digest-a', 'applied'),
           ('${IDS.eventB}', 'synthetic', 'ws08', 'event-b', '${IDS.paidPaymentB}', now(), 'payment.settled', 'digest-b', 'applied')`,
      );

      // Deliberate negative fixtures: the existing ledger must reject duplicate
      // external events and mutation of already applied financial evidence.
      psql(
        DATABASE,
        `DO $commerce$
         BEGIN
           BEGIN
             INSERT INTO payment_provider_events(
               id, provider, provider_account, external_event_id, payment_id,
               verified_at, event_kind, payload_digest, state
             ) VALUES (
               gen_random_uuid(), 'synthetic', 'ws08', 'event-a',
               '${IDS.paidPaymentA}', now(), 'payment.settled', 'digest-a', 'applied'
             );
             RAISE EXCEPTION 'duplicate provider event accepted';
           EXCEPTION WHEN unique_violation THEN NULL;
           END;
           BEGIN
             UPDATE payment_provider_events SET payload_digest='changed'
             WHERE id='${IDS.eventA}';
             RAISE EXCEPTION 'applied provider evidence changed';
           EXCEPTION WHEN check_violation THEN NULL;
           END;
         END $commerce$;`,
      );
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM payment_provider_events
           WHERE provider='synthetic' AND provider_account='ws08'
             AND external_event_id='event-a' AND payload_digest='digest-a'`,
        ).trim(),
        '1',
      );

      const unauthorized = await client.POST(
        '/api/v1/purchases/{orderId}/payment-allocations',
        {
          params: { path: { orderId } },
          body: {
            paymentId: IDS.paidPaymentA,
            idempotencyKey: 'f8000000-0000-4000-8000-000000000050',
          },
        },
      );
      assert.equal(unauthorized.response.status, 404);
      assert.equal(becomunaError(unauthorized.error)?.code, 'not_found');

      await signIn('identity-token-finance-a');
      const allocationA = await client.POST(
        '/api/v1/purchases/{orderId}/payment-allocations',
        {
          params: { path: { orderId } },
          body: {
            paymentId: IDS.paidPaymentA,
            idempotencyKey: 'f8000000-0000-4000-8000-000000000050',
          },
        },
      );
      assert.equal(allocationA.response.status, 200);
      assert.equal(value(allocationA.data, 'allocated'), '75.000000');
      assert.equal(value(allocationA.data, 'outstanding'), '45.000000');
      const allocationReplay = await client.POST(
        '/api/v1/purchases/{orderId}/payment-allocations',
        {
          params: { path: { orderId } },
          body: {
            paymentId: IDS.paidPaymentA,
            idempotencyKey: 'f8000000-0000-4000-8000-000000000050',
          },
        },
      );
      assert.equal(allocationReplay.response.status, 200);
      assert.equal(
        value(allocationReplay.data, 'allocationId'),
        value(allocationA.data, 'allocationId'),
      );

      // A failed fulfillment must not leave any entitlement or consume its key.
      await signIn('identity-token-learner-a');
      const fulfillmentKey = 'f8000000-0000-4000-8000-000000000052';
      const premature = await client.POST(
        '/api/v1/purchases/{orderId}/paid-fulfillment',
        {
          params: { path: { orderId } },
          body: { idempotencyKey: fulfillmentKey },
        },
      );
      assert.equal(premature.response.status, 422);
      assert.equal(
        becomunaError(premature.error)?.code,
        'invalid_precondition',
      );
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM purchase_fulfillments WHERE line_id='${lineId}'`,
        ).trim(),
        '0',
      );
      await signIn('identity-token-finance-a');

      const allocationB = await client.POST(
        '/api/v1/purchases/{orderId}/payment-allocations',
        {
          params: { path: { orderId } },
          body: {
            paymentId: IDS.paidPaymentB,
            idempotencyKey: 'f8000000-0000-4000-8000-000000000051',
          },
        },
      );
      assert.equal(allocationB.response.status, 200);
      assert.equal(value(allocationB.data, 'allocated'), '120.000000');
      assert.equal(value(allocationB.data, 'outstanding'), '0.000000');

      await signIn('identity-token-learner-a');
      const fulfill = () =>
        client.POST('/api/v1/purchases/{orderId}/paid-fulfillment', {
          params: { path: { orderId } },
          body: { idempotencyKey: fulfillmentKey },
        });
      const [fulfilled, fulfillmentReplay] = await Promise.all([
        fulfill(),
        fulfill(),
      ]);
      assert.equal(fulfilled.response.status, 200);
      const entitlementId = value(fulfilled.data, 'entitlementId');
      assert.equal(fulfillmentReplay.response.status, 200);
      assert.equal(
        value(fulfillmentReplay.data, 'entitlementId'),
        entitlementId,
      );
      assert.equal(
        value(fulfillmentReplay.data, 'fulfillmentId'),
        value(fulfilled.data, 'fulfillmentId'),
      );
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM purchase_fulfillments WHERE line_id='${lineId}'`,
        ).trim(),
        '1',
      );
      assert.equal(
        psql(
          DATABASE,
          `SELECT state FROM purchase_order_lines WHERE id='${lineId}'`,
        ).trim(),
        'fulfilled',
      );

      psql(
        DATABASE,
        `INSERT INTO refunds(id,payment_id,external_id,amount,state,occurred_at)
         VALUES
          ('${IDS.refundA}','${IDS.paidPaymentA}','refund-a',20,'settled',now()),
          ('${IDS.refundB}','${IDS.paidPaymentA}','refund-b',55,'settled',now()),
          ('${IDS.refundC}','${IDS.paidPaymentB}','refund-c',45,'settled',now());
         INSERT INTO payment_provider_events(
           id,provider,provider_account,external_event_id,refund_id,
           verified_at,event_kind,payload_digest,state
         ) VALUES
          ('${IDS.refundEventA}','synthetic','ws08','refund-event-a','${IDS.refundA}',now(),'refund.settled','refund-digest-a','applied'),
          ('${IDS.refundEventB}','synthetic','ws08','refund-event-b','${IDS.refundB}',now(),'refund.settled','refund-digest-b','applied'),
          ('${IDS.refundEventC}','synthetic','ws08','refund-event-c','${IDS.refundC}',now(),'refund.settled','refund-digest-c','applied')`,
      );
      // A settled refund on a personal purchase notifies its buyer once.
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) || '|' || count(DISTINCT n.person_id) FROM notifications n
           JOIN purchase_orders po ON po.id::text=n.payload->>'orderId'
           WHERE n.payload->>'event'='purchase.refunded' AND n.person_id=po.buyer_person_id
             AND n.payload->>'refundId' IN ('${IDS.refundA}','${IDS.refundB}')`,
        ).trim(),
        '2|1',
      );
      await signIn('identity-token-finance-a');
      const partialRefund = await client.POST(
        '/api/v1/purchases/{orderId}/refund-allocations',
        {
          params: { path: { orderId } },
          body: {
            refundId: IDS.refundA,
            idempotencyKey: 'f8000000-0000-4000-8000-000000000060',
          },
        },
      );
      assert.equal(partialRefund.response.status, 200);
      assert.equal(value(partialRefund.data, 'allocated'), '100.000000');
      assert.equal(value(partialRefund.data, 'outstanding'), '20.000000');
      assert.equal(
        psql(
          DATABASE,
          `SELECT state FROM entitlements WHERE id='${entitlementId}'`,
        ).trim(),
        'active',
      );

      for (const [refundId, idempotencyKey] of [
        [IDS.refundB, 'f8000000-0000-4000-8000-000000000061'],
        [IDS.refundC, 'f8000000-0000-4000-8000-000000000062'],
      ] as const) {
        const result = await client.POST(
          '/api/v1/purchases/{orderId}/refund-allocations',
          {
            params: { path: { orderId } },
            body: { refundId, idempotencyKey },
          },
        );
        assert.equal(result.response.status, 200);
      }
      assert.equal(
        psql(
          DATABASE,
          `SELECT state FROM entitlements WHERE id='${entitlementId}'`,
        ).trim(),
        'revoked',
      );
      assert.equal(
        psql(
          DATABASE,
          `SELECT outstanding::text FROM invoice_line_balance(
             (SELECT id FROM invoice_lines WHERE invoice_id='${invoiceId}')
           )`,
        ).trim(),
        '120.000000',
      );

      await signIn('identity-token-learner-a');
      const freePurchase = await client.POST('/api/v1/purchases', {
        body: {
          deploymentId: IDS.harborDeployment,
          priceId: IDS.freePrice,
          idempotencyKey: 'f8000000-0000-4000-8000-000000000070',
        },
      });
      assert.equal(freePurchase.response.status, 200);
      const freeOrderId = value(freePurchase.data, 'orderId');
      const freeLineId = value(freePurchase.data, 'lineId');
      const freeFulfillment = await client.POST(
        '/api/v1/purchases/{orderId}/free-fulfillment',
        {
          params: { path: { orderId: freeOrderId } },
          body: {
            idempotencyKey: 'fulfill:learner-a-free-071',
          },
        },
      );
      assert.equal(freeFulfillment.response.status, 200);
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM invoices i
           JOIN invoice_lines l ON l.invoice_id=i.id
           JOIN financial_obligations o ON o.id=l.obligation_id
           WHERE o.reference='purchase-line:' ||
             '${freeLineId}'::text`,
        ).trim(),
        '0',
      );
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM entitlements e
           JOIN purchase_fulfillments f ON f.entitlement_id=e.id
           JOIN purchase_order_lines l ON l.id=f.line_id
           WHERE l.order_id='${freeOrderId}' AND e.person_id='${IDS.ada}'`,
        ).trim(),
        '1',
      );
      assert.equal(
        psql(
          DATABASE,
          "SELECT current_setting('becomuna.actor_person_id', true)",
        ).trim(),
        '',
      );
    } finally {
      await app.close();
    }
  },
);
