import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import type { FileStorage } from '../../src/modules/files/storage.js';

const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const supported = Boolean(
  adminUrl &&
  process.env['BECOMUNA_DISPOSABLE'] === '1' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname),
);
const schema = fileURLToPath(
  new URL('../../../../packages/database/schema/schema.sql', import.meta.url),
);
const PASSWORD = 'curriculum-plan-import-test';

void test(
  'An author imports a curriculum plan as private drafts, loads its content and reads it back; a ready course is published only after a review of its content, and other organizations are refused',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_plan_import_' + randomBytes(6).toString('hex');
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

    // Private storage holding exactly the bytes the test puts there.
    const stored = new Map<string, { bytes: Buffer; contentType: string }>();
    const bucket = createServer((request, response) => {
      const object = stored.get((request.url ?? '').slice(1));
      if (!object) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        'content-type': object.contentType,
        'content-length': object.bytes.length,
      });
      response.end(object.bytes);
    });
    await new Promise<void>((resolve) =>
      bucket.listen(0, '127.0.0.1', resolve),
    );
    const address = bucket.address();
    assert.ok(address && typeof address !== 'string');
    const bucketUrl = `http://127.0.0.1:${address.port}/`;
    const fileStorage: FileStorage = {
      key: (object) => `${object.organizationId}/${object.assetId}`,
      createUpload: (object) => ({
        url: bucketUrl + object.sha256,
        headers: { 'Content-Type': object.contentType },
        expiresInSeconds: 180,
      }),
      createDownload: (object) => bucketUrl + object.sha256,
      deleteAbandonedObject: () => Promise.resolve(),
      verifyUpload: (object) => {
        const found = stored.get(object.sha256);
        return found?.bytes.length === object.size &&
          found.contentType === object.contentType
          ? Promise.resolve()
          : Promise.reject(new Error('Stored object mismatch'));
      },
    };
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
          fileStorage,
          fileScanner: {
            scan: (object) =>
              Promise.resolve({
                provider: 'fixture-scanner',
                reference: 'fixture-receipt',
                sha256: object.sha256,
                verdict: 'clean',
              }),
          },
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
      /** The only person holding a role in an organization: its founder. */
      const founderOf = (organizationId: string) =>
        psql(
          database,
          `SELECT DISTINCT ra.person_id FROM role_assignments ra
           JOIN entity_refs er ON er.id=ra.scope_id
           WHERE er.organization_id='${organizationId}' AND er.kind='organization'`,
        );
      /** Grant a synthetic role with the given permissions in an organization. */
      const grant = (
        personId: string,
        organizationId: string,
        role: string,
        permissions: string[],
      ) =>
        psql(
          database,
          `SELECT becomuna_auth.ensure_role('${role}','${role}');
           ${permissions
             .map(
               (permission) =>
                 `SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('${role}','${role}'),'${permission}');`,
             )
             .join('\n')}
           INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
             SELECT gen_random_uuid(),'${personId}',r.id,er.id,now()-interval '1 day'
             FROM roles r, entity_refs er
             WHERE r.code='${role}' AND er.organization_id='${organizationId}'
               AND er.kind='organization';`,
        );

      // Two organizations, each with a founder.
      const harbor = await signUp('harbor@example.test', 'Harbor Site');
      const other = await signUp('other@example.test', 'Other Site');
      const harborOrg = harbor.site.organizationId;
      const operationId = harbor.site.operationId;
      const otherOrg = other.site.organizationId;
      const harborHeaders = { 'X-Becomuna-Organization': harborOrg };
      const harborFounder = founderOf(harborOrg);
      // The founder also authors curriculum for the organization.
      grant(harborFounder, harborOrg, 'test_curriculum_author', [
        'write_catalog',
      ]);
      credentials.replace(harbor.credential ?? '');

      grant(founderOf(otherOrg), otherOrg, 'test_curriculum_author', [
        'write_catalog',
      ]);

      /** Upload and activate a file, then confirm instruction rights to it. */
      const manage = async (
        bytes: Buffer,
        contentType: string,
        options: { rights?: boolean } = {},
      ) => {
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        stored.set(sha256, { bytes, contentType });
        const begun = await client.POST('/api/v1/files/uploads/batch', {
          headers: harborHeaders,
          body: {
            operationId,
            files: [
              {
                contentType,
                size: bytes.length,
                sha256,
                idempotencyKey: 'plan-import-' + randomUUID(),
              },
            ],
          },
        });
        assert.equal(begun.response.status, 200, JSON.stringify(begun.error));
        const uploadId = begun.data?.items[0]?.uploadId ?? '';
        const params = { path: { operationId, uploadId } };
        const complete = await client.POST(
          '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
          { headers: harborHeaders, params },
        );
        assert.equal(complete.data?.state, 'verified');
        const activated = await client.POST(
          '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
          { headers: harborHeaders, params },
        );
        assert.equal(activated.data?.assetId, uploadId);
        if (options.rights === false) {
          return { uploadId, digest: sha256, rightsGrantId: randomUUID() };
        }
        const granted = await client.POST('/api/v1/curriculum/rights', {
          headers: harborHeaders,
          body: {
            operationId,
            assetId: uploadId,
            idempotencyKey: 'curriculum-rights-' + uploadId,
          },
        });
        assert.equal(granted.response.status, 200);
        return {
          uploadId,
          digest: sha256,
          rightsGrantId: granted.data?.grantId ?? '',
        };
      };
      const json = (value: unknown, options?: { rights?: boolean }) =>
        manage(Buffer.from(JSON.stringify(value)), 'application/json', options);

      // Two synthetic courses share one lesson and its reading.
      const lesson = (key: string, assetKeys: string[]) => ({
        key,
        title: 'Lesson ' + key,
        objectives: ['Explain ' + key],
        assetKeys,
        activities: [
          ...assetKeys
            .filter((asset) => asset !== 'guide')
            .map((asset) => ({
              key: 'open-' + asset,
              title: 'Open ' + asset,
              kind: asset === 'film' ? 'video' : 'reading',
              assetKeys: [asset],
            })),
          {
            key: 'practise',
            title: 'Practise',
            kind: 'practice',
            assetKeys: [],
          },
        ],
      });
      const selfPaced = (required: string[], optional: string[]) => [
        {
          key: 'self-paced',
          mode: 'self_paced',
          sessions: [],
          requiredAssetKeys: required,
          optionalAssetKeys: optional,
        },
      ];
      const plan = {
        schemaVersion: 'curriculum-plan/v1',
        packageKey: 'garden-basics',
        revision: 1,
        title: 'Garden basics',
        modules: [
          { key: 'start', title: 'Start', lessonKeys: ['soil'] },
          { key: 'grow', title: 'Grow', lessonKeys: ['water'] },
        ],
        lessons: [
          lesson('soil', ['handout', 'guide']),
          lesson('water', ['film']),
        ],
        assets: [
          { key: 'handout', title: 'Soil handout', kind: 'reading' },
          { key: 'film', title: 'Watering film', kind: 'video' },
          { key: 'guide', title: 'Leader guide', kind: 'guide' },
        ],
        courses: [
          {
            key: 'full',
            title: 'Garden course',
            moduleKeys: ['start', 'grow'],
            deliveryPlans: selfPaced(['handout', 'film'], ['guide']),
          },
          {
            key: 'short',
            title: 'Garden taster',
            moduleKeys: ['start'],
            deliveryPlans: selfPaced(['handout'], []),
          },
        ],
      };
      const importPlan = (
        file: { uploadId: string; rightsGrantId: string },
        headers: Record<string, string> = harborHeaders,
        operation = operationId,
      ) =>
        client.POST('/api/v1/curriculum/plan-imports', {
          headers,
          body: {
            operationId: operation,
            uploadId: file.uploadId,
            rightsGrantId: file.rightsGrantId,
          },
        });
      const readImport = (
        importId: string,
        headers: Record<string, string> = harborHeaders,
        operation = operationId,
      ) =>
        client.GET('/api/v1/curriculum/plan-imports/{importId}', {
          headers,
          params: { path: { importId }, query: { operationId: operation } },
        });
      const courseCount = () =>
        psql(
          database,
          `SELECT count(*) FROM courses WHERE publisher_id='${harborOrg}'`,
        );

      // Nothing is created without rights, or from a plan that is not valid.
      const unlicensed = await importPlan(await json(plan, { rights: false }));
      assert.equal(unlicensed.response.status, 404);
      const broken = await importPlan(
        await json({ ...plan, assets: plan.assets.slice(1) }),
      );
      assert.equal(broken.response.status, 422);
      assert.match(broken.error?.message ?? '', /handout/);
      const notJson = await importPlan(
        await manage(Buffer.from('{'), 'application/json'),
      );
      assert.equal(notJson.response.status, 422);
      assert.equal(courseCount(), '0');

      // The plan becomes private drafts; importing it again changes nothing.
      const planFile = await json({ ...plan, title: 'Garden basics plan' });
      const imported = await importPlan(planFile);
      assert.equal(
        imported.response.status,
        200,
        JSON.stringify(imported.error),
      );
      assert.equal(imported.data?.replayed, false);
      const importId = imported.data?.importId ?? '';
      const replay = await importPlan(planFile);
      assert.deepEqual(replay.data, { importId, replayed: true });
      const conflicting = await importPlan(
        await json({ ...plan, title: 'A different plan' }),
      );
      assert.equal(conflicting.response.status, 409);
      assert.equal(courseCount(), '2');

      const before = await readImport(importId);
      assert.equal(before.response.status, 200, JSON.stringify(before.error));
      assert.equal(before.response.headers.get('cache-control'), 'no-store');
      assert.ok(before.data);
      assert.equal(before.data.title, 'Garden basics plan');
      assert.deepEqual(
        before.data.courses.map((course) => [
          course.title,
          course.state,
          course.unitCount,
          course.lessonCount,
          course.activityCount,
        ]),
        [
          ['Garden course', 'draft', 2, 2, 4],
          ['Garden taster', 'draft', 1, 1, 2],
        ],
      );
      assert.deepEqual(
        before.data.content.map((item) => [
          item.assetKey,
          item.state,
          item.loadable,
          item.placementCount,
        ]),
        [
          ['handout', 'planned', true, 2],
          ['film', 'planned', true, 1],
          ['guide', 'planned', false, 0],
        ],
      );
      // The drafts are ordinary curriculum of the organization.
      const courseId = before.data.courses[0]?.courseId ?? '';
      const course = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum/{courseId}',
        {
          headers: harborHeaders,
          params: { path: { organizationId: harborOrg, courseId } },
        },
      );
      assert.equal(course.data?.versions[0]?.state, 'draft');

      // One reading loads into both courses; a repeat is the same batch.
      const planDigest = before.data.planDigest;
      const batch = (
        batchKey: string,
        assetKey: string,
        kind: string,
        file: { uploadId: string; digest: string; rightsGrantId: string },
      ) =>
        json({
          schemaVersion: 'curriculum-content-batch/v1',
          packageKey: plan.packageKey,
          planRevision: 1,
          planDigest,
          batchKey,
          assets: [
            {
              assetKey,
              kind,
              assetId: file.uploadId,
              digest: file.digest,
              rightsGrantId: file.rightsGrantId,
            },
          ],
        });
      const load = (file: { uploadId: string; rightsGrantId: string }) =>
        client.POST(
          '/api/v1/curriculum/plan-imports/{importId}/content-batches',
          {
            headers: harborHeaders,
            params: { path: { importId } },
            body: {
              operationId,
              uploadId: file.uploadId,
              rightsGrantId: file.rightsGrantId,
            },
          },
        );
      const handout = await manage(
        Buffer.from('Synthetic soil handout.'),
        'text/plain',
      );
      const mislabelled = await load(
        await batch('wrong-type', 'film', 'video', handout),
      );
      assert.equal(mislabelled.response.status, 422);
      const batchFile = await batch('first', 'handout', 'reading', handout);
      const loaded = await load(batchFile);
      assert.equal(loaded.response.status, 200, JSON.stringify(loaded.error));
      assert.equal(loaded.data?.contentCount, 1);
      assert.equal(loaded.data?.replayed, false);
      assert.equal((await load(batchFile)).data?.replayed, true);
      const again = await load(
        await batch('second', 'handout', 'reading', handout),
      );
      assert.equal(again.response.status, 409);

      const after = await readImport(importId);
      assert.deepEqual(
        after.data?.content.map((item) => [
          item.state,
          item.loadable,
          item.linkedPlacementCount,
        ]),
        [
          ['loaded', false, 2],
          ['planned', true, 0],
          ['planned', false, 0],
        ],
      );
      assert.deepEqual(
        after.data?.courses.map((item) => [
          item.deliveryPlans[0]?.requiredLoaded,
          item.deliveryPlans[0]?.requiredCount,
        ]),
        [
          [1, 2],
          [1, 1],
        ],
      );
      assert.equal(
        psql(
          database,
          `SELECT count(*) FROM activity_assets WHERE asset_id='${handout.uploadId}'`,
        ),
        '2',
      );
      const listed = await client.GET('/api/v1/curriculum/plan-imports', {
        headers: harborHeaders,
        params: { query: { operationId } },
      });
      assert.deepEqual(
        listed.data?.items.map((item) => [
          item.importId,
          item.courseCount,
          item.contentCount,
          item.loadedCount,
        ]),
        [[importId, 2, 3, 1]],
      );

      // An ordinary review does not name the content, so it releases nothing.
      const courseVersionId = after.data?.courses[1]?.courseVersionId ?? '';
      const review = await client.POST('/api/v1/curriculum/reviews', {
        headers: harborHeaders,
        body: {
          operationId,
          courseVersionId,
          decision: 'approved',
          idempotencyKey: 'plan-import-review',
        },
      });
      assert.equal(review.response.status, 200, JSON.stringify(review.error));
      const publish = (idempotencyKey: string) =>
        client.POST('/api/v1/curriculum/publications', {
          headers: harborHeaders,
          body: { operationId, courseVersionId, idempotencyKey },
        });
      const versionState = () =>
        psql(
          database,
          `SELECT state FROM course_versions WHERE id='${courseVersionId}'`,
        );
      assert.equal((await publish('too-early')).response.status, 422);
      assert.equal(versionState(), 'draft');

      // The full course still needs its film; the taster is ready.
      const releaseOf = async (index: number) => {
        const read = await readImport(importId);
        const release = read.data?.courses[index]?.release;
        assert.ok(release, JSON.stringify(read.error));
        return release;
      };
      const full = await releaseOf(0);
      assert.equal(full.ready, false);
      assert.deepEqual(full.blockers, [
        { assetKey: 'film', title: 'Watering film', reason: 'not_loaded' },
      ]);
      const taster = await releaseOf(1);
      assert.equal(taster.ready, true);
      assert.equal(taster.review, 'outdated');
      const reviewCourse = (
        version: string,
        contentDigest: string,
        idempotencyKey: string,
        headers: Record<string, string> = harborHeaders,
        operation = operationId,
      ) =>
        client.POST(
          '/api/v1/curriculum/plan-imports/{importId}/courses/{courseVersionId}/reviews',
          {
            headers,
            params: { path: { importId, courseVersionId: version } },
            body: {
              operationId: operation,
              decision: 'approved',
              contentDigest,
              idempotencyKey,
            },
          },
        );
      const notReady = await reviewCourse(
        after.data?.courses[0]?.courseVersionId ?? '',
        full.contentDigest,
        'review-full',
      );
      assert.equal(notReady.response.status, 422);
      const stale = await reviewCourse(
        courseVersionId,
        '0'.repeat(64),
        'review-stale',
      );
      assert.equal(stale.response.status, 409);

      // The reviewer opens the loaded file, approves the course and publishes it.
      const openFile = (
        assetKey: string,
        headers: Record<string, string> = harborHeaders,
        operation = operationId,
      ) =>
        client.POST(
          '/api/v1/curriculum/plan-imports/{importId}/content/{assetKey}/download',
          {
            headers,
            params: { path: { importId, assetKey } },
            body: { operationId: operation },
          },
        );
      const file = await openFile('handout');
      assert.equal(file.data?.assetId, handout.uploadId);
      assert.equal(
        await (await fetch(file.data?.url ?? '')).text(),
        'Synthetic soil handout.',
      );
      assert.equal((await openFile('film')).response.status, 404);
      const approve = () =>
        reviewCourse(courseVersionId, taster.contentDigest, 'review-taster');
      const approved = await approve();
      assert.equal(
        approved.response.status,
        200,
        JSON.stringify(approved.error),
      );
      assert.deepEqual((await approve()).data, approved.data);
      assert.equal((await releaseOf(1)).review, 'approved');
      const published = await publish('publish-taster');
      assert.equal(
        published.response.status,
        200,
        JSON.stringify(published.error),
      );
      assert.equal(versionState(), 'published');

      // Later content fills the course still in draft and leaves the other alone.
      const film = await manage(Buffer.from('Synthetic film.'), 'video/mp4');
      const filmLoaded = await load(await batch('film', 'film', 'video', film));
      assert.equal(
        filmLoaded.response.status,
        200,
        JSON.stringify(filmLoaded.error),
      );
      const released = await readImport(importId);
      assert.deepEqual(
        released.data?.courses.map((item) => [item.state, item.release.ready]),
        [
          ['draft', true],
          ['published', true],
        ],
      );
      assert.equal(released.data?.content[0]?.state, 'loaded');

      // An operation workspace is refused before anything is read.
      const narrow = await readImport(importId, {
        ...harborHeaders,
        'X-Becomuna-Operation': operationId,
      });
      assert.equal(narrow.response.status, 403);

      // Withdrawn rights show at once and stop further loading.
      psql(
        database,
        `UPDATE asset_rights_grants SET revoked_at=now(),revoked_by='${harborFounder}'
           WHERE id='${planFile.rightsGrantId}'`,
      );
      const lapsed = await readImport(importId);
      assert.equal(lapsed.data?.sourceRightsCurrent, false);
      assert.equal(lapsed.data?.content[0]?.state, 'rights_lapsed');
      assert.equal(lapsed.data?.courses[0]?.release.ready, false);
      assert.equal((await openFile('handout')).response.status, 200);
      assert.equal((await load(batchFile)).response.status, 422);

      // Another organization's author cannot read, import or list any of it.
      credentials.replace(other.credential ?? '');
      const otherHeaders = { 'X-Becomuna-Organization': otherOrg };
      const otherOperation = other.site.operationId;
      assert.equal(
        (await readImport(importId, otherHeaders, otherOperation)).response
          .status,
        404,
      );
      assert.equal((await readImport(importId)).response.status, 404);
      assert.equal(
        (await importPlan(planFile, otherHeaders, otherOperation)).response
          .status,
        404,
      );
      assert.equal(
        (await openFile('handout', otherHeaders, otherOperation)).response
          .status,
        404,
      );
      assert.equal(
        (
          await reviewCourse(
            courseVersionId,
            taster.contentDigest,
            'review-foreign',
            otherHeaders,
            otherOperation,
          )
        ).response.status,
        404,
      );
      const otherList = await client.GET('/api/v1/curriculum/plan-imports', {
        headers: otherHeaders,
        params: { query: { operationId: otherOperation } },
      });
      assert.deepEqual(otherList.data?.items, []);
    } finally {
      bucket.close();
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
