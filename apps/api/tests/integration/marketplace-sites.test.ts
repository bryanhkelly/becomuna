import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  acceptListing,
  accountMailbox,
  approveLaunch,
  createAccount,
  foundSite,
  giveOrganizationRole,
  platformOperator,
  proposeListing,
  revokeRoles,
} from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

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

      const sites: Awaited<ReturnType<typeof foundSite>>[] = [];
      for (const name of ['Harbor', 'Supplier', 'Seller'])
        sites.push(
          await foundSite(api, mailbox, {
            email: `${name.toLowerCase()}@example.test`,
            siteName: `${name} Site`,
          }),
        );
      const [harbor, supplier, seller] = sites as [
        (typeof sites)[0],
        (typeof sites)[0],
        (typeof sites)[0],
      ];
      const operator = await platformOperator(api);
      for (const site of sites) await approveLaunch(api, site, operator);
      await giveOrganizationRole(api, {
        organizationId: supplier.organizationId,
        roleCode: 'registrar',
        administrator: supplier,
        person: supplier,
      });
      const { organizationId } = harbor;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const path = { organizationId };

      // Harbor may buy one course, and is asked to offer another.
      const geometry = await proposeListing(api, {
        supplier,
        distributor: seller,
        title: 'Northstar geometry',
        key: 'geometry',
      });
      const algebra = await proposeListing(api, {
        supplier,
        distributor: harbor,
        title: 'Northstar algebra',
        key: 'algebra',
      });
      credentials.replace(seller.credential);
      await acceptListing(api, seller.organizationId, geometry.agreementId);

      // Harbor gets a colleague to run the organization. The founder keeps
      // only the role of leading its one site.
      const joined = await createAccount(api, mailbox, {
        email: 'colleague@example.test',
        purpose: 'personal',
        givenName: 'Grace',
        familyName: 'Hopper',
      });
      const colleague = {
        credential: joined.credential ?? '',
        personId: joined.personId,
      };
      await giveOrganizationRole(api, {
        organizationId,
        roleCode: 'organization_administrator',
        administrator: harbor,
        person: colleague,
      });
      credentials.replace(harbor.credential);
      const assignmentId = randomUUID();
      const leads = await client.POST(
        '/api/v1/organizations/{organizationId}/role-assignments',
        {
          headers,
          params: { path },
          body: {
            assignmentId,
            personId: harbor.personId,
            roleCode: 'site_leader',
            scopeKind: 'site',
            scopeId: harbor.siteId,
          },
        },
      );
      assert.equal(leads.response.status, 201, JSON.stringify(leads.error));
      const accepted = await client.POST(
        '/api/v1/role-assignments/{assignmentId}/acceptance',
        { headers, params: { path: { assignmentId } } },
      );
      assert.equal(accepted.response.status, 200);
      credentials.replace(colleague.credential);
      await revokeRoles(api, {
        organizationId,
        personId: harbor.personId,
        keep: ['site_leader'],
      });
      credentials.replace(harbor.credential);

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
      credentials.replace(seller.credential);
      const sold = await client.POST(
        '/api/v1/organizations/{organizationId}/curriculum-purchases',
        {
          headers: { 'X-Becomuna-Organization': seller.organizationId },
          params: { path: { organizationId: seller.organizationId } },
          body: {
            agreementId: algebra.agreementId,
            priceId: algebra.priceId,
            idempotencyKey: 'seller-order-1',
          },
        },
      );
      assert.ok(sold.response.ok, JSON.stringify(sold.error));
      credentials.replace(harbor.credential);
      assert.ok(
        (await purchases()).data?.items.some(
          (item) => item.orderId === sold.data?.orderId,
        ),
        'the leader of the only site sees what it sold',
      );
      credentials.replace(colleague.credential);
      const siteId = randomUUID();
      const opened = await client.POST(
        '/api/v1/organizations/{organizationId}/sites',
        {
          headers,
          params: { path },
          body: {
            id: siteId,
            operationId: harbor.operationId,
            name: 'Second site',
            kind: 'physical',
            timezone: 'UTC',
          },
        },
      );
      assert.equal(opened.response.status, 201, JSON.stringify(opened.error));
      const transition = async (
        action: 'close' | 'reopen',
        expectedRevision: number,
      ) => {
        credentials.replace(colleague.credential);
        const id = randomUUID();
        const moved = await client.POST(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/transitions',
          {
            headers: { ...headers, 'Idempotency-Key': id },
            params: { path: { organizationId, siteId } },
            body: { id, expectedRevision, action },
          },
        );
        assert.equal(moved.response.status, 200, JSON.stringify(moved.error));
        credentials.replace(harbor.credential);
      };
      await transition('close', 1);
      assert.equal(
        (await access())?.canSell,
        true,
        'a closed site is not open',
      );
      await transition('reopen', 2);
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
      credentials.replace(seller.credential);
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
