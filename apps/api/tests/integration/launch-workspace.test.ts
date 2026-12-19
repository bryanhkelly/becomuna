import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { createDatabase } from '../../src/foundation/database.js';
import { withSessionPrincipal } from '../../src/foundation/context.js';
import { resolvePrivateLaunchSource } from '../../src/modules/launch/intelligence-source.js';
import {
  prepareLaunchIntelligenceTask,
  validateLaunchIntelligenceOutput,
} from '../../src/modules/launch/intelligence-task.js';
import { submitProposal } from '../../src/modules/launch/workspace-repository.js';
import { loadConfig } from '../../src/config.js';

const DATABASE = 'becomuna_test_launch_workspace';
const ISSUER = 'https://identity.test.becomuna.local';
const AUDIENCE = 'becomuna-api';
const PASSWORD = 'foundation-test';
const enabled = process.env['BECOMUNA_DISPOSABLE'] === '1';
const suppliedRuntimeUrl = process.env['BECOMUNA_RUNTIME_URL'];
const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';
const OTHER_ORGANIZATION = 'f1000000-0000-4000-8000-000000000002';
const STAFF = 'f1000000-0000-4000-8000-000000000026';
const DOCUMENT_VERSION = 'f5100000-0000-4000-8000-000000000003';
const scope = {
  organizationId: ORGANIZATION,
  operationId: 'f1000000-0000-4000-8000-000000000006',
  siteId: 'f1000000-0000-4000-8000-000000000004',
};
const launches =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches' as const;
const launch = `${launches}/{launchId}` as const;
const stream = `${launch}/workstreams/{workstream}` as const;

function psql(database: string, sql: string, file?: string): string {
  const command = [
    '-v',
    'ON_ERROR_STOP=1',
    '-X',
    '-q',
    ...(file ? ['-f', file] : ['-At', '-c', sql]),
  ];
  if (adminUrl) {
    const url = new URL(adminUrl);
    url.pathname = `/${database}`;
    return execFileSync('psql', [...command, '-d', url.toString()], {
      encoding: 'utf8',
    }).trim();
  }
  return execFileSync(
    'sudo',
    ['-u', 'postgres', 'psql', ...command, '-d', database],
    { encoding: 'utf8' },
  ).trim();
}

const root = new URL('../../../../', import.meta.url);

function resetDatabase(): string {
  psql('postgres', `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  psql('postgres', `CREATE DATABASE ${DATABASE}`);
  const migrationUrl = new URL(adminUrl ?? 'postgresql:///');
  migrationUrl.pathname = `/${DATABASE}`;
  execFileSync(process.execPath, ['scripts/db-migrate.mjs'], {
    cwd: fileURLToPath(root),
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: adminUrl
        ? migrationUrl.toString()
        : `postgresql:///${DATABASE}`,
      BECOMUNA_ALLOW_DATABASE_MIGRATION: '1',
    },
    stdio: 'ignore',
  });
  if (!suppliedRuntimeUrl) {
    psql(
      DATABASE,
      `DO $$ BEGIN
         CREATE ROLE becomuna_api_runtime LOGIN
           NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
       EXCEPTION WHEN duplicate_object THEN NULL;
       END $$;
       ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
       GRANT becomuna_app TO becomuna_api_runtime;`,
    );
  }
  psql(
    DATABASE,
    `GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime`,
  );
  psql(
    DATABASE,
    '',
    fileURLToPath(
      new URL(
        'packages/database/schema/fixtures/api_foundation_seed.sql',
        root,
      ),
    ),
  );
  psql(
    DATABASE,
    `INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
       VALUES('f5100000-0000-4000-8000-000000000001','${ORGANIZATION}',
         'launch/flyer.pdf','application/pdf',repeat('a',64),'owned');
     INSERT INTO documents(id,owner_id,title,classification)
       VALUES('f5100000-0000-4000-8000-000000000002','${ORGANIZATION}',
         'Program flyer','internal');
     INSERT INTO document_versions(id,document_id,revision,asset_id,digest)
       VALUES('${DOCUMENT_VERSION}','f5100000-0000-4000-8000-000000000002',1,
         'f5100000-0000-4000-8000-000000000001',repeat('a',64));`,
  );
  const runtime = new URL(
    suppliedRuntimeUrl ??
      `postgresql://becomuna_api_runtime:${PASSWORD}@127.0.0.1:5432/`,
  );
  runtime.pathname = `/${DATABASE}`;
  return runtime.toString();
}

const known = (value: unknown) => ({
  state: 'known' as const,
  value,
  basis: 'user_confirmed' as const,
});

void test(
  'launch workspace: two workstreams, manual authoring and persisted readback',
  { skip: enabled ? false : 'disposable database not requested' },
  async () => {
    const runtimeUrl = resetDatabase();
    const { publicKey, privateKey } = await generateKeyPair('RS256', {
      extractable: true,
    });
    const published = {
      ...(await exportJWK(publicKey)),
      alg: 'RS256',
      use: 'sig',
      kid: 'launch-test',
    };
    const jwks = createServer((_request, response) => {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ keys: [published] }));
    });
    await new Promise<void>((resolve) => {
      jwks.listen(0, '127.0.0.1', resolve);
    });
    const startApi = async () => {
      const app = await createApp(
        loadConfig({
          NODE_ENV: 'test',
          HOST: '127.0.0.1',
          PORT: '3000',
          LOG_LEVEL: 'error',
          DATABASE_URL: runtimeUrl,
          DATABASE_NAME: DATABASE,
          DB_POOL_MAX: '4',
          OIDC_ISSUER: ISSUER,
          OIDC_AUDIENCE: AUDIENCE,
          OIDC_JWKS_URI: `http://127.0.0.1:${(jwks.address() as AddressInfo).port}/jwks`,
        }),
      );
      await app.listen({ host: '127.0.0.1', port: 0 });
      const { port } = app.server.address() as AddressInfo;
      return { app, baseUrl: `http://127.0.0.1:${port}` };
    };
    let api = await startApi();
    let staffCredential = '';
    const signIn = async (subject: string, organization = ORGANIZATION) => {
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl: api.baseUrl,
        accessToken: credentials.accessToken,
      });
      const idToken = await new SignJWT({ sub: subject })
        .setProtectedHeader({ alg: 'RS256', kid: 'launch-test' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);
      const created = await client.POST('/api/v1/auth/sessions', {
        body: { idToken },
      });
      assert.equal(created.response.status, 201, subject);
      const credential: unknown = created.data?.['credential'];
      assert.ok(typeof credential === 'string');
      credentials.replace(credential);
      if (subject === 'staff-a') staffCredential = credential;
      client.use({
        onRequest({ request }) {
          request.headers.set('X-Becomuna-Organization', organization);
        },
      });
      return client;
    };

    try {
      const staff = await signIn('staff-a');
      const created = await staff.POST(launches, {
        params: { path: scope },
        body: { idempotencyKey: 'workspace-launch-1' },
      });
      assert.equal(created.response.status, 200);
      const launchId = created.data?.id;
      assert.ok(launchId);
      const path = { ...scope, launchId };
      const website = { ...path, workstream: 'website_brand' as const };
      const programs = { ...path, workstream: 'programs_curriculum' as const };
      const read = async (target: typeof website | typeof programs) => {
        const result = await staff.GET(stream, { params: { path: target } });
        assert.equal(result.response.status, 200);
        assert.ok(result.data);
        return result.data;
      };
      const revise = (
        target: typeof website | typeof programs,
        key: string,
        expectedRevision: number,
        set: Record<string, object>,
        clear: string[] = [],
      ) =>
        staff.POST(`${stream}/brief-revisions`, {
          params: { path: target },
          body: {
            changes: { set: set as Record<string, never>, clear },
            expectedRevision,
            idempotencyKey: key,
          },
        });
      const move = (
        target: typeof website | typeof programs,
        expectedRevision: number,
        state: 'in_progress' | 'blocked' | 'ready_for_review' | 'approved',
        blocker?: string,
      ) =>
        staff.POST(`${stream}/transitions`, {
          params: { path: target },
          body: { state, expectedRevision, ...(blocker ? { blocker } : {}) },
        });

      // Opening is repeatable and creates eleven stable workstreams.
      const before = await staff.GET(`${launch}/workspace`, {
        params: { path },
      });
      assert.equal(before.data?.opened, false);
      const opened = await staff.POST(`${launch}/workspace`, {
        params: { path },
      });
      const reopened = await staff.POST(`${launch}/workspace`, {
        params: { path },
      });
      assert.equal(opened.data?.workstreams.length, 11);
      assert.deepEqual(reopened.data, opened.data);
      assert.equal(opened.data?.readiness.generate.ready, false);
      assert.ok(
        opened.data?.readiness.published.blockers.includes(
          'website_not_published',
        ),
      );

      // Same-tenant staff without authority, another tenant, and a guessed
      // launch beneath the caller's own organization are all denied.
      const teacher = await signIn('teacher-a');
      const outsider = await signIn('outsider', OTHER_ORGANIZATION);
      for (const [client, target] of [
        [teacher, path],
        [outsider, path],
        [
          outsider,
          {
            organizationId: OTHER_ORGANIZATION,
            operationId: 'f1000000-0000-4000-8000-000000000007',
            siteId: 'f1000000-0000-4000-8000-000000000005',
            launchId,
          },
        ],
      ] as const) {
        const reading = await client.GET(`${launch}/workspace`, {
          params: { path: target },
        });
        assert.ok([403, 404].includes(reading.response.status));
        const writing = await client.POST(`${launch}/inputs`, {
          params: { path: target },
          body: {
            kind: 'text',
            label: 'Intrusion',
            content: 'Should never persist',
            rightsBasis: 'unknown',
            idempotencyKey: 'denied-input-1',
          },
        });
        assert.ok([403, 404].includes(writing.response.status));
      }
      assert.equal(psql(DATABASE, 'SELECT count(*) FROM launch_inputs'), '0');

      // Raw conversational input is preserved exactly, including whitespace
      // and characters outside the basic plane.
      const raw =
        '  Harbor Institute 🎓 serves working adults.\r\n\tEvenings only. ';
      const inputBody = {
        workstream: 'website_brand' as const,
        kind: 'text' as const,
        label: 'Founder conversation',
        content: raw,
        rightsBasis: 'owned' as const,
        idempotencyKey: 'conversation-1',
      };
      const note = await staff.POST(`${launch}/inputs`, {
        params: { path },
        body: inputBody,
      });
      assert.equal(note.response.status, 200);
      assert.equal(note.data?.content, raw);
      const inputId = note.data?.id;
      assert.ok(inputId);
      const repeated = await staff.POST(`${launch}/inputs`, {
        params: { path },
        body: inputBody,
      });
      assert.deepEqual(repeated.data, note.data);
      const altered = await staff.POST(`${launch}/inputs`, {
        params: { path },
        body: { ...inputBody, content: `${raw}!` },
      });
      assert.equal(altered.response.status, 409);
      const flyer = await staff.POST(`${launch}/inputs`, {
        params: { path },
        body: {
          kind: 'document',
          label: 'Flyer',
          documentVersionId: DOCUMENT_VERSION,
          rightsBasis: 'owned',
          idempotencyKey: 'flyer-input-1',
        },
      });
      assert.equal(flyer.data?.digest, 'a'.repeat(64));
      const credentialUrl = await staff.POST(`${launch}/inputs`, {
        params: { path },
        body: {
          kind: 'url',
          label: 'Old website',
          sourceUri: 'https://user:secret@example.org/',
          rightsBasis: 'public_reference',
          idempotencyKey: 'website-url-1',
        },
      });
      assert.equal(credentialUrl.response.status, 400);
      assert.ok(credentialUrl.error?.details?.fields?.['sourceUri']);

      for (const observedAt of [
        '0000-01-01T00:00:00Z',
        '0001-01-01T00:00:00+01:00',
      ]) {
        const invalidDate = await staff.POST(`${launch}/inputs`, {
          params: { path },
          body: {
            ...inputBody,
            observedAt,
            idempotencyKey: 'invalid-date-1',
          },
        });
        assert.equal(invalidDate.response.status, 400);
        assert.ok(invalidDate.error?.details?.fields?.['observedAt']);
      }
      assert.equal(psql(DATABASE, 'SELECT count(*) FROM launch_inputs'), '2');

      // Website & Brand: partial brief with exact evidence and an unknown.
      const first = await revise(website, 'website-edit-1', 0, {
        'institution.name': {
          state: 'known',
          value: 'Harbor Institute',
          basis: 'source',
          evidence: [{ inputId, start: 2, end: 18 }],
        },
        'audience.primary': { state: 'unknown', note: 'Confirm age range' },
      });
      assert.equal(first.response.status, 200);
      assert.equal(first.data?.revision, 1);
      assert.deepEqual(first.data?.generation.unresolved, ['audience.primary']);
      assert.equal(
        (
          await revise(website, 'website-bad-type', 1, {
            'brand.primaryColor': known('red'),
          })
        ).response.status,
        400,
      );
      const foreign = await revise(website, 'website-bad-path', 1, {
        'program.title': known('Bookkeeping'),
      });
      assert.equal(foreign.response.status, 400);
      assert.ok(foreign.error?.details?.fields?.['program.title']);

      // Programs & Curriculum progresses without disturbing Website & Brand.
      const websiteBefore = await read(website);
      const programEdit = await revise(programs, 'program-edit-1', 0, {
        'program.title': {
          state: 'conflicted',
          alternatives: [
            { value: 'Bookkeeping' },
            { value: 'Accounting', evidence: [{ inputId }] },
          ],
        },
        'program.audience': known('Working adults'),
      });
      assert.equal(programEdit.data?.state, 'in_progress');
      assert.deepEqual(await read(website), websiteBefore);
      assert.equal(
        (await move(programs, 1, 'ready_for_review')).response.status,
        422,
      );

      // Concurrent edits from one head: exactly one wins, none is lost.
      const race = await Promise.all([
        revise(website, 'race-edit-a', 1, {
          'hero.headline': known('Learn at night'),
        }),
        revise(website, 'race-edit-b', 1, {
          'hero.headline': known('Night school'),
        }),
      ]);
      assert.deepEqual(
        race.map((item) => item.response.status).sort(),
        [200, 409],
      );
      const replay = await revise(website, 'website-edit-1', 0, {
        'institution.name': {
          state: 'known',
          value: 'Harbor Institute',
          basis: 'source',
          evidence: [{ inputId, start: 2, end: 18 }],
        },
        'audience.primary': { state: 'unknown', note: 'Confirm age range' },
      });
      assert.equal(replay.response.status, 200);
      assert.equal(replay.data?.briefRevision, 2);
      const reused = await revise(website, 'website-edit-1', 2, {
        'hero.summary': known('Different payload'),
      });
      assert.equal(reused.response.status, 409);

      // Approved choices survive targeted edits until reconsidered.
      const completed = await revise(website, 'website-edit-2', 2, {
        'audience.primary': known('Working adults'),
        'about.summary': known('An evening institute for working adults.'),
        'contact.callToAction': known('Request information'),
        'brand.primaryColor': known('#1a2b3c'),
      });
      assert.deepEqual(completed.data?.generation.missing, []);
      const decide = (
        target: typeof website | typeof programs,
        key: string,
        expectedRevision: number,
        paths: string[],
      ) =>
        staff.POST(`${stream}/decisions`, {
          params: { path: target },
          body: { paths, expectedRevision, idempotencyKey: key },
        });
      for (const invalidPath of ['program.title', 'constructor', 'bad\0path']) {
        const invalid = await decide(website, 'invalid-path-1', 3, [
          invalidPath,
        ]);
        assert.equal(invalid.response.status, 400);
        assert.ok(invalid.error?.details?.fields?.['paths']);
      }
      assert.equal((await read(website)).revision, 3);
      const decided = await decide(website, 'approve-1', 3, [
        'institution.name',
        'hero.headline',
      ]);
      assert.deepEqual(decided.data?.decidedPaths, [
        'hero.headline',
        'institution.name',
      ]);
      assert.equal(
        (
          await decide(website, 'approve-1', 3, [
            'institution.name',
            'hero.headline',
          ])
        ).data?.revision,
        4,
      );
      assert.equal(
        (await decide(website, 'approve-1', 4, ['hero.headline'])).response
          .status,
        409,
      );
      const protectedEdit = await revise(website, 'website-edit-3', 4, {
        'hero.headline': known('Overwritten'),
        'hero.summary': known('Classes after work.'),
      });
      assert.equal(protectedEdit.response.status, 409);
      assert.equal(protectedEdit.error?.code, 'decision_protected');
      assert.deepEqual(
        Object.keys(protectedEdit.error?.details?.fields ?? {}),
        ['hero.headline'],
      );
      const targeted = await revise(website, 'website-edit-4', 4, {
        'hero.summary': known('Classes after work.'),
      });
      assert.equal(targeted.data?.revision, 5);

      // A proposal changes nothing until a person applies it.
      const propose = (key: string, value: string) =>
        staff.POST(`${stream}/proposals`, {
          params: { path: website },
          body: {
            changes: {
              set: { 'community.story': known(value) as never },
              clear: [],
            },
            baseBriefRevision: 4,
            idempotencyKey: key,
          },
        });
      const proposal = await propose(
        'proposal-1',
        'Neighbors teaching neighbors.',
      );
      const stale = await propose('proposal-2', 'Another story.');
      assert.equal(proposal.data?.origin, 'person');
      assert.equal((await read(website)).briefRevision, 4);
      const settle = (
        proposalId: string,
        expectedRevision: number,
        decision: 'applied' | 'rejected',
      ) =>
        staff.POST(`${stream}/proposals/{proposalId}/decision`, {
          params: { path: { ...website, proposalId } },
          body: { decision, expectedRevision },
        });
      const applied = await settle(proposal.data.id, 5, 'applied');
      assert.equal(applied.data?.appliedBriefRevision, 5);
      assert.deepEqual(
        (await settle(proposal.data.id, 5, 'applied')).data,
        applied.data,
      );
      assert.ok(stale.data);
      assert.equal(
        (await settle(stale.data.id, 6, 'applied')).response.status,
        409,
      );
      assert.equal(
        (await settle(stale.data.id, 6, 'rejected')).data?.state,
        'rejected',
      );

      // Reconsideration is explicit and reopens only the named choice.
      const decisions = await staff.GET(`${stream}/decisions`, {
        params: { path: website },
      });
      const headline = decisions.data?.items.find(
        (item) => item.path === 'hero.headline',
      );
      assert.ok(headline);
      const reconsidered = await staff.POST(
        `${stream}/decisions/{decisionId}/reconsideration`,
        {
          params: { path: { ...website, decisionId: headline.id } },
          body: { reason: 'Test a clearer headline', expectedRevision: 6 },
        },
      );
      assert.deepEqual(reconsidered.data?.decidedPaths, ['institution.name']);
      assert.equal(
        (
          await revise(website, 'website-edit-5', 7, {
            'hero.headline': known('Learn after work'),
          })
        ).data?.revision,
        8,
      );

      // Review gates: approval needs every required choice decided.
      assert.equal(
        (await move(website, 8, 'ready_for_review')).data?.revision,
        9,
      );
      const early = await move(website, 9, 'approved');
      assert.equal(early.response.status, 422);
      assert.equal(early.error?.code, 'brief_incomplete');
      await decide(website, 'approve-2', 9, [
        'hero.headline',
        'audience.primary',
        'about.summary',
        'contact.callToAction',
        'brand.primaryColor',
      ]);
      const approved = await move(website, 10, 'approved');
      assert.equal(approved.data?.state, 'approved');
      assert.equal(approved.data?.generation.ready, true);
      const linked = await staff.POST(`${stream}/outputs`, {
        params: { path: website },
        body: {
          kind: 'document_version',
          outputId: DOCUMENT_VERSION,
          briefRevision: approved.data.briefRevision,
          idempotencyKey: 'output-1',
        },
      });
      assert.equal(linked.response.status, 200);

      // The second workstream completes the same journey on the same contract.
      const programReady = await revise(programs, 'program-edit-2', 1, {
        'program.title': known('Bookkeeping'),
        'program.purpose': known('Prepare adults for bookkeeping roles.'),
        'program.outcomes': known(['Reconcile accounts', 'Prepare a ledger']),
        'program.format': known('hybrid'),
        'courses.outline': known(['Foundations', 'Payroll']),
        'assessment.approach': known('Practical ledger assignments.'),
      });
      assert.deepEqual(programReady.data?.generation.missing, []);
      await decide(programs, 'approve-programs', 2, [
        ...(programReady.data?.generation.undecided ?? []),
      ]);
      await move(programs, 3, 'ready_for_review');
      assert.equal(
        (await move(programs, 4, 'approved')).data?.state,
        'approved',
      );

      // Private approval is not publication or permission to operate.
      const overview = await staff.GET(`${launch}/workspace`, {
        params: { path },
      });
      assert.equal(overview.data?.launchState, created.data?.state);
      assert.equal(overview.data?.readiness.published.ready, false);
      assert.equal(overview.data?.readiness.operate.ready, false);
      assert.equal(
        psql(DATABASE, 'SELECT count(*) FROM website_publications'),
        '0',
      );
      assert.equal(
        overview.data?.workstreams.find(
          (item) => item.key === 'faculty_staffing',
        )?.state,
        'not_started',
      );

      // A fresh process reads back the same state and full history.
      const websiteSaved = await read(website);
      const programsSaved = await read(programs);
      assert.deepEqual(websiteSaved.fields['institution.name'], {
        state: 'known',
        value: 'Harbor Institute',
        basis: 'source',
        evidence: [{ inputId, start: 2, end: 18 }],
      });
      assert.deepEqual(
        websiteSaved.fields['hero.headline'],
        known('Learn after work'),
      );
      assert.deepEqual(
        websiteSaved.fields['community.story'],
        known('Neighbors teaching neighbors.'),
      );
      assert.deepEqual(
        programsSaved.fields['program.outcomes'],
        known(['Reconcile accounts', 'Prepare a ledger']),
      );
      await api.app.close();
      api = await startApi();
      let resumed = await signIn('staff-a');
      for (const [target, saved] of [
        [website, websiteSaved],
        [programs, programsSaved],
      ] as const) {
        const again = await resumed.GET(stream, { params: { path: target } });
        assert.deepEqual(again.data, saved);
      }
      const originalInput = await resumed.GET(`${launch}/inputs/{inputId}`, {
        params: { path: { ...path, inputId } },
      });
      assert.equal(originalInput.response.status, 200);
      assert.equal(originalInput.data?.content, raw);
      assert.equal(originalInput.data?.digest, note.data?.digest);
      const history: number[] = [];
      let cursor: string | null | undefined;
      do {
        const page: {
          data?: { items: { revision: number }[]; nextCursor: string | null };
        } = await resumed.GET(`${stream}/brief-revisions`, {
          params: {
            path: website,
            query: { limit: 2, ...(cursor ? { cursor } : {}) },
          },
        });
        assert.ok(page.data);
        history.push(...page.data.items.map((item) => item.revision));
        cursor = page.data.nextCursor;
      } while (cursor);
      assert.deepEqual(history, [6, 5, 4, 3, 2, 1]);
      const original = await resumed.GET(
        `${stream}/brief-revisions/{revision}`,
        { params: { path: { ...website, revision: 1 } } },
      );
      assert.deepEqual(original.data?.fields['audience.primary'], {
        state: 'unknown',
        note: 'Confirm age range',
      });

      // Independent assistant-proposal fixture: validate actual retained input,
      // use the restricted Foundation command, apply through SDK, restart.
      // No provider call or durable generation run is represented by this test.
      const outreach = { ...path, workstream: 'outreach_recruitment' as const };
      const sourceText = 'Evening classes for working adults';
      const outreachSource = await resumed.POST(`${launch}/inputs`, {
        params: { path },
        body: {
          workstream: outreach.workstream,
          kind: 'text',
          label: 'Outreach fixture',
          content: sourceText,
          rightsBasis: 'owned',
          idempotencyKey: 'outreach-fixture-source',
        },
      });
      assert.equal(outreachSource.response.status, 200);
      assert.ok(outreachSource.data?.id);
      const sourceId = outreachSource.data.id;
      const application = createDatabase({
        connectionString: runtimeUrl,
        databaseName: DATABASE,
        runtimeRole: 'becomuna_api_runtime',
        appRole: 'becomuna_app',
        poolMax: 2,
      });
      const assistantId = 'f5100000-0000-4000-8000-000000000010';
      try {
        const projection = await resolvePrivateLaunchSource(
          application,
          staffCredential,
          outreach,
          {
            expectedBriefRevision: 0,
            intent: 'Identify the intended outreach message.',
            selection: { inputId: sourceId, start: 0, end: sourceText.length },
          },
        );
        const task = prepareLaunchIntelligenceTask(projection.context);
        const validated = validateLaunchIntelligenceOutput(
          task,
          JSON.stringify({
            schema: 'launch-intelligence-proposal/v1',
            taskDigest: task.taskDigest,
            changes: {
              set: {
                'message.core': {
                  state: 'known',
                  basis: 'source',
                  value: sourceText,
                  evidence: [
                    { inputId: sourceId, start: 0, end: sourceText.length },
                  ],
                },
              },
              clear: [],
            },
            findings: [],
          }),
        );
        assert.equal(validated.kind, 'proposal');
        if (validated.kind !== 'proposal') throw new Error('Proposal required');
        const submitFixture = () =>
          withSessionPrincipal(
            application,
            staffCredential,
            false,
            (sql, principal) =>
              submitProposal(
                sql,
                {
                  ...outreach,
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                },
                outreach.workstream,
                {
                  id: assistantId,
                  baseBriefRevision: 0,
                  origin: 'assistant',
                  changes: validated.changes,
                  findings: validated.findings,
                  generator: {
                    provider: 'fixture',
                    model: 'deterministic',
                    task: 'launch.proposal/v1',
                    inputDigest: task.taskDigest,
                  },
                },
              ),
            ORGANIZATION,
          );
        await submitFixture();
        await submitFixture();
        const before = await resumed.GET(stream, {
          params: { path: outreach },
        });
        assert.equal(before.data?.briefRevision, 0);
        const proposals = await resumed.GET(`${stream}/proposals`, {
          params: { path: outreach },
        });
        assert.equal(proposals.data?.items.length, 1);
        assert.equal(proposals.data.items[0]?.origin, 'assistant');
        assert.deepEqual(proposals.data.items[0]?.changes, validated.changes);
        const accepted = await resumed.POST(
          `${stream}/proposals/{proposalId}/decision`,
          {
            params: { path: { ...outreach, proposalId: assistantId } },
            body: { decision: 'applied', expectedRevision: 0 },
          },
        );
        assert.equal(accepted.response.status, 200);
        assert.equal(accepted.data?.appliedBriefRevision, 1);
        await submitFixture();
        await api.app.close();
        api = await startApi();
        resumed = await signIn('staff-a');
        const saved = await resumed.GET(stream, { params: { path: outreach } });
        assert.deepEqual(
          saved.data?.fields['message.core'],
          validated.changes.set['message.core'],
        );
        const proposalsAfter = await resumed.GET(`${stream}/proposals`, {
          params: { path: outreach },
        });
        assert.equal(proposalsAfter.data?.items.length, 1);
        assert.equal(proposalsAfter.data.items[0]?.state, 'applied');
        assert.equal(
          psql(DATABASE, 'SELECT count(*) FROM website_publications'),
          '0',
        );
      } finally {
        await application.close();
      }

      // Redaction removes the words and keeps the lineage.
      const redacted = await resumed.POST(
        `${launch}/inputs/{inputId}/redaction`,
        {
          params: { path: { ...path, inputId } },
          body: { reason: 'Deletion request' },
        },
      );
      assert.equal(redacted.data?.label, 'Redacted source');
      assert.equal(redacted.data?.content, null);
      assert.equal(redacted.data?.sourceUri, null);
      assert.equal(redacted.data?.digest, note.data?.digest);
      assert.ok(redacted.data?.redactedAt);
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM audit_events WHERE details::text ~ '(Harbor|working adults|Deletion request)'`,
        ),
        '0',
      );

      // The API's own role has no path around the commands.
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM pg_tables WHERE tablename LIKE 'launch\\_%'
             AND tablename<>'launch_workflows'
             AND (has_table_privilege('becomuna_api_runtime',quote_ident(tablename),'SELECT,INSERT,UPDATE,DELETE')
               OR has_table_privilege('becomuna_app',quote_ident(tablename),'SELECT,INSERT,UPDATE,DELETE'))`,
        ),
        '0',
      );

      // Revoking authority takes effect on the next request.
      psql(
        DATABASE,
        `UPDATE role_assignments SET revoked_at=now() WHERE person_id='${STAFF}' AND revoked_at IS NULL`,
      );
      const revoked = await resumed.GET(`${launch}/workspace`, {
        params: { path },
      });
      assert.ok([403, 404].includes(revoked.response.status));
    } finally {
      await api.app.close();
      await new Promise<void>((resolve) => {
        jwks.close(() => resolve());
      });
    }
  },
);
