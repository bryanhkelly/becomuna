import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';

const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const supported = Boolean(
  adminUrl &&
  process.env['BECOMUNA_DISPOSABLE'] === '1' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname),
);
const schema = fileURLToPath(
  new URL('../../../../packages/database/schema/schema.sql', import.meta.url),
);
const seed = fileURLToPath(
  new URL('../../../../scripts/marketplace-browser-seed.sql', import.meta.url),
);
const PASSWORD = 'marketplace-sites-test';

void test(
  'A site leader browses and orders in the Marketplace, sells only for a one-site organization, and picks records by name',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_site_market_' + randomBytes(6).toString('hex');
    const admin = new URL(adminUrl);
    admin.pathname = '/postgres';
    const database = new URL(admin);
    database.pathname = '/' + databaseName;
    const psql = (url: URL, sql: string) =>
      execFileSync(
        'psql',
        ['-v', 'ON_ERROR_STOP=1', '-X', '-qAt', '-d', url.toString()],
        { encoding: 'utf8', input: sql, stdio: ['pipe', 'pipe', 'pipe'] },
      ).trim();

    psql(admin, 'CREATE DATABASE ' + databaseName);
    let app: Awaited<ReturnType<typeof createApp>> | undefined;
    try {
      execFileSync(
        'psql',
        [
          '-v',
          'ON_ERROR_STOP=1',
          '-X',
          '-q',
          '-d',
          database.toString(),
          '-f',
          schema,
        ],
        { stdio: 'ignore' },
      );
      psql(
        database,
        `DO $$ BEGIN
           CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${PASSWORD}'
             NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
         EXCEPTION WHEN duplicate_object THEN
           ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
         END $$;
         GRANT becomuna_app TO becomuna_api_runtime;
         GRANT CONNECT ON DATABASE ${databaseName} TO becomuna_api_runtime;`,
      );
      const runtime = new URL(database);
      runtime.username = 'becomuna_api_runtime';
      runtime.password = PASSWORD;

      const mailbox = new Map<string, string>();
      app = await createApp(
        loadConfig({
          NODE_ENV: 'test',
          HOST: '127.0.0.1',
          PORT: '3000',
          LOG_LEVEL: 'fatal',
          DATABASE_URL: runtime.toString(),
          DATABASE_NAME: databaseName,
          DB_POOL_MAX: '2',
        }),
        {
          accountEmail: {
            from: 'access@example.test',
            key: randomUUID(),
            provider: {
              send(message) {
                const code = message.text.match(/\b[0-9]{8}\b/)?.[0];
                if (code) mailbox.set(message.deliveryId, code);
                return Promise.resolve({ state: 'accepted' });
              },
            },
          },
        },
      );
      await app.listen({ host: '127.0.0.1', port: 0 });
      const bound = app.server.address();
      assert.ok(bound && typeof bound !== 'string');
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl: `http://127.0.0.1:${bound.port}`,
        accessToken: credentials.accessToken,
      });
      const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

      /** A new person signs up and creates a site in a new organization. */
      const signUp = async (email: string, siteName: string) => {
        const sent = await client.POST('/api/v1/site-signups', {
          body: {
            email,
            givenName: 'Ada',
            familyName: 'Lovelace',
            siteName,
            timezone: 'America/New_York',
            siteKind: 'physical',
          },
        });
        assert.equal(sent.response.status, 202);
        const challengeId = sent.data?.challengeId ?? '';
        await settle();
        const created = await client.POST(
          '/api/v1/site-signups/{challengeId}/completion',
          {
            params: { path: { challengeId } },
            body: {
              email,
              code: mailbox.get(challengeId) ?? '',
              accessCode: 'Curriculum-Reads-2026!',
            },
          },
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };
      const harbor = await signUp('harbor@example.test', 'Harbor Site');
      const supplier = await signUp('supplier@example.test', 'Supplier Site');
      const seller = await signUp('seller@example.test', 'Seller Site');
      const organizationId = harbor.site.organizationId;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const path = { organizationId };
      const leader = psql(
        database,
        `SELECT DISTINCT ra.person_id FROM role_assignments ra
         WHERE becomuna_auth.organization_of_ref(ra.scope_id)='${organizationId}'`,
      );
      // The founder leaves the organization-wide role and leads its one site.
      psql(
        database,
        `UPDATE organizations SET status='active';
         UPDATE sites SET status='active';
         UPDATE role_assignments SET revoked_at=now() WHERE person_id='${leader}';
         SELECT becomuna_auth.ensure_role_permission(
           becomuna_auth.ensure_role('site_leader','Site leader'),'manage_organization');
         INSERT INTO entity_refs(id,site_id,kind)
           SELECT gen_random_uuid(),s.id,'site' FROM sites s
           WHERE s.owner_id='${organizationId}'
             AND NOT EXISTS (SELECT 1 FROM entity_refs e WHERE e.site_id=s.id AND e.kind='site');
         INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT gen_random_uuid(),'${leader}',r.id,e.id,now()-interval '1 day'
           FROM roles r, entity_refs e JOIN sites s ON s.id=e.site_id
           WHERE r.code='site_leader' AND e.kind='site' AND s.owner_id='${organizationId}';`,
      );
      psql(
        database,
        readFileSync(seed, 'utf8')
          .replaceAll('10000000-0000-4000-8000-000000000013', organizationId)
          .replaceAll(
            '10000000-0000-4000-8000-000000000018',
            supplier.site.organizationId,
          )
          .replaceAll(
            '10000000-0000-4000-8000-000000000016',
            seller.site.organizationId,
          )
          .replaceAll('10000000-0000-4000-8000-000000001007', leader),
      );
      credentials.replace(harbor.credential ?? '');

      const access = async () => {
        const read = await client.GET(
          '/api/v1/organizations/{organizationId}/marketplace-access',
          { headers, params: { path } },
        );
        assert.equal(read.response.status, 200, JSON.stringify(read.error));
        return read.data;
      };
      const managed = () =>
        client.GET(
          '/api/v1/organizations/{organizationId}/curriculum-listings',
          { headers, params: { path } },
        );
      const choices = (kind: 'distribution_grant' | 'sender') =>
        client.GET('/api/v1/organizations/{organizationId}/record-choices', {
          headers,
          params: { path, query: { kind } },
        });

      // The leader of the only site browses, orders and sells.
      assert.deepEqual(await access(), {
        canBrowse: true,
        canOrder: true,
        canSell: true,
      });
      const listings = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum-marketplace',
        { headers, params: { path } },
      );
      assert.equal(listings.response.status, 200);
      const offer = listings.data?.items.find(
        (item) => item.title === 'Northstar geometry',
      );
      assert.ok(offer);
      const order = () =>
        client.POST(
          '/api/v1/organizations/{organizationId}/curriculum-purchases',
          {
            headers,
            params: { path },
            body: {
              agreementId: offer.listingId,
              priceId: offer.priceId,
              idempotencyKey: 'site-leader-order-1',
            },
          },
        );
      const placed = await order();
      assert.ok(placed.response.ok, JSON.stringify(placed.error));
      const again = await order();
      assert.equal(again.data?.orderId, placed.data?.orderId);
      assert.equal(
        psql(
          database,
          `SELECT buyer_organization_id FROM purchase_orders WHERE id='${placed.data?.orderId}'`,
        ),
        organizationId,
      );
      const purchases = () =>
        client.GET(
          '/api/v1/organizations/{organizationId}/curriculum-purchases',
          { headers, params: { path } },
        );
      assert.equal((await purchases()).data?.items.length, 1);
      const proposed = (await managed()).data?.items.find(
        (item) => item.title === 'Northstar algebra',
      );
      assert.ok(proposed);
      const accept = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-listings/{agreementId}/acceptance',
        {
          headers,
          params: {
            path: { organizationId, agreementId: proposed.listingId },
          },
        },
      );
      assert.ok(accept.response.ok, JSON.stringify(accept.error));
      assert.equal((await choices('distribution_grant')).response.status, 200);
      // Senders belong to organization-wide roles.
      assert.equal((await choices('sender')).response.status, 404);

      // Orders placed with the organization are not for a leader of one of two.
      psql(
        database,
        `INSERT INTO purchase_orders(id,buyer_organization_id,seller_organization_id,currency,state,request_key)
           SELECT gen_random_uuid(),seller_organization_id,'${organizationId}',currency,'submitted',gen_random_uuid()
           FROM purchase_orders LIMIT 1;
         INSERT INTO sites(id,name,kind,timezone,status,owner_id)
           VALUES (gen_random_uuid(),'Second site','physical','UTC','draft','${organizationId}');`,
      );
      assert.equal((await access())?.canSell, true, 'a draft site is not open');
      psql(
        database,
        `UPDATE sites SET status='active' WHERE owner_id='${organizationId}'`,
      );
      assert.deepEqual(await access(), {
        canBrowse: true,
        canOrder: true,
        canSell: false,
      });
      assert.equal((await managed()).response.status, 404);
      assert.equal((await choices('distribution_grant')).response.status, 404);
      assert.ok((await order()).response.ok);
      const bought = await purchases();
      assert.deepEqual(
        bought.data?.items.map((item) => item.orderId),
        [placed.data?.orderId],
      );

      // The curriculum library keeps its organization-wide rule.
      assert.equal(
        (
          await client.GET(
            '/api/v1/organizations/{organizationId}/curriculum',
            {
              headers,
              params: { path },
            },
          )
        ).response.status,
        404,
      );

      // A leader elsewhere gets nothing here.
      credentials.replace(seller.credential ?? '');
      assert.equal(
        (
          await client.GET(
            '/api/v1/organizations/{organizationId}/marketplace-access',
            { headers, params: { path } },
          )
        ).response.ok,
        false,
      );
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
