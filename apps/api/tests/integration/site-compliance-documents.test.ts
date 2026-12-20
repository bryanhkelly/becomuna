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
import type { ScanDecision } from '../../src/modules/files/quarantine.js';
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
const PASSWORD = 'site-compliance-test';

void test(
  'Site compliance documents: catalogue, status, replay, conflicts, archive, reminders and isolation',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_site_compliance_' + randomBytes(6).toString('hex');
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
      // Private storage serves the declared bytes; the scanner's verdict is set per step.
      const scanBytes = Buffer.from('%PDF-1.4 certificate of occupancy');
      const scanDigest = createHash('sha256').update(scanBytes).digest('hex');
      let verdict: ScanDecision['verdict'] = 'clean';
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
          fileStorage,
          fileScanner: {
            scan: (object) =>
              Promise.resolve({
                provider: 'fixture-scanner',
                reference: 'fixture-evidence-receipt',
                sha256: object.sha256,
                verdict,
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

      /** A new person signs up and creates a site, as /site/new does. */
      const signUp = async (email: string, siteName: string) => {
        const sent = await client.POST('/api/v1/site-signups', {
          body: {
            email,
            givenName: 'Grace',
            familyName: 'Hopper',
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
              accessCode: 'Compliance-Docs-2026!',
            },
          },
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };

      const founder = await signUp(
        'founder@example.test',
        'Harbor Learning Center',
      );
      credentials.replace(founder.credential ?? '');
      const { organizationId, siteId } = founder.site;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const path = { organizationId, siteId };
      const base =
        '/api/v1/organizations/{organizationId}/sites/{siteId}/compliance-documents' as const;
      const one =
        '/api/v1/organizations/{organizationId}/sites/{siteId}/compliance-documents/{documentId}' as const;
      const list = async () => {
        const read = await client.GET(base, { headers, params: { path } });
        assert.equal(read.response.status, 200);
        assert.ok(read.data);
        return read.data;
      };
      const day = (offset: number, from: string) => {
        const date = new Date(from + 'T00:00:00Z');
        date.setUTCDate(date.getUTCDate() + offset);
        return date.toISOString().slice(0, 10);
      };

      // An in-person site is advised to keep the building documents.
      const empty = await list();
      assert.equal(empty.delivery, 'in_person');
      assert.deepEqual(empty.documents, []);
      assert.equal(empty.types.length, 15);
      assert.deepEqual(empty.missing, [
        'certificate_of_occupancy',
        'fire_inspection',
        'emergency_plan',
        'general_liability_insurance',
        'lease_or_deed',
        'background_check_policy',
      ]);
      assert.equal(empty.summary.missing, 6);
      const today = empty.today;

      const occupancy = randomUUID();
      const record = (
        documentId: string,
        body: {
          expectedRevision: number;
          documentType: string;
          title: string;
          issuer?: string | null;
          referenceNumber?: string | null;
          issuedOn?: string | null;
          expiresOn?: string | null;
          remindDays?: number;
          notes?: string | null;
          fileUploadId?: string | null;
        },
      ) =>
        client.PUT(one, {
          headers,
          params: { path: { ...path, documentId } },
          body: {
            issuer: null,
            referenceNumber: null,
            issuedOn: null,
            expiresOn: null,
            remindDays: 30,
            notes: null,
            fileUploadId: null,
            ...body,
          },
        });

      const saved = await record(occupancy, {
        expectedRevision: 0,
        documentType: 'certificate_of_occupancy',
        title: '  Certificate of occupancy  ',
        issuer: 'City of Oakland Building Department',
        referenceNumber: 'CO-2024-118',
        issuedOn: '2024-03-01',
      });
      assert.equal(saved.response.status, 200);
      assert.equal(saved.data?.title, 'Certificate of occupancy');
      assert.equal(saved.data?.status, 'valid');
      assert.equal(saved.data?.daysUntilExpiry, null);
      assert.equal(saved.data?.revision, 1);

      // Replaying the same save returns it; a stale revision conflicts.
      const replay = await record(occupancy, {
        expectedRevision: 0,
        documentType: 'certificate_of_occupancy',
        title: 'Certificate of occupancy',
        issuer: 'City of Oakland Building Department',
        referenceNumber: 'CO-2024-118',
        issuedOn: '2024-03-01',
      });
      assert.equal(replay.response.status, 200);
      assert.equal(replay.data?.revision, 1);
      const stale = await record(occupancy, {
        expectedRevision: 0,
        documentType: 'certificate_of_occupancy',
        title: 'Different title',
      });
      assert.equal(stale.response.status, 409);

      // Expiring inside its window, expired, and valid beyond the window.
      const fire = randomUUID();
      const insurance = randomUUID();
      const lease = randomUUID();
      assert.equal(
        (
          await record(fire, {
            expectedRevision: 0,
            documentType: 'fire_inspection',
            title: 'Annual fire inspection',
            issuedOn: day(-350, today),
            expiresOn: day(10, today),
          })
        ).data?.status,
        'expiring',
      );
      assert.equal(
        (
          await record(insurance, {
            expectedRevision: 0,
            documentType: 'general_liability_insurance',
            title: 'Liability policy',
            expiresOn: day(-3, today),
          })
        ).data?.status,
        'expired',
      );
      const leaseSaved = await record(lease, {
        expectedRevision: 0,
        documentType: 'lease_or_deed',
        title: 'Building lease',
        expiresOn: day(200, today),
        remindDays: 60,
      });
      assert.equal(leaseSaved.data?.status, 'valid');
      assert.equal(leaseSaved.data?.daysUntilExpiry, 200);

      // Invalid input is refused.
      const backwards = await record(randomUUID(), {
        expectedRevision: 0,
        documentType: 'fire_inspection',
        title: 'Backwards',
        issuedOn: '2026-01-02',
        expiresOn: '2026-01-01',
      });
      assert.equal(backwards.response.status, 422);
      const unknown = await record(randomUUID(), {
        expectedRevision: 0,
        documentType: 'unknown_type',
        title: 'Unknown',
      });
      assert.equal(unknown.response.status, 422);

      // An expired policy still counts as missing.
      const register = await list();
      assert.deepEqual(register.summary, {
        valid: 2,
        expiring: 1,
        expired: 1,
        missing: 3,
      });
      assert.deepEqual(register.missing, [
        'emergency_plan',
        'general_liability_insurance',
        'background_check_policy',
      ]);

      // Updating the lease advances its revision.
      const renewed = await record(lease, {
        expectedRevision: 1,
        documentType: 'lease_or_deed',
        title: 'Building lease (renewed)',
        expiresOn: day(500, today),
        remindDays: 60,
      });
      assert.equal(renewed.response.status, 200);
      assert.equal(renewed.data?.revision, 2);

      // Reminders: one for the expiring and one for the expired document.
      const issued = psql(
        database,
        'SELECT becomuna_auth.issue_site_compliance_reminders(100)',
      );
      assert.equal(issued, '2');
      assert.equal(
        psql(
          database,
          'SELECT becomuna_auth.issue_site_compliance_reminders(100)',
        ),
        '0',
      );
      const stages = psql(
        database,
        `SELECT string_agg(payload->>'stage'||':'||(payload->>'documentType')||':'||
           becomuna_auth.notification_class(kind,payload)||':'||
           becomuna_auth.notification_email_title(kind,payload),',' ORDER BY payload->>'stage')
         FROM notifications WHERE payload->>'source'='site_compliance'`,
      );
      assert.equal(
        stages,
        'expired:general_liability_insurance:action_required:Site document expired,' +
          'expiring:fire_inspection:action_required:Site document expiring soon',
      );

      // Archiving removes a record from the register and is idempotent.
      const archive = (documentId: string, expectedRevision: number) =>
        client.POST(`${one}/archive`, {
          headers,
          params: { path: { ...path, documentId } },
          body: { expectedRevision },
        });
      assert.equal((await archive(insurance, 2)).response.status, 409);
      assert.equal((await archive(insurance, 1)).response.status, 200);
      assert.equal((await archive(insurance, 1)).response.status, 200);
      const afterArchive = await list();
      assert.equal(afterArchive.documents.length, 3);
      assert.equal(afterArchive.summary.expired, 0);
      const editArchived = await record(insurance, {
        expectedRevision: 1,
        documentType: 'general_liability_insurance',
        title: 'Liability policy again',
      });
      assert.equal(editArchived.response.status, 422);
      assert.equal(
        psql(
          database,
          `SELECT string_agg(action,',' ORDER BY action) FROM audit_events
           WHERE object_type='site_compliance_document' AND object_id='${insurance}'`,
        ),
        'site.compliance_document.archived,site.compliance_document.recorded',
      );

      // A copy of the file: reserved for the site, uploaded, verified and
      // scanned, then attached to a document and downloaded.
      const reserve = (idempotencyKey: string, sha256 = scanDigest) =>
        client.POST(`${base}/uploads`, {
          headers,
          params: { path },
          body: {
            idempotencyKey,
            fileName: 'occupancy.pdf',
            contentType: 'application/pdf',
            size: scanBytes.length,
            sha256,
          },
        });
      const reserved = await reserve('occupancy-scan');
      assert.equal(reserved.response.status, 200);
      assert.equal(reserved.data?.state, 'pending');
      assert.ok(reserved.data?.upload?.url);
      const uploadId = reserved.data?.uploadId ?? '';
      assert.equal((await reserve('occupancy-scan')).data?.uploadId, uploadId);
      assert.equal(
        (await reserve('occupancy-scan', 'f'.repeat(64))).response.status,
        409,
      );
      const finish = (id: string) =>
        client.POST(`${base}/uploads/{uploadId}/finish`, {
          headers,
          params: { path: { ...path, uploadId: id } },
        });
      const occupancyNow = () =>
        list().then((register) => {
          const found = register.documents.find((d) => d.id === occupancy);
          assert.ok(found);
          return found;
        });
      const unscanned = await record(occupancy, {
        expectedRevision: (await occupancyNow()).revision,
        documentType: 'certificate_of_occupancy',
        title: 'Certificate of occupancy',
        fileUploadId: uploadId,
      });
      assert.equal(unscanned.response.status, 422);
      verdict = 'infected';
      assert.equal((await finish(uploadId)).response.status, 422);
      verdict = 'clean';
      const finished = await finish(uploadId);
      assert.equal(finished.response.status, 200);
      assert.equal(finished.data?.name, 'occupancy.pdf');
      assert.equal(finished.data?.size, scanBytes.length);
      assert.equal((await finish(uploadId)).response.status, 200);
      // A site copy never becomes a shared asset.
      assert.equal(
        psql(
          database,
          `DO $$ BEGIN
             INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
               VALUES('${uploadId}','${organizationId}','assets/${organizationId}/${uploadId}',
                 'application/pdf','${scanDigest}','restricted');
             UPDATE file_upload_intents SET activated_asset_id=id,scan_provider='x',
               scan_reference='y',activated_at=now() WHERE id='${uploadId}';
             RAISE NOTICE 'activated';
           EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
           SELECT count(*) FROM assets WHERE id='${uploadId}';`,
        ),
        '0',
      );
      const before = await occupancyNow();
      assert.equal(before.file, null);
      const withCopy = {
        expectedRevision: before.revision,
        documentType: 'certificate_of_occupancy',
        title: 'Certificate of occupancy',
        issuer: before.issuer,
        referenceNumber: before.referenceNumber,
        issuedOn: before.issuedOn,
        fileUploadId: uploadId,
      };
      const attached = await record(occupancy, withCopy);
      assert.equal(attached.response.status, 200);
      assert.equal(attached.data?.file?.name, 'occupancy.pdf');
      assert.equal(attached.data?.revision, before.revision + 1);
      assert.equal(
        (await record(occupancy, withCopy)).data?.revision,
        before.revision + 1,
      );
      // Saving without a new copy keeps the one it has.
      const kept = await record(occupancy, {
        ...withCopy,
        expectedRevision: before.revision + 1,
        notes: 'Posted by the front door',
        fileUploadId: null,
      });
      assert.equal(kept.response.status, 200);
      assert.equal(kept.data?.file?.uploadId, uploadId);
      const downloaded = await client.GET(`${one}/file`, {
        headers,
        params: { path: { ...path, documentId: occupancy } },
      });
      assert.equal(downloaded.response.status, 200);
      assert.equal(downloaded.data?.name, 'occupancy.pdf');
      assert.ok(downloaded.data?.url.includes(uploadId));
      const noCopy = await client.GET(`${one}/file`, {
        headers,
        params: { path: { ...path, documentId: lease } },
      });
      assert.equal(noCopy.response.status, 404);
      const leaseNow = (await list()).documents.find((d) => d.id === lease);
      assert.ok(leaseNow);
      const reused = await record(lease, {
        expectedRevision: leaseNow.revision,
        documentType: 'lease_or_deed',
        title: leaseNow.title,
        fileUploadId: uploadId,
      });
      assert.equal(reused.response.status, 422);
      assert.equal(
        psql(
          database,
          `SELECT details->>'fileUploadId' FROM audit_events
           WHERE object_type='site_compliance_document' AND object_id='${occupancy}'
           ORDER BY occurred_at DESC LIMIT 1`,
        ),
        uploadId,
      );

      // Another organization's manager cannot read or write this site.
      credentials.replace('');
      const other = await signUp('other@example.test', 'Other Center');
      credentials.replace(other.credential ?? '');
      const foreign = await client.GET(base, {
        headers: { 'X-Becomuna-Organization': organizationId },
        params: { path },
      });
      assert.notEqual(foreign.response.status, 200);
      const foreignOwn = await client.GET(base, {
        headers: { 'X-Becomuna-Organization': other.site.organizationId },
        params: {
          path: {
            organizationId: other.site.organizationId,
            siteId: siteId,
          },
        },
      });
      assert.notEqual(foreignOwn.response.status, 200);
      const foreignWrite = await client.PUT(one, {
        headers: { 'X-Becomuna-Organization': organizationId },
        params: { path: { ...path, documentId: lease } },
        body: {
          expectedRevision: 2,
          documentType: 'lease_or_deed',
          title: 'Hijacked',
          issuer: null,
          referenceNumber: null,
          issuedOn: null,
          expiresOn: null,
          remindDays: 30,
          notes: null,
          fileUploadId: null,
        },
      });
      assert.notEqual(foreignWrite.response.status, 200);
      const foreignFile = await client.GET(`${one}/file`, {
        headers: { 'X-Becomuna-Organization': organizationId },
        params: { path: { ...path, documentId: occupancy } },
      });
      assert.notEqual(foreignFile.response.status, 200);
      const foreignUpload = await client.POST(`${base}/uploads`, {
        headers: { 'X-Becomuna-Organization': organizationId },
        params: { path },
        body: {
          idempotencyKey: 'foreign-scan',
          fileName: 'foreign.pdf',
          contentType: 'application/pdf',
          size: scanBytes.length,
          sha256: scanDigest,
        },
      });
      assert.notEqual(foreignUpload.response.status, 200);
      credentials.replace('');
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
