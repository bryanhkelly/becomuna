import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  approveLaunch,
  createTeenager,
  enrollTeenager,
  fileStore,
  foundSite,
  offerProgram,
  openClass,
  platformOperator,
} from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_family_materials';

void test(
  'A school sells a file, a guardian gets it for a child, and both download it',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const files = fileStore();
    let api: DisposableApi | undefined;
    try {
      // Private storage serves the declared bytes.
      const scanBytes = Buffer.from('%PDF-1.4 practice pack');
      const scanDigest = createHash('sha256').update(scanBytes).digest('hex');
      files.serve(scanBytes, 'application/pdf');
      const fileStorage = files.options.fileStorage;
      assert.ok(fileStorage);
      let signingFails = false;
      api = await startDisposableApi({
        database: DATABASE,
        poolMax: 2,
        app: {
          ...mailbox.options,
          ...files.options,
          fileStorage: {
            ...fileStorage,
            createDownload(...args) {
              if (signingFails) throw new Error('Storage signing unavailable');
              return fileStorage.createDownload(...args);
            },
          },
        },
      });
      const { client, credentials } = api;

      const admin1 = await foundSite(api, mailbox, {
        email: 'admin@example.test',
        siteName: 'Message Site',
      });
      await approveLaunch(api, admin1, await platformOperator(api));
      const { organizationId, operationId } = admin1;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const path = { organizationId };
      const family = await createTeenager(api, mailbox, {
        familyName: 'Lovelace',
        teenager: { email: 'learner@example.test', givenName: 'Lena' },
        parent: { email: 'guardian@example.test', givenName: 'Gwen' },
      });
      const { teenager: learner, parent: guardian } = family;
      const learnerId = learner.personId;
      credentials.replace(admin1.credential);
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Grade nine',
        key: 'family-materials',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Mathematics',
        key: 'family-materials',
      });
      await enrollTeenager(api, {
        family,
        administrator: admin1,
        organizationId,
        deploymentId,
        classId,
        key: 'family-materials',
        scope: { enrollment: true, purchase: true },
      });
      const as = (session: { credential?: string | null }) =>
        credentials.replace(session.credential ?? '');

      // The school uploads a file, which is scanned, and puts it on sale.
      as(admin1);
      const begun = await client.POST('/api/v1/files/uploads/batch', {
        headers,
        body: {
          operationId,
          files: [
            {
              contentType: 'application/pdf',
              size: scanBytes.length,
              sha256: scanDigest,
              idempotencyKey: 'practice-pack',
            },
          ],
        },
      });
      assert.equal(begun.response.status, 200, JSON.stringify(begun.error));
      const uploadId = begun.data?.items[0]?.uploadId ?? '';
      const upload = { headers, params: { path: { operationId, uploadId } } };
      const verified = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
        upload,
      );
      assert.equal(verified.response.status, 200);
      const activated = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
        upload,
      );
      assert.equal(activated.response.status, 200);
      const assetId = activated.data?.assetId ?? '';
      const publish = (key: string, amount: string, title = 'Practice pack') =>
        client.POST('/api/v1/organizations/{organizationId}/materials', {
          headers: { ...headers, 'Idempotency-Key': key },
          params: { path },
          body: {
            operationId,
            assetId,
            title,
            description: 'Practice pages.',
            fileName: 'pack.pdf',
            amount,
            currency: 'USD',
            idempotencyKey: key,
          },
        });
      const published = await publish('free-pack', '0');
      assert.equal(
        published.response.status,
        200,
        JSON.stringify(published.error),
      );
      const materialId = published.data?.materialId ?? '';
      assert.deepEqual((await publish('free-pack', '0')).data, published.data);
      assert.equal(
        (await publish('free-pack', '0', 'Renamed')).response.status,
        409,
      );
      const paid = await publish('paid-pack', '12.50', 'Paid pack');
      assert.equal(paid.response.status, 200, JSON.stringify(paid.error));
      const seller = () =>
        client.GET('/api/v1/organizations/{organizationId}/materials', {
          headers,
          params: { path },
        });
      assert.deepEqual(
        (await seller()).data?.items
          .map((item) => [item.title, Number(item.amount), item.sold])
          .sort(),
        [
          ['Paid pack', 12.5, 0],
          ['Practice pack', 0, 0],
        ],
      );

      const shelf = async () => {
        const read = await client.GET('/api/v1/materials');
        assert.equal(read.response.status, 200, JSON.stringify(read.error));
        return read.data?.items ?? [];
      };
      const buy = (
        material: { materialId: string; priceId: string },
        key: string,
        beneficiaryId?: string,
      ) =>
        client.POST('/api/v1/materials/{materialId}/purchases', {
          headers: { 'Idempotency-Key': key },
          params: { path: { materialId: material.materialId } },
          body: {
            priceId: material.priceId,
            ...(beneficiaryId ? { beneficiaryId } : {}),
            idempotencyKey: key,
          },
        });

      // A learner under 18 sees it and cannot buy it; a guardian buys it.
      as(learner);
      const seen = await shelf();
      assert.equal(seen.length, 2);
      assert.ok(seen.every((item) => !item.canBuyForSelf && !item.owned));
      const pack = seen.find((item) => item.materialId === materialId);
      const paidPack = seen.find((item) => item.materialId !== materialId);
      assert.ok(pack && paidPack);
      assert.equal((await buy(pack, 'bought-alone')).response.status, 422);
      assert.equal((await seller()).response.status, 404);

      as(guardian);
      const offered = await shelf();
      assert.equal(offered.length, 2);
      assert.ok(
        offered.every((item) => item.children[0]?.personId === learnerId),
      );
      const [order, recoveredOrder] = await Promise.all([
        buy(pack, 'for-lena', learnerId),
        buy(pack, 'resume-lena', learnerId),
      ]);
      assert.equal(order.response.status, 200, JSON.stringify(order.error));
      assert.equal(
        recoveredOrder.response.status,
        200,
        JSON.stringify(recoveredOrder.error),
      );
      assert.deepEqual(recoveredOrder.data, order.data);
      assert.deepEqual(
        (await buy(pack, 'resume-lena', learnerId)).data,
        order.data,
      );
      assert.equal(
        (await buy(paidPack, 'resume-lena', learnerId)).response.status,
        409,
        'a resumed request remains bound to its original payload',
      );
      assert.deepEqual(
        (await buy(pack, 'for-lena', learnerId)).data,
        order.data,
      );
      const orderId = order.data?.orderId ?? '';
      const mine = async () => {
        const read = await client.GET('/api/v1/me/materials');
        assert.equal(read.response.status, 200, JSON.stringify(read.error));
        return read.data?.items ?? [];
      };
      assert.deepEqual(await mine(), [], 'an order alone gives nothing');
      const given = await client.POST(
        '/api/v1/purchases/{orderId}/free-fulfillment',
        {
          headers: { 'Idempotency-Key': 'free:for-lena' },
          params: { path: { orderId } },
          body: { idempotencyKey: 'free:for-lena' },
        },
      );
      assert.equal(given.response.status, 200, JSON.stringify(given.error));
      const again = await buy(pack, 'again-for-lena', learnerId);
      assert.equal(again.response.status, 422);
      assert.match(again.error?.message ?? '', /already have/);
      assert.deepEqual(
        (await shelf()).find((item) => item.materialId === materialId)
          ?.children,
        [],
        'a child who has it is not offered again',
      );
      // A paid one is only ordered: nothing is given until payment.
      const unpaid = await buy(paidPack, 'paid-for-lena', learnerId);
      assert.equal(unpaid.response.status, 200, JSON.stringify(unpaid.error));
      assert.equal(Number(unpaid.data?.unitAmount), 12.5);
      const [bought, ...others] = await mine();
      assert.ok(bought);
      assert.equal(others.length, 0);
      assert.equal(bought.materialId, materialId);
      assert.ok(bought.forName);

      const download = (entitlementId: string) =>
        client.POST('/api/v1/me/materials/{entitlementId}/download', {
          params: { path: { entitlementId } },
        });
      as(admin1);
      const sales = () =>
        client.GET('/api/v1/organizations/{organizationId}/material-sales', {
          headers,
          params: { path },
        });
      assert.deepEqual((await sales()).data?.items, [
        { orderId, title: 'Practice pack', firstDownloadedAt: null },
      ]);
      assert.equal(
        (await download(bought.entitlementId)).response.status,
        404,
        'the seller does not hold it',
      );
      as(learner);
      const [own] = await mine();
      assert.equal(own?.entitlementId, bought.entitlementId);
      assert.equal(own.forName, null);
      signingFails = true;
      assert.equal((await download(own.entitlementId)).response.status, 500);
      as(admin1);
      assert.equal(
        (await sales()).data?.items[0]?.firstDownloadedAt,
        null,
        'failed signing did not record an issued link',
      );
      as(learner);
      signingFails = false;
      const file = await download(own.entitlementId);
      assert.equal(file.response.status, 200, JSON.stringify(file.error));
      assert.equal(file.response.headers.get('cache-control'), 'no-store');
      assert.ok(file.data?.url.includes(assetId));

      // Leaving the shelf stops new sales and keeps what people have.
      as(admin1);
      assert.ok((await sales()).data?.items[0]?.firstDownloadedAt);
      const withdrawn = await client.POST(
        '/api/v1/organizations/{organizationId}/materials/{materialId}/withdrawal',
        { headers, params: { path: { ...path, materialId } } },
      );
      assert.equal(withdrawn.response.status, 200);

      // The same file is in the learner's list of documents and the guardian's,
      // and not in the seller's. Nobody signed out has a list.
      const documents = async (query: string) => {
        const read = await client.GET('/api/v1/me/documents', {
          params: { query: { query } },
        });
        assert.equal(read.response.status, 200, JSON.stringify(read.error));
        return (read.data?.items ?? []).map((item) => [
          item.group,
          item.source,
          item.title,
          item.fileName,
          item.size,
          item.documentId,
          item.personId,
        ]);
      };
      const listed = [
        'material',
        'Practice pack',
        'pack.pdf',
        scanBytes.length,
        bought.entitlementId,
      ];
      assert.deepEqual(await documents('practice'), []);
      as(learner);
      assert.deepEqual(await documents('practice'), [
        ['mine', ...listed, null],
      ]);
      as(guardian);
      assert.deepEqual(await documents('practice'), [
        ['shared', ...listed, learnerId],
      ]);
      as({ credential: null });
      assert.equal(
        (await client.GET('/api/v1/me/documents')).response.status,
        401,
      );
      as(guardian);
      assert.deepEqual(
        (await shelf()).map((item) => item.title),
        ['Paid pack'],
      );
      assert.equal(
        (await buy(pack, 'too-late', learnerId)).response.status,
        404,
      );
      for (const key of ['for-lena', 'resume-lena']) {
        const replay = await buy(pack, key, learnerId);
        assert.equal(replay.response.status, 200, JSON.stringify(replay.error));
        assert.equal(replay.data?.orderId, orderId);
      }
      assert.equal((await download(bought.entitlementId)).response.status, 200);
    } finally {
      await api?.close();
    }
  },
);
