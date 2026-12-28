import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createR2Storage } from '../../src/modules/files/storage.js';

const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const supported = Boolean(
  adminUrl &&
  process.env['BECOMUNA_DISPOSABLE'] === '1' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname),
);
const schema = fileURLToPath(
  new URL('../../../../packages/database/schema/schema.sql', import.meta.url),
);
const PASSWORD = 'family-materials-test';

void test(
  'A school sells a file, a guardian gets it for a child, and both download it',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_materials_' + randomBytes(6).toString('hex');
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
      // Private storage serves the declared bytes.
      const scanBytes = Buffer.from('%PDF-1.4 practice pack');
      const scanDigest = createHash('sha256').update(scanBytes).digest('hex');
      let signingFails = false;
      const fileStorage = createR2Storage(
        {
          accountId: 'a'.repeat(32),
          bucket: 'test-private',
          accessKeyId: 'test-key',
          secretAccessKey: 'test-secret',
          namespace: 'isolated-test',
        },
        () =>
          Promise.resolve(
            new Response(new Uint8Array(scanBytes), {
              headers: {
                'Content-Length': String(scanBytes.length),
                'Content-Type': 'application/pdf',
              },
            }),
          ),
      );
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
          fileStorage: {
            ...fileStorage,
            createDownload(...args) {
              if (signingFails) throw new Error('Storage signing unavailable');
              return fileStorage.createDownload(...args);
            },
          },
          fileScanner: {
            scan: (object) =>
              Promise.resolve({
                provider: 'fixture-scanner',
                reference: 'fixture-evidence-receipt',
                sha256: object.sha256,
                verdict: 'clean',
              }),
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
      const admin1 = await signUp('admin@example.test', 'Message Site');
      const learner = await signUp('learner@example.test', 'Learner Site');
      const guardian = await signUp('guardian@example.test', 'Guardian Site');
      const organizationId = admin1.site.organizationId;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const path = { organizationId };
      const personOf = (id: string) =>
        psql(
          database,
          `SELECT DISTINCT ra.person_id FROM role_assignments ra
           WHERE becomuna_auth.organization_of_ref(ra.scope_id)='${id}'`,
        );
      const adminId = personOf(organizationId);
      const learnerId = personOf(learner.site.organizationId);
      const guardianId = personOf(guardian.site.organizationId);
      const operationId = randomUUID();
      const [program, version, offering, offeringVersion, deployment] =
        Array.from({ length: 5 }, () => randomUUID());
      psql(
        database,
        `UPDATE organizations SET status='active';
         UPDATE sites SET status='active';
         -- The two families hold no role anywhere.
         UPDATE role_assignments SET revoked_at=now() WHERE person_id IN ('${learnerId}','${guardianId}');
         INSERT INTO currencies(id,code,minor_units) VALUES(gen_random_uuid(),'USD',2) ON CONFLICT DO NOTHING;
         INSERT INTO operations(id,operator_id,name,kind,status) VALUES('${operationId}','${organizationId}','School','school','active');
         INSERT INTO entity_refs(id,operation_id,kind) VALUES(gen_random_uuid(),'${operationId}','operation') ON CONFLICT DO NOTHING;
         SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('materials_seller','Seller'),code)
           FROM unnest(ARRAY['write_catalog','read_catalog','manage_organization','write_finance','read_finance']) code;
         INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT gen_random_uuid(),'${adminId}',becomuna_auth.ensure_role('materials_seller','Seller'),e.id,now()-interval '1 day'
           FROM entity_refs e WHERE e.organization_id='${organizationId}' AND e.kind='organization';
         INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
           VALUES(gen_random_uuid(),'${guardianId}','${learnerId}','{"purchase":true}','${adminId}',now()-interval '1 day');
         INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
           VALUES(gen_random_uuid(),'${learnerId}','${operationId}','Lena',current_date-interval '10 years');
         INSERT INTO programs(id,publisher_id,title,status) VALUES('${program}','${organizationId}','Program','active');
         INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES('${version}','${program}',1,'Fixture','{}','published');
         INSERT INTO offerings(id,program_id,title,status) VALUES('${offering}','${program}','Offering','available');
         INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES('${offeringVersion}','${offering}','${version}',1,'{}','published');
         INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES('${deployment}','${operationId}','${offeringVersion}','Now','active');
         INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES(gen_random_uuid(),'${learnerId}','${deployment}','active',now()-interval '1 day');`,
      );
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
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
