import assert from 'node:assert/strict';
import test from 'node:test';
import {} from '../../../../packages/sdk/src/index.js';
import {
  adminPsql,
  disposableRun,
  startDisposableApi,
} from './support/disposable-api.js';
import {
  approveShcuRevision,
  loadSetupDocument,
  runShcuSetup,
  SHCU,
} from '../../../../scripts/shcu-production-setup.mjs';

// Rehearses scripts/shcu-production-setup.mjs through the real Fastify app on
// a disposable database. The production owner and platform scope are replaced
// by the synthetic outsider persona with a pending platform_operator
// assignment; every other identity and payload is the production plan.
const DATABASE = 'becomuna_test_shcu_setup';

const OUTSIDER = 'f1000000-0000-4000-8000-000000000027';
const PLATFORM_SCOPE_REF = 'f1000000-0000-4000-8000-0000000000e1';
const PENDING_ASSIGNMENT = 'f6c00000-0000-4000-8000-000000000001';
const EVIDENCE = {
  asset: 'f6c00000-0000-4000-8000-000000000002',
  document: 'f6c00000-0000-4000-8000-000000000003',
  version: 'f6c00000-0000-4000-8000-000000000004',
} as const;

const scalar = (sql: string) => adminPsql(DATABASE, sql).trim();

const counts = () =>
  scalar(
    `SELECT concat_ws(',',
       (SELECT count(*) FROM organizations WHERE id='${SHCU.organization.id}'),
       (SELECT count(*) FROM operations WHERE id='${SHCU.operation.id}'),
       (SELECT count(*) FROM sites WHERE id='${SHCU.site.id}'),
       (SELECT count(*) FROM brand_versions bv JOIN brands b ON b.id=bv.brand_id
         WHERE b.owner_id='${SHCU.organization.id}'),
       (SELECT count(*) FROM websites WHERE owner_id='${SHCU.organization.id}'),
       (SELECT count(*) FROM website_revisions r JOIN websites w ON w.id=r.website_id
         WHERE w.owner_id='${SHCU.organization.id}'),
       (SELECT count(*) FROM website_publications p JOIN websites w ON w.id=p.website_id
         WHERE w.owner_id='${SHCU.organization.id}' AND p.withdrawn_at IS NULL))`,
  );

void test(
  'SHCU production setup rehearsal through canonical APIs',
  disposableRun,
  async () => {
    const api = await startDisposableApi({
      database: DATABASE,
      poolMax: 2,
    });
    const { client } = api;
    const signIn = (subject: string) => api.signIn(subject);
    // Labelled prerequisites with no API operation yet (test-inventory.json).
    // Mirror production: a platform_operator assignment pending acceptance.
    adminPsql(
      DATABASE,
      `INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
       VALUES('${PENDING_ASSIGNMENT}','${OUTSIDER}',
         (SELECT id FROM roles WHERE code='platform_operator'),
         '${PLATFORM_SCOPE_REF}','infinity')`,
    );

    const ids = { ...SHCU, ownerAssignmentId: PENDING_ASSIGNMENT };
    const document = loadSetupDocument();
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);

    try {
      // A non-operator session cannot establish the institution.
      await signIn('teacher-a');
      await assert.rejects(
        runShcuSetup({
          client,
          dryRun: false,
          organizationEmail: 'office@shcu.test',
          ids: { ...ids, ownerAssignmentId: PENDING_ASSIGNMENT },
          document,
          log,
        }),
        /acceptRoleAssignment failed with HTTP (403|404)/,
      );
      assert.equal(counts(), '0,0,0,0,0,0,0');

      // Dry run issues no requests.
      const plan = await runShcuSetup({
        client: undefined,
        dryRun: true,
        organizationEmail: undefined,
        ids,
        document,
        log,
      });
      assert.equal(plan.organizationId, SHCU.organization.id);
      assert.equal(counts(), '0,0,0,0,0,0,0');

      await signIn('outsider');
      const drafted = await runShcuSetup({
        client,
        dryRun: false,
        organizationEmail: 'Office@SHCU.test',
        ids,
        document,
        log,
      });
      assert.equal(drafted.status, 'awaiting_approval');
      assert.equal(counts(), '1,1,1,1,1,1,0');
      assert.equal(
        scalar(
          `SELECT valid_from < 'infinity' FROM role_assignments
           WHERE id='${PENDING_ASSIGNMENT}'`,
        ),
        't',
      );
      assert.equal(
        scalar(
          `SELECT concat_ws('|',o.name,o.status,s.timezone,s.kind,op.kind)
           FROM organizations o JOIN operations op ON op.operator_id=o.id
           JOIN sites s ON s.id='${SHCU.site.id}'
           WHERE o.id='${SHCU.organization.id}'`,
        ),
        'South Hayward Community University|active|America/Los_Angeles|physical|community_learning',
      );

      // The evidence document the script does not fabricate. Seeded here as in
      // launch-workflows; production uses Files upload.
      adminPsql(
        DATABASE,
        `INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
           VALUES('${EVIDENCE.asset}','${SHCU.organization.id}',
             'shcu/rehearsal-review.pdf','application/pdf','${'0'.repeat(64)}','owned');
         INSERT INTO documents(id,owner_id,title,classification)
           VALUES('${EVIDENCE.document}','${SHCU.organization.id}',
             'Rehearsal website review','internal');
         INSERT INTO document_versions(id,document_id,revision,asset_id,digest)
           VALUES('${EVIDENCE.version}','${EVIDENCE.document}',1,
             '${EVIDENCE.asset}','${'0'.repeat(64)}');`,
      );
      const review = {
        client,
        websiteId: drafted.websiteId,
        revisionId: drafted.revisionId,
        evidenceVersionId: EVIDENCE.version,
        ids,
        document,
        log,
      };
      // Someone who does not lead SHCU cannot approve its website.
      await signIn('teacher-a');
      await assert.rejects(
        approveShcuRevision(review),
        /approveWebsiteRevision failed with HTTP 404/,
      );
      // The administrator who made the revision approves it; no second person.
      await signIn('outsider');
      const approved = await approveShcuRevision(review);
      assert.equal(approved.state, 'approved');
      assert.deepEqual(await approveShcuRevision(review), approved);

      const first = await runShcuSetup({
        client,
        dryRun: false,
        organizationEmail: 'office@shcu.test',
        ids,
        document,
        log,
      });
      assert.equal(first.status, 'published');
      assert.equal(first.websiteId, drafted.websiteId);
      assert.equal(first.revisionId, drafted.revisionId);
      assert.equal(counts(), '1,1,1,1,1,1,1');
      assert.equal(
        scalar(
          `SELECT r.content = '${JSON.stringify(document.content).replaceAll("'", "''")}'::jsonb
             AND r.state='published'
             AND r.template_version_id='${SHCU.templateVersionId}'
           FROM website_revisions r WHERE r.id='${first.revisionId}'`,
        ),
        't',
      );

      // Canonical readbacks as the owner.
      const settings = await client.GET(
        '/api/v1/organizations/{organizationId}/settings',
        {
          headers: { 'X-Becomuna-Organization': SHCU.organization.id },
          params: { path: { organizationId: SHCU.organization.id } },
        },
      );
      assert.deepEqual(settings.data, {
        email: 'office@shcu.test',
        timezone: 'America/Los_Angeles',
      });
      const route = await client.GET(
        '/api/v1/site-route-identities/{organizationSlug}/{siteSlug}',
        {
          headers: { 'X-Becomuna-Organization': SHCU.organization.id },
          params: {
            path: { organizationSlug: 'shcu', siteSlug: 'family-life-complex' },
          },
        },
      );
      assert.equal(route.data?.siteId, SHCU.site.id);
      const history = await client.GET(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publications',
        {
          headers: { 'X-Becomuna-Organization': SHCU.organization.id },
          params: {
            path: {
              organizationId: SHCU.organization.id,
              operationId: SHCU.operation.id,
              siteId: SHCU.site.id,
              websiteId: String(first.websiteId),
            },
            query: { limit: 10 },
          },
        },
      );
      assert.equal(history.response.status, 200);
      assert.equal(history.data?.items.length, 1);
      assert.equal(history.data?.items[0]?.revisionId, first.revisionId);
      assert.deepEqual(history.data?.items[0]?.content, document.content);
      assert.equal(
        history.data?.items[0]?.templateContract['code'],
        'adult-learning',
      );

      // A rerun reads back and replays without creating anything.
      const second = await runShcuSetup({
        client,
        dryRun: false,
        organizationEmail: 'office@shcu.test',
        ids,
        document,
        log,
      });
      assert.deepEqual(second, first);
      assert.equal(counts(), '1,1,1,1,1,1,1');
    } finally {
      process.stdout.write(`${lines.join('\n')}\n`);
      await api.close();
    }
  },
);
