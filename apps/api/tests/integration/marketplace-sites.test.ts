import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { accountMailbox } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const seed = fileURLToPath(
  new URL('../../../../scripts/marketplace-browser-seed.sql', import.meta.url),
);

void test(
  'A site leader browses and orders in the Marketplace, sells only for a one-site organization, and picks records by name',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_marketplace_sites',
        poolMax: 2,
        app: mailbox.options,
      });
      const { client, credentials, database } = api;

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
        const created = await client.POST(
          '/api/v1/site-signups/{challengeId}/completion',
          {
            params: { path: { challengeId } },
            body: {
              email,
              code: await mailbox.codeFor(challengeId),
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
      // The foundation organizations are not part of this marketplace.
      const signedUp = [harbor, supplier, seller]
        .map((created) => `'${created.site.organizationId}'`)
        .join(',');
      const leader = database.read(
        `SELECT DISTINCT ra.person_id FROM role_assignments ra
         WHERE becomuna_auth.organization_of_ref(ra.scope_id)='${organizationId}'`,
      );
      // The founder leaves the organization-wide role and leads its one site.
      database.admin(
        `UPDATE organizations SET status='active' WHERE id IN (${signedUp});
         UPDATE sites SET status='active' WHERE owner_id IN (${signedUp});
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
      database.admin(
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
        database.read(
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
      database.admin(
        `INSERT INTO purchase_orders(id,buyer_organization_id,seller_organization_id,currency,state,request_key)
           SELECT gen_random_uuid(),seller_organization_id,'${organizationId}',currency,'submitted',gen_random_uuid()
           FROM purchase_orders LIMIT 1;
         INSERT INTO sites(id,name,kind,timezone,status,owner_id)
           VALUES (gen_random_uuid(),'Second site','physical','UTC','draft','${organizationId}');`,
      );
      assert.equal((await access())?.canSell, true, 'a draft site is not open');
      database.admin(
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
      await api?.close();
    }
  },
);
