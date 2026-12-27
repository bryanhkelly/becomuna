import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import {
  becomunaError,
  createBecomunaClient,
  credentialStore,
  prepareSurveySubmission,
  projectQuestionnaire,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createDatabase } from '../../src/foundation/database.js';
import { createCampaignDispatchRepository } from '../../src/modules/communications/dispatch-repository.js';
import {
  assembleNotificationDigests,
  createNotificationDigestRepository,
} from '../../src/modules/communications/notification-dispatch-repository.js';
import { dispatchCampaignEmails } from '../../src/modules/communications/dispatch-worker.js';
import type {
  EmailMessage,
  EmailProvider,
} from '../../src/modules/communications/email-provider.js';
import { runDispatchPass } from '../../src/modules/communications/dispatch-pass.js';
import { createGuestInvitationDispatchRepository } from '../../src/modules/communications/guest-invitation-dispatch.js';

const DATABASE = 'becomuna_test_ws07_http';
const ISSUER = 'https://identity.test.becomuna.local';
const AUDIENCE = 'becomuna-api';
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

const seeded = (suffix: string) => `f1000000-0000-4000-8000-${suffix}`;
const ws07 = (n: number) =>
  `f7000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

/** Harbor personas from api_foundation_seed.sql plus WS-07 provisioned rows. */
const IDS = {
  organization: seeded('000000000001'),
  otherOrganization: seeded('000000000002'),
  organizationScope: seeded('0000000000e1'),
  learner: seeded('000000000020'),
  teacher: seeded('000000000021'),
  secondLearner: seeded('000000000023'),
  staff: seeded('000000000026'),
  outsider: seeded('000000000027'),
  verifiedSender: ws07(0x01),
  unverifiedSender: ws07(0x02),
  learnerContact: ws07(0x03),
  secondLearnerContact: ws07(0x04),
  learnerPreference: ws07(0x05),
  secondLearnerPreference: ws07(0x06),
  marketingScope: ws07(0x07),
  learnerMarketingConsent: ws07(0x08),
  secondLearnerMarketingConsent: ws07(0x09),
  surveyScope: ws07(0x0a),
  learnerSurveyConsent: ws07(0x0b),
  suppression: ws07(0x0c),
} as const;

const LEARNER_EMAIL = 'ada.learner@harbor.example.test';
const SECOND_LEARNER_EMAIL = 'milo.learner@harbor.example.test';
const DIGEST_EMAIL = 'teacher.digest@harbor.example.test';

const forbiddenDatabases = new Set([
  'becomuna_v1',
  'becomuna_dev',
  'becomuna_integration',
]);

function assertDisposable(name: string): void {
  if (forbiddenDatabases.has(name) || !name.startsWith('becomuna_test_')) {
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
  if (
    adminUrl &&
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname) &&
    !suppliedRuntimeUrl
  ) {
    throw new Error('Remote verification requires an existing runtime URL.');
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
  const runtimeSql = suppliedRuntimeUrl
    ? `GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime;`
    : `DO $$ BEGIN
         CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${PASSWORD}'
           NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
       EXCEPTION WHEN duplicate_object THEN
         ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
       END $$;
       GRANT becomuna_app TO becomuna_api_runtime;
       GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime;`;
  psql(DATABASE, runtimeSql);
  psql(
    DATABASE,
    '',
    fileURLToPath(
      new URL(
        '../../../../packages/database/schema/fixtures/api_foundation_seed.sql',
        import.meta.url,
      ),
    ),
  );
}

/**
 * Provisioned identity, consent and sender records. Provider verification and
 * consent capture have no HTTP route at this revision, so they are fixtures,
 * never invented transport receipts.
 */
function provisionCommunicationRecords(): void {
  psql(
    DATABASE,
    `INSERT INTO sender_identities(id,organization_id,channel,address,verified_at)
       VALUES
         ('${IDS.verifiedSender}','${IDS.organization}','email',
          'hello@harbor.example.test',now()),
         ('${IDS.unverifiedSender}','${IDS.organization}','email',
          'pending@harbor.example.test',NULL);
     INSERT INTO person_contacts(id,person_id,kind,value,verified_at)
       VALUES
         ('${IDS.learnerContact}','${IDS.learner}','email',
          '${LEARNER_EMAIL}',now()),
         ('${IDS.secondLearnerContact}','${IDS.secondLearner}','email',
          '${SECOND_LEARNER_EMAIL}',now());
     INSERT INTO communication_preferences(id,person_id,channel,purpose,state)
       VALUES
         ('${IDS.learnerPreference}','${IDS.learner}','email','marketing','opted_in'),
         ('${IDS.secondLearnerPreference}','${IDS.secondLearner}','email',
          'marketing','opted_in');
     INSERT INTO consent_scopes(id,controller_id,purpose,policy_version)
       VALUES
         ('${IDS.marketingScope}','${IDS.organization}','marketing','2026-ws07'),
         ('${IDS.surveyScope}','${IDS.organization}','survey','2026-ws07');
     INSERT INTO consents(
       id,subject_id,actor_id,purpose,policy_revision,decision,recorded_at,
       is_current,consent_scope_id
     ) VALUES
       ('${IDS.learnerMarketingConsent}','${IDS.learner}','${IDS.learner}',
        'marketing','2026-ws07','granted',now() - interval '1 minute',true,
        '${IDS.marketingScope}'),
       ('${IDS.secondLearnerMarketingConsent}','${IDS.secondLearner}',
        '${IDS.secondLearner}','marketing','2026-ws07','granted',
        now() - interval '1 minute',true,'${IDS.marketingScope}'),
       ('${IDS.learnerSurveyConsent}','${IDS.learner}','${IDS.learner}',
        'survey','2026-ws07','granted',now() - interval '1 minute',true,
        '${IDS.surveyScope}');`,
  );
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind a TCP port.');
  }
  return address.port;
}

function text(
  row: { [key: string]: unknown } | undefined,
  key: string,
): string {
  const result = row?.[key];
  if (typeof result !== 'string' && typeof result !== 'number') {
    throw new Error(`Missing ${key} on ${JSON.stringify(row)}`);
  }
  return String(result);
}

function scalar(sql: string): string {
  return psql(DATABASE, sql).trim();
}

if (
  process.env['CI'] === 'true' &&
  process.env['BECOMUNA_DISPOSABLE'] !== '1'
) {
  throw new Error('CI must run the disposable API integration suite.');
}

void test(
  'API-E2E-07 WS07 campaign, CRM and survey journeys with SQL readback',
  {
    skip:
      process.env['BECOMUNA_DISPOSABLE'] === '1'
        ? false
        : 'disposable database not requested',
  },
  async () => {
    resetDatabase();
    provisionCommunicationRecords();

    const { publicKey, privateKey } = await generateKeyPair('RS256', {
      extractable: true,
    });
    const jwk = await exportJWK(publicKey);
    const published: JWK = {
      ...jwk,
      alg: 'RS256',
      use: 'sig',
      kid: 'ws07-test',
    };
    const jwks = createServer((request, response) => {
      if (request.url === '/jwks') {
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ keys: [published] }));
        return;
      }
      response.statusCode = 404;
      response.end();
    });
    const jwksPort = await listen(jwks);
    const app = await createApp(
      loadConfig({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: '3000',
        LOG_LEVEL: 'error',
        DATABASE_URL: runtimeUrl,
        DATABASE_NAME: DATABASE,
        DB_POOL_MAX: '3',
        OIDC_ISSUER: ISSUER,
        OIDC_AUDIENCE: AUDIENCE,
        OIDC_JWKS_URI: `http://127.0.0.1:${jwksPort}/jwks`,
      }),
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
    const bound = app.server.address();
    if (!bound || typeof bound === 'string') {
      throw new Error('API did not bind a TCP port.');
    }
    const credentials = credentialStore();
    const client = createBecomunaClient({
      baseUrl: `http://127.0.0.1:${bound.port}`,
      accessToken: credentials.accessToken,
    });
    const harbor = { 'X-Becomuna-Organization': IDS.organization };
    const organizationPath = { organizationId: IDS.organization };
    const sign = (subject: string) =>
      new SignJWT({ sub: subject })
        .setProtectedHeader({ alg: 'RS256', kid: 'ws07-test' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);
    const signIn = async (subject: string) => {
      const created = await client.POST('/api/v1/auth/sessions', {
        body: { idToken: await sign(subject) },
      });
      assert.equal(created.response.status, 201, subject);
      credentials.replace(text(created.data, 'credential'));
      return created.data;
    };

    try {
      // Authority: only Harbor organization staff may use these commands.
      await signIn('teacher-a');
      const campaignsBeforeDenial = scalar('SELECT count(*) FROM campaigns');
      const deniedCampaign = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: {
            id: ws07(0x100),
            senderId: IDS.verifiedSender,
            title: 'Denied teacher campaign',
          },
        },
      );
      assert.ok([403, 404].includes(deniedCampaign.response.status));
      assert.equal(
        scalar('SELECT count(*) FROM campaigns'),
        campaignsBeforeDenial,
      );

      await signIn('outsider');
      const crossTenantList = await client.GET(
        '/api/v1/organizations/{organizationId}/prospects',
        {
          params: { path: organizationPath },
          headers: harbor,
        },
      );
      assert.ok([403, 404].includes(crossTenantList.response.status));

      const staffSession = await signIn('staff-a');
      assert.equal(staffSession?.personId, IDS.staff);

      // Reporting: explicitly scoped synthetic permission, never a global
      // production grant. Exercise the actual migrated API and generated SDK.
      const reportingPath =
        '/api/v1/organizations/{organizationId}/reporting/executive-scorecard';
      const reportingQuery = {
        start: '2025-02-01',
        end: '2025-02-02',
        currency: 'USD',
      };
      psql(
        DATABASE,
        `SELECT becomuna_auth.ensure_role_permission(role_id,'reporting_read_status')
         FROM role_assignments
         WHERE person_id='${IDS.staff}' AND scope_id='${IDS.organizationScope}'
           AND id='${seeded('0000000000ec')}'`,
      );
      const scorecard = await client.GET(reportingPath, {
        params: { path: organizationPath, query: reportingQuery },
        headers: harbor,
      });
      assert.equal(scorecard.response.status, 200);
      assert.equal(scorecard.data?.items.length, 9);
      assert.deepEqual(
        scorecard.data?.items.map((item) => item.metricCode),
        [
          'attendance_present_or_late_rate',
          'attested_attendance',
          'class_enrollment_records',
          'completion_decisions',
          'funding_reconciled_receipts',
          'sessions_ended',
          'sites_created_still_active',
          'unique_enrolled_learners',
          'verified_minutes',
        ],
      );
      assert.ok(
        scorecard.data?.items.every(
          (item) => item.state === 'not_captured' && item.value === null,
        ),
      );
      assert.equal(scalar('SELECT count(*) FROM metric_observations'), '0');
      await signIn('outsider');
      const deniedScorecard = await client.GET(reportingPath, {
        params: { path: organizationPath, query: reportingQuery },
        headers: harbor,
      });
      assert.ok([403, 404].includes(deniedScorecard.response.status));
      await signIn('staff-a');

      // CRM: consented prospects, list and membership.
      const unconsented = await client.POST(
        '/api/v1/organizations/{organizationId}/prospects',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: {
            id: ws07(0x200),
            personId: IDS.teacher,
            contactKind: 'email',
            contactValue: 'grace.teacher@harbor.example.test',
          },
        },
      );
      assert.equal(unconsented.response.status, 422);
      assert.equal(
        scalar(`SELECT count(*) FROM prospects WHERE id='${ws07(0x200)}'`),
        '0',
      );

      const prospectBody = {
        id: ws07(0x201),
        personId: IDS.learner,
        contactKind: 'email',
        contactValue: LEARNER_EMAIL,
      } as const;
      const prospect = await client.POST(
        '/api/v1/organizations/{organizationId}/prospects',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: prospectBody,
        },
      );
      assert.equal(
        prospect.response.status,
        201,
        JSON.stringify(prospect.error),
      );
      assert.equal(text(prospect.data, 'prospectId'), prospectBody.id);
      assert.equal(text(prospect.data, 'status'), 'new');
      const prospectReplay = await client.POST(
        '/api/v1/organizations/{organizationId}/prospects',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: prospectBody,
        },
      );
      assert.equal(prospectReplay.response.status, 201);
      const secondProspectBody = {
        id: ws07(0x202),
        personId: IDS.secondLearner,
        contactKind: 'email',
        contactValue: SECOND_LEARNER_EMAIL,
      } as const;
      const secondProspect = await client.POST(
        '/api/v1/organizations/{organizationId}/prospects',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: secondProspectBody,
        },
      );
      assert.equal(secondProspect.response.status, 201);
      const conflictingProspect = await client.POST(
        '/api/v1/organizations/{organizationId}/prospects',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: { ...prospectBody, id: ws07(0x203) },
        },
      );
      assert.equal(conflictingProspect.response.status, 409);
      assert.equal(
        scalar(
          `SELECT count(*) FROM prospects
           WHERE owner_id='${IDS.organization}'`,
        ),
        '2',
      );

      const prospects = await client.GET(
        '/api/v1/organizations/{organizationId}/prospects',
        {
          params: { path: organizationPath, query: { limit: 10 } },
          headers: harbor,
        },
      );
      assert.equal(prospects.response.status, 200);
      assert.deepEqual(
        prospects.data?.items.map((item) => item.id).sort(),
        [prospectBody.id, secondProspectBody.id].sort(),
      );
      const listed = prospects.data?.items.find(
        (item) => item.id === prospectBody.id,
      );
      assert.equal(listed?.personId, IDS.learner);
      assert.equal(listed?.contactValue, LEARNER_EMAIL);
      assert.equal(
        scalar(
          `SELECT person_id || '|' || contact_kind || '|' || contact_value
           FROM prospects WHERE id='${prospectBody.id}'`,
        ),
        `${IDS.learner}|email|${LEARNER_EMAIL}`,
      );

      const listBody = { id: ws07(0x210), name: 'Harbor spring recruitment' };
      const list = await client.POST(
        '/api/v1/organizations/{organizationId}/recruitment-lists',
        { params: { path: organizationPath }, headers: harbor, body: listBody },
      );
      assert.equal(list.response.status, 201, JSON.stringify(list.error));
      assert.equal(text(list.data, 'listId'), listBody.id);
      const listReplay = await client.POST(
        '/api/v1/organizations/{organizationId}/recruitment-lists',
        { params: { path: organizationPath }, headers: harbor, body: listBody },
      );
      assert.equal(listReplay.response.status, 201);
      const renamedList = await client.POST(
        '/api/v1/organizations/{organizationId}/recruitment-lists',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: { id: listBody.id, name: 'Renamed list' },
        },
      );
      assert.equal(renamedList.response.status, 409);
      assert.equal(
        scalar(`SELECT name FROM campaign_lists WHERE id='${listBody.id}'`),
        listBody.name,
      );

      for (const [membership, prospectId] of [
        [ws07(0x220), prospectBody.id],
        [ws07(0x221), secondProspectBody.id],
      ] as const) {
        const member = await client.POST(
          '/api/v1/organizations/{organizationId}/recruitment-lists/{listId}/members',
          {
            params: { path: { ...organizationPath, listId: listBody.id } },
            headers: harbor,
            body: { id: membership, prospectId },
          },
        );
        assert.equal(member.response.status, 201, JSON.stringify(member.error));
        assert.equal(text(member.data, 'state'), 'member');
      }
      const memberReplay = await client.POST(
        '/api/v1/organizations/{organizationId}/recruitment-lists/{listId}/members',
        {
          params: { path: { ...organizationPath, listId: listBody.id } },
          headers: harbor,
          body: { id: ws07(0x220), prospectId: prospectBody.id },
        },
      );
      assert.equal(memberReplay.response.status, 201);
      assert.equal(
        scalar(
          `SELECT count(*) FROM campaign_list_members
           WHERE list_id='${listBody.id}'`,
        ),
        '2',
      );

      // Campaign: draft -> schedule -> cancel; prepare is rejected once cancelled.
      const unverifiedSenderDraft = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: {
            id: ws07(0x300),
            senderId: IDS.unverifiedSender,
            title: 'Unverified sender draft',
          },
        },
      );
      assert.ok([403, 404].includes(unverifiedSenderDraft.response.status));
      assert.equal(
        scalar(`SELECT count(*) FROM campaigns WHERE id='${ws07(0x300)}'`),
        '0',
      );

      const cancelledCampaignId = ws07(0x301);
      const draftBody = {
        id: cancelledCampaignId,
        senderId: IDS.verifiedSender,
        title: 'Harbor spring welcome',
      };
      const draft = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: draftBody,
        },
      );
      assert.equal(draft.response.status, 201, JSON.stringify(draft.error));
      assert.equal(text(draft.data, 'campaignId'), cancelledCampaignId);
      assert.equal(text(draft.data, 'state'), 'draft');
      const draftReplay = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: draftBody,
        },
      );
      assert.equal(draftReplay.response.status, 201);
      const retitled = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: { ...draftBody, title: 'Different title' },
        },
      );
      assert.equal(retitled.response.status, 409);
      assert.equal(
        scalar(
          `SELECT state || '|' || title || '|' || sender_id
           FROM campaigns WHERE id='${cancelledCampaignId}'`,
        ),
        `draft|${draftBody.title}|${IDS.verifiedSender}`,
      );

      const pastSchedule = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/schedule',
        {
          params: {
            path: { ...organizationPath, campaignId: cancelledCampaignId },
          },
          headers: harbor,
          body: {
            listId: listBody.id,
            scheduledAt: new Date(Date.now() - 60_000).toISOString(),
          },
        },
      );
      assert.equal(pastSchedule.response.status, 422);
      assert.equal(
        scalar(`SELECT state FROM campaigns WHERE id='${cancelledCampaignId}'`),
        'draft',
      );

      const futureSchedule = new Date(Date.now() + 3_600_000).toISOString();
      const scheduled = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/schedule',
        {
          params: {
            path: { ...organizationPath, campaignId: cancelledCampaignId },
          },
          headers: harbor,
          body: { listId: listBody.id, scheduledAt: futureSchedule },
        },
      );
      assert.equal(
        scheduled.response.status,
        200,
        JSON.stringify(scheduled.error),
      );
      assert.equal(text(scheduled.data, 'state'), 'scheduled');
      assert.equal(scheduled.data?.recipientCount, 2);
      assert.equal(
        scalar(`SELECT state FROM campaigns WHERE id='${cancelledCampaignId}'`),
        'scheduled',
      );
      assert.equal(
        scalar(
          `SELECT count(*) FROM campaign_recipients
           WHERE campaign_id='${cancelledCampaignId}'`,
        ),
        '2',
      );
      assert.equal(
        scalar(
          `SELECT count(*) FROM domain_events
           WHERE aggregate_type='campaign' AND aggregate_id='${cancelledCampaignId}'
             AND event_kind='campaign.scheduled'`,
        ),
        '1',
      );

      const scheduledDetail = await client.GET(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}',
        {
          params: {
            path: { ...organizationPath, campaignId: cancelledCampaignId },
          },
          headers: harbor,
        },
      );
      assert.equal(scheduledDetail.response.status, 200);
      assert.equal(text(scheduledDetail.data, 'state'), 'scheduled');
      assert.ok(scheduledDetail.data?.scheduledAt);

      const cancelled = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/cancellation',
        {
          params: {
            path: { ...organizationPath, campaignId: cancelledCampaignId },
          },
          headers: harbor,
        },
      );
      assert.equal(
        cancelled.response.status,
        200,
        JSON.stringify(cancelled.error),
      );
      assert.equal(text(cancelled.data, 'state'), 'cancelled');
      const cancelReplay = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/cancellation',
        {
          params: {
            path: { ...organizationPath, campaignId: cancelledCampaignId },
          },
          headers: harbor,
        },
      );
      assert.equal(cancelReplay.response.status, 200);
      assert.equal(
        scalar(`SELECT state FROM campaigns WHERE id='${cancelledCampaignId}'`),
        'cancelled',
      );
      assert.equal(
        scalar(
          `SELECT count(*) FROM domain_events
           WHERE aggregate_type='campaign' AND aggregate_id='${cancelledCampaignId}'
             AND event_kind='campaign.cancelled'`,
        ),
        '1',
      );

      const cancelledRecipient = scalar(
        `SELECT id FROM campaign_recipients
         WHERE campaign_id='${cancelledCampaignId}'
         ORDER BY normalized_destination LIMIT 1`,
      );
      const preparedAfterCancel = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/delivery-intents',
        {
          params: {
            path: { ...organizationPath, campaignId: cancelledCampaignId },
          },
          headers: harbor,
          body: { recipientId: cancelledRecipient, deliveryId: ws07(0x310) },
        },
      );
      assert.equal(preparedAfterCancel.response.status, 422);
      assert.equal(
        scalar(
          `SELECT count(*) FROM campaign_deliveries
           WHERE recipient_id='${cancelledRecipient}'`,
        ),
        '0',
      );
      const rescheduleCancelled = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/schedule',
        {
          params: {
            path: { ...organizationPath, campaignId: cancelledCampaignId },
          },
          headers: harbor,
          body: { listId: listBody.id, scheduledAt: futureSchedule },
        },
      );
      assert.equal(rescheduleCancelled.response.status, 422);

      // A second campaign becomes due and records delivery intents only.
      const dueCampaignId = ws07(0x302);
      const due = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: {
            id: dueCampaignId,
            senderId: IDS.verifiedSender,
            title: 'Harbor due campaign',
          },
        },
      );
      assert.equal(due.response.status, 201);
      const messagePath =
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/message' as const;
      const messageParams = {
        path: { ...organizationPath, campaignId: dueCampaignId },
      };
      const emptyMessage = await client.GET(messagePath, {
        params: messageParams,
        headers: harbor,
      });
      assert.equal(emptyMessage.response.status, 404);
      const draftMessage = {
        id: ws07(0x330),
        revision: 1,
        subject: 'Synthetic workshop',
        bodyText: 'First draft.',
      };
      const firstMessage = await client.POST(messagePath, {
        params: messageParams,
        headers: harbor,
        body: draftMessage,
      });
      assert.equal(firstMessage.response.status, 200);
      assert.equal(firstMessage.data?.publishedAt, null);
      const replayMessage = await client.POST(messagePath, {
        params: messageParams,
        headers: harbor,
        body: draftMessage,
      });
      assert.deepEqual(replayMessage.data, firstMessage.data);
      const changedMessage = await client.POST(messagePath, {
        params: messageParams,
        headers: harbor,
        body: { ...draftMessage, bodyText: 'Changed retry.' },
      });
      assert.equal(changedMessage.response.status, 409);
      const message = {
        id: ws07(0x331),
        revision: 2,
        subject: 'Synthetic workshop invitation',
        bodyText: 'Join our synthetic learning session.',
      };
      const nextMessage = await client.POST(messagePath, {
        params: messageParams,
        headers: harbor,
        body: message,
      });
      assert.equal(nextMessage.response.status, 200);
      assert.equal(nextMessage.data?.revision, 2);
      const staleMessage = await client.POST(messagePath, {
        params: messageParams,
        headers: harbor,
        body: { ...message, id: ws07(0x332) },
      });
      assert.equal(staleMessage.response.status, 409);
      const draftRead = await client.GET(messagePath, {
        params: messageParams,
        headers: harbor,
      });
      assert.deepEqual(draftRead.data, nextMessage.data);
      const notDueYet = new Date(Date.now() + 2_000).toISOString();
      const dueSchedule = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/schedule',
        {
          params: { path: { ...organizationPath, campaignId: dueCampaignId } },
          headers: harbor,
          body: { listId: listBody.id, scheduledAt: notDueYet },
        },
      );
      assert.equal(
        dueSchedule.response.status,
        200,
        JSON.stringify(dueSchedule.error),
      );
      assert.equal(dueSchedule.data?.recipientCount, 2);
      const recipients = new Map(
        scalar(
          `SELECT id || '|' || normalized_destination FROM campaign_recipients
           WHERE campaign_id='${dueCampaignId}'`,
        )
          .split('\n')
          .map((line) => {
            const [id, destination] = line.split('|');
            return [destination, id] as const;
          }),
      );
      const learnerRecipient = recipients.get(LEARNER_EMAIL);
      const secondRecipient = recipients.get(SECOND_LEARNER_EMAIL);
      assert.ok(learnerRecipient && secondRecipient);

      const early = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/delivery-intents',
        {
          params: { path: { ...organizationPath, campaignId: dueCampaignId } },
          headers: harbor,
          body: { recipientId: learnerRecipient, deliveryId: ws07(0x311) },
        },
      );
      assert.equal(early.response.status, 422);
      assert.equal(scalar('SELECT count(*) FROM campaign_deliveries'), '0');

      const publishedMessage = await client.GET(messagePath, {
        params: messageParams,
        headers: harbor,
      });
      assert.equal(publishedMessage.response.status, 200);
      assert.equal(publishedMessage.data?.id, message.id);
      assert.equal(publishedMessage.data?.bodyText, message.bodyText);
      assert.ok(publishedMessage.data?.publishedAt);
      const frozenMessage = await client.POST(messagePath, {
        params: messageParams,
        headers: harbor,
        body: { ...message, id: ws07(0x333), revision: 3 },
      });
      assert.equal(frozenMessage.response.status, 422);
      assert.equal(
        scalar(
          `SELECT string_agg(revision::text || ':' ||
             (published_at IS NOT NULL)::text, ',' ORDER BY revision)
           FROM campaign_message_versions WHERE campaign_id='${dueCampaignId}'`,
        ),
        '1:false,2:true',
      );
      const foreignMessage = await client.GET(messagePath, {
        params: {
          path: {
            organizationId: IDS.otherOrganization,
            campaignId: dueCampaignId,
          },
        },
        headers: { 'X-Becomuna-Organization': IDS.otherOrganization },
      });
      assert.ok([403, 404].includes(foreignMessage.response.status));
      await delay(2_300);
      psql(
        DATABASE,
        `INSERT INTO contact_suppressions(
           id,organization_id,channel,address,reason,recorded_at
         ) VALUES (
           '${IDS.suppression}','${IDS.organization}','email',
           '${SECOND_LEARNER_EMAIL}','recipient_unsubscribed',now()
         )`,
      );

      // Shared worker/preparation checks use the current frozen recipient.
      assert.equal(
        scalar(
          `SELECT becomuna_auth.campaign_sender_is_eligible(
             '${IDS.organization}','${dueCampaignId}')`,
        ),
        't',
      );
      assert.equal(
        scalar(
          `SELECT becomuna_auth.campaign_recipient_is_eligible(
             '${IDS.organization}','${dueCampaignId}','${learnerRecipient}')`,
        ),
        't',
      );
      assert.equal(
        scalar(
          `SELECT becomuna_auth.campaign_recipient_is_eligible(
             '${IDS.organization}','${dueCampaignId}','${secondRecipient}')`,
        ),
        'f',
      );
      assert.equal(
        scalar(
          `SELECT has_function_privilege('becomuna_app',
             'becomuna_auth.campaign_recipient_is_eligible(uuid,uuid,uuid)',
             'EXECUTE')`,
        ),
        'f',
      );
      // A future-dated consent cannot authorize a current send. Roll back the
      // controlled fixture change before exercising the ordinary intent path.
      psql(
        DATABASE,
        `BEGIN;
         DO $$ DECLARE prior consents%ROWTYPE; BEGIN
           FOR prior IN SELECT c.* FROM consents c
             JOIN prospects p ON p.person_id=c.subject_id
             JOIN campaign_recipients r ON r.prospect_id=p.id
             WHERE r.id='${learnerRecipient}' AND c.purpose='marketing' AND c.is_current
           LOOP
             UPDATE consents SET is_current=false WHERE id=prior.id;
             INSERT INTO consents(id,subject_id,actor_id,purpose,policy_revision,decision,
               recorded_at,is_current,supersedes_id,consent_scope_id)
             VALUES(gen_random_uuid(),prior.subject_id,prior.actor_id,prior.purpose,
               prior.policy_revision,prior.decision,now()+interval '1 day',true,prior.id,prior.consent_scope_id);
           END LOOP;
           IF becomuna_auth.campaign_recipient_is_eligible(
             '${IDS.organization}','${dueCampaignId}','${learnerRecipient}') THEN
             RAISE EXCEPTION 'future consent authorized a delivery';
           END IF;
         END $$;
         ROLLBACK;`,
      );

      const queued = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/delivery-intents',
        {
          params: { path: { ...organizationPath, campaignId: dueCampaignId } },
          headers: harbor,
          body: { recipientId: learnerRecipient, deliveryId: ws07(0x312) },
        },
      );
      assert.equal(queued.response.status, 200, JSON.stringify(queued.error));
      assert.equal(text(queued.data, 'deliveryId'), ws07(0x312));
      assert.equal(text(queued.data, 'state'), 'queued');
      assert.equal(queued.data?.providerAccepted, false);
      const queuedReplay = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/delivery-intents',
        {
          params: { path: { ...organizationPath, campaignId: dueCampaignId } },
          headers: harbor,
          body: { recipientId: learnerRecipient, deliveryId: ws07(0x312) },
        },
      );
      assert.equal(queuedReplay.response.status, 200);
      assert.equal(text(queuedReplay.data, 'state'), 'queued');
      const conflictingDelivery = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/delivery-intents',
        {
          params: { path: { ...organizationPath, campaignId: dueCampaignId } },
          headers: harbor,
          body: { recipientId: learnerRecipient, deliveryId: ws07(0x313) },
        },
      );
      assert.equal(conflictingDelivery.response.status, 409);

      const suppressed = await client.POST(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/delivery-intents',
        {
          params: { path: { ...organizationPath, campaignId: dueCampaignId } },
          headers: harbor,
          body: { recipientId: secondRecipient, deliveryId: ws07(0x314) },
        },
      );
      assert.equal(
        suppressed.response.status,
        200,
        JSON.stringify(suppressed.error),
      );
      assert.equal(text(suppressed.data, 'state'), 'suppressed');
      assert.equal(suppressed.data?.providerAccepted, false);

      assert.equal(
        scalar(
          `SELECT id || '|' || state || '|' || coalesce(provider_ref,'none')
           FROM campaign_deliveries WHERE recipient_id='${learnerRecipient}'`,
        ),
        `${ws07(0x312)}|queued|none`,
      );
      assert.equal(
        scalar(
          `SELECT id || '|' || state || '|' || coalesce(provider_ref,'none')
           FROM campaign_deliveries WHERE recipient_id='${secondRecipient}'`,
        ),
        `${ws07(0x314)}|suppressed|none`,
      );
      assert.equal(
        scalar(
          `SELECT count(*) FROM campaign_deliveries
           WHERE provider_ref IS NOT NULL`,
        ),
        '0',
      );
      assert.equal(
        scalar(
          `SELECT count(*) FROM domain_events
           WHERE event_kind='campaign.delivery.intent_recorded'
             AND payload->>'campaignId'='${dueCampaignId}'
             AND payload->>'providerAccepted'='false'`,
        ),
        '2',
      );
      assert.equal(
        scalar(
          `SELECT payload->>'decision' FROM domain_events
           WHERE event_kind='campaign.delivery.intent_recorded'
             AND aggregate_id='${secondRecipient}'`,
        ),
        'recipient_not_eligible',
      );

      const campaigns = await client.GET(
        '/api/v1/organizations/{organizationId}/campaigns',
        {
          params: { path: organizationPath, query: { limit: 10 } },
          headers: harbor,
        },
      );
      assert.equal(campaigns.response.status, 200);
      assert.deepEqual(
        campaigns.data?.items.map((item) => [item.id, item.state]).sort(),
        [
          [cancelledCampaignId, 'cancelled'],
          [dueCampaignId, 'scheduled'],
        ].sort(),
      );
      const otherTenantCampaign = await client.GET(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}',
        {
          params: {
            path: {
              organizationId: IDS.otherOrganization,
              campaignId: dueCampaignId,
            },
          },
          headers: { 'X-Becomuna-Organization': IDS.otherOrganization },
        },
      );
      assert.ok([403, 404].includes(otherTenantCampaign.response.status));

      // Survey: draft -> question -> publish -> campaign -> invite -> form -> submit.
      const surveyId = ws07(0x400);
      const versionId = ws07(0x401);
      const formatQuestion = ws07(0x410);
      const detailQuestion = ws07(0x411);
      const commentQuestion = ws07(0x412);
      const draftSurvey = await client.POST(
        '/api/v1/organizations/{organizationId}/surveys',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: {
            surveyId,
            versionId,
            code: 'harbor_feedback',
            title: 'Harbor learner feedback',
            purpose: 'feedback',
            locale: 'en-US',
          },
        },
      );
      assert.equal(
        draftSurvey.response.status,
        201,
        JSON.stringify(draftSurvey.error),
      );
      assert.equal(text(draftSurvey.data, 'state'), 'draft');

      // An unrelated tenant must not mutate a persisted Harbor survey.
      await signIn('outsider');
      const deniedSurvey = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/publication',
        {
          params: { path: { ...organizationPath, versionId } },
          headers: harbor,
        },
      );
      assert.ok([403, 404].includes(deniedSurvey.response.status));
      assert.equal(
        scalar(`SELECT state FROM survey_versions WHERE id='${versionId}'`),
        'draft',
      );
      await signIn('staff-a');
      const emptyPublication = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/publication',
        {
          params: { path: { ...organizationPath, versionId } },
          headers: harbor,
        },
      );
      assert.equal(emptyPublication.response.status, 422);

      // Answer values are limited to strings here: the route's anyOf answer
      // schema is coerced to a string by Fastify's default Ajv options, so
      // numeric, boolean and list answers do not reach the database intact.
      const questions = [
        {
          id: formatQuestion,
          key: 'format',
          position: 1,
          prompt: 'How did you attend?',
          kind: 'single_choice',
          required: true,
          configuration: { options: ['online', 'in_person'] },
        },
        {
          id: detailQuestion,
          key: 'detail',
          position: 2,
          prompt: 'What worked in person?',
          kind: 'text',
          required: false,
          configuration: {},
        },
        {
          id: commentQuestion,
          key: 'comment',
          position: 3,
          prompt: 'What should Harbor improve?',
          kind: 'text',
          required: true,
          configuration: {},
        },
      ] as const;
      for (const question of questions) {
        const added = await client.POST(
          '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/questions',
          {
            params: { path: { ...organizationPath, versionId } },
            headers: harbor,
            body: question,
          },
        );
        assert.equal(added.response.status, 201, JSON.stringify(added.error));
        assert.equal(text(added.data, 'questionId'), question.id);
      }
      const questionReplay = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/questions',
        {
          params: { path: { ...organizationPath, versionId } },
          headers: harbor,
          body: questions[0],
        },
      );
      assert.equal(questionReplay.response.status, 201);
      const badChoice = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/questions',
        {
          params: { path: { ...organizationPath, versionId } },
          headers: harbor,
          body: {
            id: ws07(0x413),
            key: 'bad_choice',
            position: 4,
            prompt: 'One option only',
            kind: 'single_choice',
            required: false,
            configuration: { options: ['only'] },
          },
        },
      );
      // The restricted function rejects this with SQLSTATE 22023, which the
      // foundation error translator reports as the caller's invalid request.
      assert.equal(badChoice.response.status, 400);
      assert.equal(
        scalar(
          `SELECT count(*) FROM survey_questions WHERE version_id='${versionId}'`,
        ),
        '3',
      );

      const branchId = ws07(0x420);
      const branch = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/branches',
        {
          params: { path: { ...organizationPath, versionId } },
          headers: harbor,
          body: {
            id: branchId,
            sourceId: formatQuestion,
            targetId: detailQuestion,
            predicate: { op: 'equals', value: 'in_person' },
          },
        },
      );
      assert.equal(branch.response.status, 201, JSON.stringify(branch.error));

      const publication = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/publication',
        {
          params: { path: { ...organizationPath, versionId } },
          headers: harbor,
        },
      );
      assert.equal(
        publication.response.status,
        200,
        JSON.stringify(publication.error),
      );
      assert.equal(text(publication.data, 'state'), 'published');
      assert.equal(
        scalar(
          `SELECT state || '|' || (published_at IS NOT NULL)
           FROM survey_versions WHERE id='${versionId}'`,
        ),
        'published|true',
      );
      const publicationReplay = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/publication',
        {
          params: { path: { ...organizationPath, versionId } },
          headers: harbor,
        },
      );
      assert.equal(publicationReplay.response.status, 200);
      const lateQuestion = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-versions/{versionId}/questions',
        {
          params: { path: { ...organizationPath, versionId } },
          headers: harbor,
          body: {
            id: ws07(0x414),
            key: 'late',
            position: 5,
            prompt: 'Too late',
            kind: 'boolean',
            required: false,
            configuration: {},
          },
        },
      );
      assert.equal(lateQuestion.response.status, 422);

      const surveyCampaignId = ws07(0x430);
      const surveyCampaignBody = {
        id: surveyCampaignId,
        versionId,
        scopeId: IDS.organizationScope,
        mode: 'identified',
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        endsAt: null,
        minCellSize: 5,
      } as const;
      const surveyCampaign = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-campaigns',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: surveyCampaignBody,
        },
      );
      assert.equal(
        surveyCampaign.response.status,
        201,
        JSON.stringify(surveyCampaign.error),
      );
      assert.equal(text(surveyCampaign.data, 'state'), 'draft');
      const smallCell = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-campaigns',
        {
          params: { path: organizationPath },
          headers: harbor,
          body: { ...surveyCampaignBody, id: ws07(0x431), minCellSize: 4 },
        },
      );
      assert.equal(smallCell.response.status, 400);

      const invitationId = ws07(0x440);
      const invitationExpiry = new Date(Date.now() + 3_600_000).toISOString();
      const inviteBeforeOpen = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-campaigns/{campaignId}/invitations',
        {
          params: {
            path: { ...organizationPath, campaignId: surveyCampaignId },
          },
          headers: harbor,
          body: {
            id: invitationId,
            recipientId: IDS.learner,
            expiresAt: invitationExpiry,
          },
        },
      );
      assert.equal(inviteBeforeOpen.response.status, 422);
      assert.equal(scalar('SELECT count(*) FROM survey_invitations'), '0');

      const opened = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-campaigns/{campaignId}/open',
        {
          params: {
            path: { ...organizationPath, campaignId: surveyCampaignId },
          },
          headers: harbor,
        },
      );
      assert.equal(opened.response.status, 200, JSON.stringify(opened.error));
      assert.equal(text(opened.data, 'state'), 'open');
      assert.equal(
        scalar(
          `SELECT state FROM survey_campaigns WHERE id='${surveyCampaignId}'`,
        ),
        'open',
      );

      const inviteUnrelated = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-campaigns/{campaignId}/invitations',
        {
          params: {
            path: { ...organizationPath, campaignId: surveyCampaignId },
          },
          headers: harbor,
          body: {
            id: ws07(0x441),
            recipientId: IDS.teacher,
            expiresAt: invitationExpiry,
          },
        },
      );
      assert.ok([403, 404, 422].includes(inviteUnrelated.response.status));
      assert.equal(scalar('SELECT count(*) FROM survey_invitations'), '0');

      const invited = await client.POST(
        '/api/v1/organizations/{organizationId}/survey-campaigns/{campaignId}/invitations',
        {
          params: {
            path: { ...organizationPath, campaignId: surveyCampaignId },
          },
          headers: harbor,
          body: {
            id: invitationId,
            recipientId: IDS.learner,
            expiresAt: invitationExpiry,
          },
        },
      );
      assert.equal(invited.response.status, 201, JSON.stringify(invited.error));
      assert.equal(text(invited.data, 'invitationId'), invitationId);
      assert.equal(text(invited.data, 'state'), 'issued');
      assert.equal(
        scalar(
          `SELECT recipient_id || '|' || (redeemed_at IS NULL)
           FROM survey_invitations WHERE id='${invitationId}'`,
        ),
        `${IDS.learner}|true`,
      );

      await signIn('learner-b');
      const foreignForm = await client.GET(
        '/api/v1/me/survey-invitations/{invitationId}/form',
        { params: { path: { invitationId } } },
      );
      assert.ok([403, 404].includes(foreignForm.response.status));

      await signIn('learner-a');
      const form = await client.GET(
        '/api/v1/me/survey-invitations/{invitationId}/form',
        { params: { path: { invitationId } } },
      );
      assert.equal(form.response.status, 200, JSON.stringify(form.error));
      assert.equal(form.data?.campaignId, surveyCampaignId);
      assert.equal(form.data?.versionId, versionId);
      assert.equal(form.data?.mode, 'identified');
      assert.equal(form.data?.state, 'issued');
      assert.deepEqual(
        form.data?.questions.map((question) => question.key),
        ['format', 'detail', 'comment'],
      );
      assert.deepEqual(
        form.data?.questions.map(({ id, kind, configuration }) => ({
          id,
          kind,
          configuration,
        })),
        questions.map(({ id, kind, configuration }) => ({
          id,
          kind,
          configuration,
        })),
      );
      assert.deepEqual(
        JSON.parse(
          scalar(`SELECT jsonb_agg(jsonb_build_object(
            'id', id, 'kind', kind, 'configuration', configuration
          ) ORDER BY position) FROM survey_questions WHERE version_id='${versionId}'`),
        ),
        form.data?.questions.map(({ id, kind, configuration }) => ({
          id,
          kind,
          configuration,
        })),
      );
      assert.equal(form.data?.branches.length, 1);
      assert.equal(form.data?.branches[0]?.sourceId, formatQuestion);
      assert.equal(form.data?.branches[0]?.targetId, detailQuestion);
      assert.equal(JSON.stringify(form.data).includes('token'), false);

      const responseId = ws07(0x450);
      const receiptKey = ws07(0x451);
      const hiddenAnswer = await client.POST(
        '/api/v1/survey-campaigns/{campaignId}/invitations/{invitationId}/responses',
        {
          params: {
            path: { campaignId: surveyCampaignId, invitationId },
          },
          body: {
            id: responseId,
            receiptKey,
            answers: [
              { questionId: formatQuestion, value: 'online' },
              { questionId: detailQuestion, value: 'Should be hidden' },
              { questionId: commentQuestion, value: 'More evening classes' },
            ],
          },
        },
      );
      assert.equal(hiddenAnswer.response.status, 422);
      const missingRequired = await client.POST(
        '/api/v1/survey-campaigns/{campaignId}/invitations/{invitationId}/responses',
        {
          params: {
            path: { campaignId: surveyCampaignId, invitationId },
          },
          body: {
            id: responseId,
            receiptKey,
            answers: [{ questionId: formatQuestion, value: 'online' }],
          },
        },
      );
      assert.equal(missingRequired.response.status, 422);
      const unknownOption = await client.POST(
        '/api/v1/survey-campaigns/{campaignId}/invitations/{invitationId}/responses',
        {
          params: {
            path: { campaignId: surveyCampaignId, invitationId },
          },
          body: {
            id: responseId,
            receiptKey,
            answers: [
              { questionId: formatQuestion, value: 'hybrid' },
              { questionId: commentQuestion, value: 'More evening classes' },
            ],
          },
        },
      );
      assert.equal(unknownOption.response.status, 422);
      assert.equal(scalar('SELECT count(*) FROM survey_responses'), '0');

      assert.ok(form.data);
      const projection = projectQuestionnaire(form.data, {
        [formatQuestion]: 'online',
        [detailQuestion]: 'Stale hidden draft',
        [commentQuestion]: 'More evening classes',
      });
      assert.equal(projection.complete, true);
      assert.equal(projection.fields[1]?.visible, false);
      const prepared = prepareSurveySubmission(
        form.data,
        {
          invitationId,
          campaignId: surveyCampaignId,
          versionId: form.data.versionId,
          id: responseId,
          receiptKey,
        },
        {
          [formatQuestion]: 'online',
          [detailQuestion]: 'Stale hidden draft',
          [commentQuestion]: 'More evening classes',
        },
      );
      assert.deepEqual(prepared.body.answers, projection.answers);
      const submitBody = prepared.body;
      const submitted = await client.POST(
        '/api/v1/survey-campaigns/{campaignId}/invitations/{invitationId}/responses',
        {
          params: { path: prepared.path },
          body: submitBody,
        },
      );
      assert.equal(
        submitted.response.status,
        201,
        JSON.stringify(submitted.error),
      );
      assert.equal(text(submitted.data, 'responseId'), responseId);
      assert.equal(text(submitted.data, 'state'), 'submitted');
      assert.equal(text(submitted.data, 'receiptKey'), receiptKey);
      const submitReplay = await client.POST(
        '/api/v1/survey-campaigns/{campaignId}/invitations/{invitationId}/responses',
        {
          params: {
            path: { campaignId: surveyCampaignId, invitationId },
          },
          body: submitBody,
        },
      );
      assert.equal(submitReplay.response.status, 201);
      const secondSubmission = await client.POST(
        '/api/v1/survey-campaigns/{campaignId}/invitations/{invitationId}/responses',
        {
          params: {
            path: { campaignId: surveyCampaignId, invitationId },
          },
          body: {
            ...submitBody,
            id: ws07(0x452),
            receiptKey: ws07(0x453),
          },
        },
      );
      assert.equal(secondSubmission.response.status, 409);
      assert.equal(becomunaError(secondSubmission.error)?.code, 'conflict');

      assert.equal(
        scalar(
          `SELECT count(*) FROM survey_responses
           WHERE campaign_id='${surveyCampaignId}'`,
        ),
        '1',
      );
      assert.equal(
        scalar(
          `SELECT person_id || '|' || receipt_key
           FROM survey_responses WHERE id='${responseId}'`,
        ),
        `${IDS.learner}|${receiptKey}`,
      );
      assert.equal(
        scalar(
          `SELECT string_agg(question_id || '=' || value::text, ',' ORDER BY question_id)
           FROM survey_answers WHERE response_id='${responseId}'`,
        ),
        [
          `${formatQuestion}="online"`,
          `${commentQuestion}="More evening classes"`,
        ]
          .sort()
          .join(','),
      );
      assert.equal(
        scalar(
          `SELECT (redeemed_at IS NOT NULL)::text FROM survey_invitations
           WHERE id='${invitationId}'`,
        ),
        'true',
      );
      assert.equal(
        scalar('SELECT count(*) FROM survey_confidential_links'),
        '0',
      );
      const redeemedForm = await client.GET(
        '/api/v1/me/survey-invitations/{invitationId}/form',
        { params: { path: { invitationId } } },
      );
      assert.equal(redeemedForm.response.status, 200);
      assert.equal(redeemedForm.data?.state, 'redeemed');

      assert.equal(
        scalar(
          `SELECT count(*) FROM campaign_deliveries
           WHERE provider_ref IS NOT NULL`,
        ),
        '0',
      );

      // The same SDK-created intent is consumed by a restricted worker, not
      // by an owner connection or an external email service.
      psql(
        DATABASE,
        `DO $$ BEGIN
           CREATE ROLE becomuna_communications_worker_runtime LOGIN
             PASSWORD '${PASSWORD}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
         EXCEPTION WHEN duplicate_object THEN
           ALTER ROLE becomuna_communications_worker_runtime PASSWORD '${PASSWORD}';
         END $$;
         GRANT becomuna_communications_worker TO becomuna_communications_worker_runtime;
         GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_communications_worker_runtime;`,
      );
      assert.equal(
        scalar(
          `SELECT has_function_privilege('becomuna_app',
             'becomuna_auth.claim_campaign_delivery(uuid,text)','EXECUTE')`,
        ),
        'f',
      );
      assert.equal(
        scalar(
          `SELECT has_table_privilege('becomuna_communications_worker',
             'public.campaign_deliveries','UPDATE')`,
        ),
        'f',
      );
      const workerUrl = new URL(runtimeUrl);
      workerUrl.username = 'becomuna_communications_worker_runtime';
      workerUrl.password = PASSWORD;
      const workerDatabase = createDatabase({
        connectionString: workerUrl.toString(),
        databaseName: DATABASE,
        runtimeRole: 'becomuna_communications_worker_runtime',
        appRole: 'becomuna_communications_worker',
        poolMax: 2,
      });
      try {
        const repository = createCampaignDispatchRepository(workerDatabase);
        let providerCalls = 0;
        const controlledProvider: EmailProvider = {
          name: 'controlled',
          send(input) {
            providerCalls += 1;
            assert.equal(input.deliveryId, ws07(0x312));
            assert.equal(input.subject, message.subject);
            assert.equal(input.text, message.bodyText);
            assert.equal(input.to, LEARNER_EMAIL);
            assert.equal(input.idempotencyKey, 'campaign/' + ws07(0x312));
            assert.equal(
              scalar(
                `SELECT state FROM campaign_deliveries WHERE id='${ws07(0x312)}'`,
              ),
              'unconfirmed',
            );
            return Promise.resolve({
              state: 'accepted',
              provider: 'controlled',
              reference: 'controlled-receipt-312',
            });
          },
        };
        const passes = await Promise.all([
          dispatchCampaignEmails(repository, controlledProvider),
          dispatchCampaignEmails(repository, controlledProvider),
        ]);
        assert.equal(providerCalls, 1);
        assert.equal(
          passes.reduce((n, pass) => n + pass.accepted, 0),
          1,
        );
        assert.equal(
          scalar(
            `SELECT state || '|' || provider_ref FROM campaign_deliveries
               WHERE id='${ws07(0x312)}'`,
          ),
          'accepted|controlled-receipt-312',
        );
        assert.equal(
          scalar(
            `SELECT count(*) FROM domain_events WHERE aggregate_type='campaign_delivery'
               AND aggregate_id='${ws07(0x312)}'
               AND event_kind='campaign.delivery.attempt_started'`,
          ),
          '1',
        );
        const repeatPass = await dispatchCampaignEmails(
          repository,
          controlledProvider,
          20,
        );
        assert.equal(repeatPass.claimed, 0);
        assert.equal(providerCalls, 1);
        const staleClaim = {
          deliveryId: ws07(0x312),
          claimId: ws07(0x313),
          expiresAt: new Date(Date.now() + 120_000),
        };
        assert.equal(
          await repository.beginAttempt(staleClaim, 'controlled'),
          undefined,
        );
        assert.equal(
          await repository.recordOutcome(staleClaim, ws07(0x314), {
            state: 'accepted',
            provider: 'controlled',
            reference: 'forged-receipt',
          }),
          false,
        );
        assert.equal(
          scalar(
            `SELECT provider_ref FROM campaign_deliveries
               WHERE id='${ws07(0x312)}'`,
          ),
          'controlled-receipt-312',
        );
        const receipt = {
          provider: 'controlled',
          eventId: 'controlled-delivered-312',
          reference: 'controlled-receipt-312',
          deliveryId: ws07(0x312),
          occurredAt: new Date().toISOString(),
          state: 'delivered' as const,
        };
        assert.equal(await repository.recordReceipt(receipt), true);
        assert.equal(await repository.recordReceipt(receipt), true);
        const conflictingReceipt = { ...receipt, state: 'failed' as const };
        assert.equal(await repository.recordReceipt(conflictingReceipt), false);
        assert.equal(
          await repository.recordReceipt({
            ...receipt,
            eventId: 'wrong-reference',
            reference: 'other-reference',
          }),
          false,
        );
        assert.equal(
          await repository.recordReceipt({
            ...receipt,
            eventId: 'late-accepted',
            state: 'accepted',
          }),
          true,
        );
        assert.equal(
          scalar(
            `SELECT state FROM campaign_deliveries WHERE id='${ws07(0x312)}'`,
          ),
          'delivered',
        );
        assert.equal(
          scalar(
            `SELECT count(*) FROM domain_events
              WHERE aggregate_id='${ws07(0x312)}'
              AND event_kind='campaign.delivery.receipt_recorded'`,
          ),
          '2',
        );
        assert.equal(
          await repository.recordReceipt({
            ...receipt,
            eventId: 'controlled-complaint-312',
            state: 'complained',
          }),
          true,
        );
        assert.equal(
          scalar(
            `SELECT state FROM campaign_deliveries WHERE id='${ws07(0x312)}'`,
          ),
          'complained',
        );
        assert.equal(
          scalar(
            `SELECT count(*) FROM contact_suppressions
              WHERE address='${LEARNER_EMAIL}' AND reason='provider_complained'`,
          ),
          '1',
        );
        // The email's unsubscribe token is the delivery's first attempt id.
        const unsubscribeToken = scalar(
          `SELECT id FROM domain_events WHERE aggregate_type='campaign_delivery'
             AND aggregate_id='${ws07(0x312)}'
             AND event_kind='campaign.delivery.attempt_started'`,
        );
        assert.equal(
          await workerDatabase.run({ readOnly: true }, async (sql) => {
            const tokens = await sql.query<{ token: string }>(
              'SELECT becomuna_auth.campaign_unsubscribe_token($1,$2) AS token',
              [ws07(0x312), unsubscribeToken],
            );
            return tokens.rows[0]?.token;
          }),
          unsubscribeToken,
        );
        assert.equal(
          scalar(
            `SELECT has_function_privilege('becomuna_app',
               'becomuna_auth.campaign_unsubscribe_token(uuid,uuid)','EXECUTE')`,
          ),
          'f',
        );
        const publicClient = createBecomunaClient({
          baseUrl: `http://127.0.0.1:${bound.port}`,
        });
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const unsubscribed = await publicClient.POST(
            '/api/v1/public/campaign-unsubscribes/{token}',
            { params: { path: { token: unsubscribeToken } } },
          );
          assert.equal(unsubscribed.response.status, 200);
          assert.equal(
            unsubscribed.data?.organizationName,
            scalar(
              `SELECT name FROM organizations WHERE id='${IDS.organization}'`,
            ),
          );
        }
        // RFC 8058 one-click: a mail provider POSTs the form body to the
        // List-Unsubscribe URL. It is accepted, and stays idempotent.
        for (const contentType of [
          'application/x-www-form-urlencoded',
          'multipart/form-data; boundary=oneclick',
        ]) {
          const oneClick = await fetch(
            `http://127.0.0.1:${bound.port}/api/v1/public/campaign-unsubscribes/${unsubscribeToken}`,
            {
              method: 'POST',
              headers: { 'content-type': contentType },
              body: contentType.startsWith('multipart')
                ? '--oneclick\r\nContent-Disposition: form-data; name="List-Unsubscribe"\r\n\r\nOne-Click\r\n--oneclick--\r\n'
                : 'List-Unsubscribe=One-Click',
            },
          );
          assert.equal(oneClick.status, 200, contentType);
        }
        assert.equal(
          scalar(
            `SELECT count(*) FROM contact_suppressions
              WHERE organization_id='${IDS.organization}'
                AND address='${LEARNER_EMAIL}' AND channel='email'`,
          ),
          '1',
        );
        assert.equal(
          scalar(
            `SELECT count(*) FROM domain_events
              WHERE aggregate_id='${ws07(0x312)}'
                AND event_kind='campaign.recipient.unsubscribed'`,
          ),
          '1',
        );
        const unknownUnsubscribe = await publicClient.POST(
          '/api/v1/public/campaign-unsubscribes/{token}',
          { params: { path: { token: ws07(0x315) } } },
        );
        assert.equal(unknownUnsubscribe.response.status, 404);
        await signIn('staff-a');
        const originalIntent = await client.POST(
          '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/delivery-intents',
          {
            params: {
              path: { ...organizationPath, campaignId: dueCampaignId },
            },
            headers: harbor,
            body: { recipientId: learnerRecipient, deliveryId: ws07(0x312) },
          },
        );
        assert.equal(originalIntent.response.status, 200);
        assert.equal(originalIntent.data?.state, 'queued');
        assert.equal(originalIntent.data?.providerAccepted, false);

        // A daily summary: the teacher's activity email waits for one digest,
        // which the same restricted worker assembles and sends. (The learner's
        // address has a recorded complaint, so it gets no notification email.)
        const gradeNotification = ws07(0x380);
        const gradeDelivery = scalar(
          `SELECT md5('notification-email:${gradeNotification}')::uuid`,
        );
        psql(
          DATABASE,
          `INSERT INTO person_contacts(id,person_id,kind,value,verified_at)
           VALUES ('${ws07(0x386)}','${IDS.teacher}','email','${DIGEST_EMAIL}',now());
           INSERT INTO communication_preferences(id,person_id,channel,purpose,state)
           VALUES ('${ws07(0x381)}','${IDS.teacher}','email','learning','opted_in')
           ON CONFLICT DO NOTHING;
           INSERT INTO notification_digest_schedules(id,person_id,cadence,send_at,time_zone,updated_at)
           VALUES ('${ws07(0x382)}','${IDS.teacher}','daily',
             ((now() AT TIME ZONE 'UTC') - interval '1 hour')::time,'UTC',now()-interval '2 days');
           INSERT INTO notifications(id,person_id,kind,payload,state)
           VALUES ('${gradeNotification}','${IDS.teacher}','academic',
             jsonb_build_object('source','grade','event','released','evaluationId','${ws07(0x383)}',
               'revisionId','${ws07(0x384)}','classId','${ws07(0x385)}','hasFeedback',false,'family',false),
             'unread');
           UPDATE notification_deliveries SET created_at=now()-interval '3 hours'
           WHERE id='${gradeDelivery}';`,
        );
        assert.equal(await assembleNotificationDigests(workerDatabase, 10), 1);
        assert.equal(
          scalar(
            `SELECT state FROM notification_deliveries WHERE id='${gradeDelivery}'`,
          ),
          'digested',
        );
        const digestId = scalar(
          `SELECT id FROM notification_digests WHERE person_id='${IDS.teacher}'`,
        );
        const sent: { subject: string; text: string; to: string }[] = [];
        const digestProvider: EmailProvider = {
          name: 'controlled',
          send(input) {
            assert.equal(input.deliveryId, digestId);
            assert.equal(
              input.idempotencyKey,
              'notification-digest/' + digestId,
            );
            sent.push({
              subject: input.subject,
              text: input.text,
              to: input.to,
            });
            return Promise.resolve({
              state: 'accepted',
              provider: 'controlled',
              reference: 'controlled-digest-380',
            });
          },
        };
        const digestRepository = createNotificationDigestRepository(
          workerDatabase,
          { sender: 'notify@example.test', origin: 'https://app.example.test' },
        );
        const digestPasses = await Promise.all([
          dispatchCampaignEmails(digestRepository, digestProvider),
          dispatchCampaignEmails(digestRepository, digestProvider),
        ]);
        assert.equal(
          digestPasses.reduce((n, pass) => n + pass.accepted, 0),
          1,
        );
        // The summary's first attempt is its one-click unsubscribe token.
        const digestToken = scalar(
          `SELECT id FROM domain_events WHERE aggregate_type='notification_digest'
             AND aggregate_id='${digestId}'
             AND event_kind='notification.digest.attempt_started'`,
        );
        assert.deepEqual(sent, [
          {
            subject: 'Your daily summary: 1 update',
            to: DIGEST_EMAIL,
            text: [
              'Your daily Becomuna summary',
              '',
              '- Grade released',
              '',
              'Sign in to Becomuna to see the details: https://app.example.test/notifications',
              '',
              'You receive this summary because you chose a daily summary of update email in your notification preferences. Change it at https://app.example.test/me/settings/notifications',
              '',
              `Stop these summaries: https://app.example.test/unsubscribe/notifications/${digestToken}`,
            ].join('\n'),
          },
        ]);
        assert.equal(
          scalar(
            `SELECT state || '|' || provider_ref FROM notification_digests WHERE id='${digestId}'`,
          ),
          'accepted|controlled-digest-380',
        );
        assert.equal(
          await digestRepository.recordReceipt({
            provider: 'controlled',
            eventId: 'controlled-digest-delivered-380',
            reference: 'controlled-digest-380',
            deliveryId: digestId,
            occurredAt: new Date().toISOString(),
            state: 'delivered',
          }),
          true,
        );
        assert.equal(
          scalar(
            `SELECT state FROM notification_digests WHERE id='${digestId}'`,
          ),
          'delivered',
        );
        assert.equal(
          (await dispatchCampaignEmails(digestRepository, digestProvider))
            .claimed,
          0,
        );
        // One-click unsubscribe (RFC 8058): the provider POSTs a form body
        // with that token and the summary is turned off.
        assert.equal(
          await workerDatabase.run({ readOnly: true }, async (sql) => {
            const tokens = await sql.query<{ token: string }>(
              `SELECT becomuna_auth.notification_unsubscribe_token(
                 'notification_digest',$1,$2) AS token`,
              [digestId, digestToken],
            );
            return tokens.rows[0]?.token;
          }),
          digestToken,
        );
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const oneClick = await fetch(
            `http://127.0.0.1:${bound.port}/api/v1/public/notification-unsubscribes/${digestToken}`,
            {
              method: 'POST',
              headers: {
                'content-type': 'application/x-www-form-urlencoded',
              },
              body: 'List-Unsubscribe=One-Click',
            },
          );
          assert.equal(oneClick.status, 200);
          assert.deepEqual(await oneClick.json(), { choice: 'summary' });
        }
        assert.equal(
          scalar(
            `SELECT count(*) FROM notification_digest_schedules
              WHERE person_id='${IDS.teacher}'`,
          ),
          '0',
        );
        const unknownOneClick = await fetch(
          `http://127.0.0.1:${bound.port}/api/v1/public/notification-unsubscribes/${ws07(0x387)}`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: 'List-Unsubscribe=One-Click',
          },
        );
        assert.equal(unknownOneClick.status, 404);

        // Someone without an account is invited by email address, answers
        // from the emailed link and can stop the email.
        const GUEST = 'visiting.parent@example.test';
        const appointmentId = randomUUID();
        const appointmentStart = new Date(
          Math.ceil((Date.now() + 48 * 3600000) / 60000) * 60000,
        );
        const appointment = await client.PUT(
          '/api/v1/me/calendar/events/{eventId}',
          {
            params: { path: { eventId: appointmentId } },
            body: {
              title: 'Campus tour',
              startsAt: appointmentStart.toISOString(),
              endsAt: new Date(
                appointmentStart.getTime() + 3600000,
              ).toISOString(),
              timezone: 'America/New_York',
              inviteePersonIds: [],
            },
          },
        );
        assert.equal(
          appointment.response.status,
          200,
          JSON.stringify(appointment.error),
        );
        const guestsPath = {
          params: { path: { eventId: appointmentId } },
        } as const;
        const invalidGuest = await client.POST(
          '/api/v1/calendar-events/{eventId}/guests',
          { ...guestsPath, body: { email: 'not an address' } },
        );
        assert.equal(invalidGuest.response.status, 422);
        assert.equal(
          invalidGuest.error?.message,
          'Enter a complete email address.',
        );
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const invitedGuest = await client.POST(
            '/api/v1/calendar-events/{eventId}/guests',
            { ...guestsPath, body: { email: GUEST.toUpperCase() } },
          );
          assert.equal(
            invitedGuest.response.status,
            200,
            JSON.stringify(invitedGuest.error),
          );
          assert.equal(invitedGuest.data?.invitedPersonId, null);
          assert.deepEqual(
            invitedGuest.data?.items.map((item) => [
              item.email,
              item.responseState,
              item.emailState,
            ]),
            [[GUEST, 'invited', 'queued']],
          );
          assert.ok(!JSON.stringify(invitedGuest.data).includes('token'));
        }
        // The address does not become a contact of a person.
        assert.equal(
          scalar(`SELECT count(*) FROM person_contacts WHERE value='${GUEST}'`),
          '0',
        );
        const guestMail: EmailMessage[] = [];
        const guestProvider: EmailProvider = {
          name: 'controlled',
          send(input) {
            guestMail.push(input);
            return Promise.resolve({
              state: 'accepted',
              provider: 'controlled',
              reference: `controlled-guest-${guestMail.length}`,
            });
          },
        };
        const guestRepository = createGuestInvitationDispatchRepository(
          workerDatabase,
          {
            sender: 'notify@example.test',
            origin: 'https://app.example.test',
            unsubscribeOrigin: 'https://api.example.test',
          },
        );
        const guestPasses = await Promise.all([
          dispatchCampaignEmails(guestRepository, guestProvider),
          dispatchCampaignEmails(guestRepository, guestProvider),
        ]);
        assert.equal(
          guestPasses.reduce((n, pass) => n + pass.accepted, 0),
          1,
        );
        const guestToken = scalar(
          `SELECT access_token FROM calendar_guests WHERE event_id='${appointmentId}'`,
        );
        assert.equal(guestMail[0]?.to, GUEST);
        assert.equal(guestMail[0]?.subject, 'Invitation: Campus tour');
        assert.ok(
          guestMail[0]?.text.includes(
            `https://app.example.test/event-invitations/${guestToken}`,
          ),
        );
        assert.equal(
          guestMail[0]?.headers?.['List-Unsubscribe'],
          `<https://api.example.test/api/v1/public/event-invitation-email-stops/${guestToken}>`,
        );
        assert.match(
          guestMail[0]?.attachments?.[0]?.content ?? '',
          /STATUS:CONFIRMED/,
        );

        const guestClient = createBecomunaClient({
          baseUrl: `http://127.0.0.1:${bound.port}`,
        });
        const guestView = await guestClient.GET(
          '/api/v1/public/event-invitations/{token}',
          { params: { path: { token: guestToken } } },
        );
        assert.equal(guestView.response.status, 200);
        assert.equal(
          guestView.response.headers.get('cache-control'),
          'private, no-store',
        );
        assert.equal(guestView.data?.title, 'Campus tour');
        assert.equal(guestView.data?.responseState, 'invited');
        assert.ok(!JSON.stringify(guestView.data).includes(GUEST));
        const unknownInvitation = await guestClient.GET(
          '/api/v1/public/event-invitations/{token}',
          { params: { path: { token: randomUUID() } } },
        );
        assert.equal(unknownInvitation.response.status, 404);
        const guestAnswer = await guestClient.PUT(
          '/api/v1/public/event-invitations/{token}/response',
          {
            params: { path: { token: guestToken } },
            body: { response: 'accepted' },
          },
        );
        assert.equal(guestAnswer.response.status, 200);
        assert.equal(guestAnswer.data?.responseState, 'accepted');
        const unknownAnswer = await guestClient.PUT(
          '/api/v1/public/event-invitations/{token}/response',
          {
            params: { path: { token: randomUUID() } },
            body: { response: 'accepted' },
          },
        );
        assert.equal(unknownAnswer.response.status, 404);
        const answered = await client.GET(
          '/api/v1/calendar-events/{eventId}/guests',
          guestsPath,
        );
        assert.equal(answered.data?.items[0]?.responseState, 'accepted');
        assert.equal(answered.data?.items[0]?.emailState, 'sent');

        // Nobody but the organizer reads or changes the guests.
        const guestId = answered.data?.items[0]?.id ?? '';
        await signIn('outsider');
        const hiddenGuests = await client.GET(
          '/api/v1/calendar-events/{eventId}/guests',
          guestsPath,
        );
        assert.equal(hiddenGuests.response.status, 404);
        const refusedGuest = await client.POST(
          '/api/v1/calendar-events/{eventId}/guests',
          { ...guestsPath, body: { email: 'someone.else@example.test' } },
        );
        assert.equal(refusedGuest.response.status, 404);
        const refusedRemoval = await client.DELETE(
          '/api/v1/calendar-events/{eventId}/guests/{guestId}',
          { params: { path: { eventId: appointmentId, guestId } } },
        );
        assert.equal(refusedRemoval.response.status, 404);
        await signIn('staff-a');

        // Withdrawing sends one email, then the link shows nothing.
        const removedGuest = await client.DELETE(
          '/api/v1/calendar-events/{eventId}/guests/{guestId}',
          { params: { path: { eventId: appointmentId, guestId } } },
        );
        assert.equal(removedGuest.response.status, 200);
        assert.deepEqual(removedGuest.data?.items, []);
        // The API sends this one itself: its own login takes the sending role
        // for the pass, while requests keep a role that cannot.
        psql(
          DATABASE,
          `GRANT becomuna_api_email TO becomuna_api_runtime
             WITH INHERIT FALSE, SET TRUE`,
        );
        const apiTarget = {
          connectionString: runtimeUrl,
          databaseName: DATABASE,
          runtimeRole: 'becomuna_api_runtime',
          poolMax: 1,
        };
        const requestDatabase = createDatabase({
          ...apiTarget,
          appRole: 'becomuna_app',
        });
        const sendingDatabase = createDatabase({
          ...apiTarget,
          appRole: 'becomuna_api_email',
        });
        const passOptions = {
          provider: guestProvider,
          origin: 'https://app.example.test',
          notifications: {
            sender: 'notify@example.test',
            origin: 'https://app.example.test',
          },
          limit: 100,
        };
        try {
          await assert.rejects(runDispatchPass(requestDatabase, passOptions));
          const stopping = await runDispatchPass(sendingDatabase, {
            ...passOptions,
            stopping: () => true,
          });
          assert.equal(stopping.guestInvitations?.claimed, 0);
          assert.equal(guestMail.length, 1);
          const pass = await runDispatchPass(sendingDatabase, passOptions);
          assert.equal(pass.guestInvitations?.accepted, 1);
        } finally {
          await Promise.all([requestDatabase.close(), sendingDatabase.close()]);
        }
        assert.equal(
          guestMail.at(-1)?.subject,
          'Invitation withdrawn: Campus tour',
        );
        assert.match(
          guestMail.at(-1)?.attachments?.[0]?.content ?? '',
          /STATUS:CANCELLED/,
        );

        // One click stops invitation email to the address from anyone.
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const stopped = await fetch(
            `http://127.0.0.1:${bound.port}/api/v1/public/event-invitation-email-stops/${guestToken}`,
            {
              method: 'POST',
              headers: { 'content-type': 'application/x-www-form-urlencoded' },
              body: 'List-Unsubscribe=One-Click',
            },
          );
          assert.equal(stopped.status, 204);
        }
        const unknownStop = await fetch(
          `http://127.0.0.1:${bound.port}/api/v1/public/event-invitation-email-stops/${randomUUID()}`,
          { method: 'POST' },
        );
        assert.equal(unknownStop.status, 404);
        const blockedGuest = await client.POST(
          '/api/v1/calendar-events/{eventId}/guests',
          { ...guestsPath, body: { email: GUEST } },
        );
        assert.equal(blockedGuest.data?.items[0]?.emailState, 'not_delivered');
        assert.equal(
          (await dispatchCampaignEmails(guestRepository, guestProvider))
            .accepted,
          0,
        );
      } finally {
        await workerDatabase.close();
      }
    } finally {
      await app.close();
      await new Promise<void>((resolve, reject) => {
        jwks.close((error) => (error ? reject(error) : resolve()));
      });
    }
  },
);
