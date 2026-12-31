import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const fresh = 'becomuna_test_migrate_fresh';
const upgraded = 'becomuna_test_migrate_upgrade';
const compiled = 'becomuna_test_migrate_compiled';
const forbidden = new Set([
  'becomuna_v1',
  'becomuna_dev',
  'becomuna_integration',
]);
for (const name of [fresh, upgraded, compiled]) {
  if (forbidden.has(name) || !name.startsWith('becomuna_test_')) {
    throw new Error(`Refusing database ${name}`);
  }
}

const root = fileURLToPath(new URL('../', import.meta.url));
const artifact = fileURLToPath(
  new URL(
    '../packages/database/schema/migrations/0001-v047-schema.sql',
    import.meta.url,
  ),
);
const schema = fileURLToPath(
  new URL('../packages/database/schema/schema.sql', import.meta.url),
);

const psql = (database, args) => {
  if (process.env['BECOMUNA_ADMIN_URL']) {
    const url = new URL(process.env['BECOMUNA_ADMIN_URL']);
    url.pathname = `/${database}`;
    const result = spawnSync(
      'psql',
      ['-v', 'ON_ERROR_STOP=1', '-X', '-d', url.toString(), ...args],
      {
        encoding: 'utf8',
      },
    );
    if (result.status !== 0) {
      throw new Error(result.stderr || `psql failed for ${database}`);
    }
    return result.stdout;
  }
  const result = spawnSync(
    'sudo',
    [
      '-u',
      'postgres',
      'psql',
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-d',
      database,
      ...args,
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || `psql failed for ${database}`);
  }
  return result.stdout;
};

const recreate = (name) => {
  psql('postgres', ['-c', `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`]);
  psql('postgres', ['-c', `CREATE DATABASE ${name}`]);
};

const migrate = (name) => {
  const url = process.env['BECOMUNA_ADMIN_URL']
    ? new URL(process.env['BECOMUNA_ADMIN_URL'])
    : new URL(`postgresql:///${name}`);
  url.pathname = `/${name}`;
  const result = spawnSync(process.execPath, ['scripts/db-migrate.mjs'], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: url.toString(),
      BECOMUNA_ALLOW_DATABASE_MIGRATION: '1',
    },
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || 'migration failed');
  }
  return result.stdout;
};

const catalog = (name) =>
  psql(name, [
    '-At',
    '-c',
    `SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')=' || md5(p.prosrc)
       || '|' || has_function_privilege('becomuna_app',p.oid,'EXECUTE')
       || '|' || has_function_privilege('public',p.oid,'EXECUTE')
       || '|' || has_function_privilege('becomuna_generation_worker',p.oid,'EXECUTE')
       || '|' || coalesce(array_to_string(p.proconfig,','),'')
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'becomuna_auth'
     ORDER BY 1`,
  ]).trim();

recreate(fresh);
const first = migrate(fresh);
if (
  !first.includes('applied 0001-v047') ||
  !first.includes('applied 0002-api-foundation') ||
  !first.includes('applied 0003-request-context') ||
  !first.includes('applied 0004-identity-organizations') ||
  !first.includes('applied 0005-identity-binding') ||
  !first.includes('applied 0006-programs-enrollment') ||
  !first.includes('applied 0007-programs-integrity') ||
  !first.includes('applied 0008-programs-contracts') ||
  !first.includes('applied 0009-programs-permissions') ||
  !first.includes('applied 0010-commerce') ||
  !first.includes('applied 0011-ws04-learning') ||
  !first.includes('applied 0012-communications') ||
  !first.includes('applied 0013-ws05-conference-lifecycle') ||
  !first.includes('applied 0014-instruction-delivery') ||
  !first.includes('applied 0015-ws06-launch') ||
  !first.includes('applied 0016-phase02-closure') ||
  !first.includes('applied 0017-claim-consent-bind') ||
  !first.includes('applied 0018-integrity-closure') ||
  !first.includes('applied 0019-funding-index-alignment') ||
  !first.includes('applied 0020-file-platform') ||
  !first.includes('applied 0021-curriculum-file-delivery') ||
  !first.includes('applied 0022-versioned-site-media') ||
  !first.includes('applied 0023-site-media-delivery') ||
  !first.includes('applied 0024-file-maintenance-authority') ||
  !first.includes('applied 0025-native-curriculum-manifest') ||
  !first.includes('applied 0026-campaign-eligibility-alignment') ||
  !first.includes('applied 0027-operation-staff-placement') ||
  !first.includes('applied 0028-campaign-message-versions') ||
  !first.includes('applied 0029-learner-gradebook-access') ||
  !first.includes('applied 0030-campaign-dispatch') ||
  !first.includes('applied 0031-campaign-delivery-receipts') ||
  !first.includes('applied 0032-external-resources-meetings') ||
  !first.includes('applied 0033-protected-resource-access') ||
  !first.includes('applied 0034-shared-foundation-structure') ||
  !first.includes('applied 0035-operational-closure') ||
  !first.includes('applied 0036-reporting-foundation') ||
  !first.includes('applied 0037-db01-structural-integrity') ||
  !first.includes('applied 0038-db01-candidate-integrity') ||
  !first.includes('applied 0039-db01-field-trip-scope') ||
  !first.includes('applied 0040-joint03-guardian-website-consent') ||
  !first.includes('applied 0041-resource-grants-meeting-launch') ||
  !first.includes('applied 0042-personal-event-participation') ||
  !first.includes('applied 0043-personal-calendar') ||
  !first.includes('applied 0048-professional-profile-publication') ||
  !first.includes('applied 0053-reporting-runtime') ||
  !first.includes('applied 0054-native-access') ||
  !first.includes('applied 0055-attendance-operations') ||
  !first.includes('applied 0056-internal-communications') ||
  !first.includes('applied 0057-report-cards-credentials') ||
  !first.includes('applied 0058-enrollment-classroom-readback') ||
  !first.includes('applied 0059-academic-transcript-snapshot') ||
  !first.includes('applied 0060-workspace-site-scope') ||
  !first.includes('applied 0061-registration-readback') ||
  !first.includes('applied 0062-friendly-site-identity') ||
  !first.includes('applied 0063-managed-go-links') ||
  !first.includes('applied 0064-instruction-participant-scope') ||
  !first.includes('applied 0065-platform-role-catalog') ||
  !first.includes('applied 0066-generation-execution-accounting') ||
  !first.includes('applied 0067-knowledge-production') ||
  !first.includes('applied 0068-launch-foundation') ||
  !first.includes('applied 0069-site-operational-lifecycle') ||
  !first.includes('applied 0070-operational-scorecard') ||
  !first.includes('applied 0071-curriculum-marketplace') ||
  !first.includes('applied 0072-staff-invitation-withdrawal') ||
  !first.includes('applied 0073-personal-calendar-operations') ||
  !first.includes('applied 0074-ai-job-execution-durability')
) {
  throw new Error(`fresh migration did not apply every version:\n${first}`);
}
const second = migrate(fresh);
if (
  !second.includes('skipped 0001-v047') ||
  !second.includes('skipped 0002-api-foundation') ||
  !second.includes('skipped 0003-request-context') ||
  !second.includes('skipped 0004-identity-organizations') ||
  !second.includes('skipped 0005-identity-binding') ||
  !second.includes('skipped 0006-programs-enrollment') ||
  !second.includes('skipped 0007-programs-integrity') ||
  !second.includes('skipped 0008-programs-contracts') ||
  !second.includes('skipped 0009-programs-permissions') ||
  !second.includes('skipped 0010-commerce') ||
  !second.includes('skipped 0011-ws04-learning') ||
  !second.includes('skipped 0012-communications') ||
  !second.includes('skipped 0013-ws05-conference-lifecycle') ||
  !second.includes('skipped 0014-instruction-delivery') ||
  !second.includes('skipped 0015-ws06-launch') ||
  !second.includes('skipped 0016-phase02-closure') ||
  !second.includes('skipped 0017-claim-consent-bind') ||
  !second.includes('skipped 0018-integrity-closure') ||
  !second.includes('skipped 0019-funding-index-alignment') ||
  !second.includes('skipped 0020-file-platform') ||
  !second.includes('skipped 0021-curriculum-file-delivery') ||
  !second.includes('skipped 0022-versioned-site-media') ||
  !second.includes('skipped 0023-site-media-delivery') ||
  !second.includes('skipped 0024-file-maintenance-authority') ||
  !second.includes('skipped 0025-native-curriculum-manifest') ||
  !second.includes('skipped 0026-campaign-eligibility-alignment') ||
  !second.includes('skipped 0027-operation-staff-placement') ||
  !second.includes('skipped 0028-campaign-message-versions') ||
  !second.includes('skipped 0029-learner-gradebook-access') ||
  !second.includes('skipped 0030-campaign-dispatch') ||
  !second.includes('skipped 0031-campaign-delivery-receipts') ||
  !second.includes('skipped 0032-external-resources-meetings') ||
  !second.includes('skipped 0033-protected-resource-access') ||
  !second.includes('skipped 0034-shared-foundation-structure') ||
  !second.includes('skipped 0035-operational-closure') ||
  !second.includes('skipped 0036-reporting-foundation') ||
  !second.includes('skipped 0037-db01-structural-integrity') ||
  !second.includes('skipped 0038-db01-candidate-integrity') ||
  !second.includes('skipped 0039-db01-field-trip-scope') ||
  !second.includes('skipped 0040-joint03-guardian-website-consent') ||
  !second.includes('skipped 0041-resource-grants-meeting-launch') ||
  !second.includes('skipped 0042-personal-event-participation') ||
  !second.includes('skipped 0043-personal-calendar') ||
  !second.includes('skipped 0048-professional-profile-publication') ||
  !second.includes('skipped 0053-reporting-runtime') ||
  !second.includes('skipped 0054-native-access') ||
  !second.includes('skipped 0055-attendance-operations') ||
  !second.includes('skipped 0056-internal-communications') ||
  !second.includes('skipped 0057-report-cards-credentials') ||
  !second.includes('skipped 0058-enrollment-classroom-readback') ||
  !second.includes('skipped 0059-academic-transcript-snapshot') ||
  !second.includes('skipped 0060-workspace-site-scope') ||
  !second.includes('skipped 0061-registration-readback') ||
  !second.includes('skipped 0062-friendly-site-identity') ||
  !second.includes('skipped 0063-managed-go-links') ||
  !second.includes('skipped 0064-instruction-participant-scope') ||
  !second.includes('skipped 0065-platform-role-catalog') ||
  !second.includes('skipped 0066-generation-execution-accounting') ||
  !second.includes('skipped 0067-knowledge-production') ||
  !second.includes('skipped 0068-launch-foundation') ||
  !second.includes('skipped 0069-site-operational-lifecycle') ||
  !second.includes('skipped 0070-operational-scorecard') ||
  !second.includes('skipped 0071-curriculum-marketplace') ||
  !second.includes('skipped 0072-staff-invitation-withdrawal') ||
  !second.includes('skipped 0073-personal-calendar-operations') ||
  !second.includes('skipped 0074-ai-job-execution-durability')
) {
  throw new Error(`second migration did not skip every version:\n${second}`);
}
psql(fresh, [
  '-c',
  `UPDATE becomuna_migration_history SET schema_sha256 = 'tampered' WHERE version = '0002-api-foundation'`,
]);
let rejected = false;
try {
  migrate(fresh);
} catch (error) {
  rejected = String(error).includes('checksum mismatch');
}
if (!rejected) {
  throw new Error(
    'A tampered 0002 checksum was not rejected before execution.',
  );
}

recreate(upgraded);
psql(upgraded, ['-f', artifact]);
psql(upgraded, [
  '-c',
  `CREATE TABLE public.becomuna_migration_history (
     version text PRIMARY KEY,
     model_sha256 text NOT NULL,
     schema_sha256 text NOT NULL,
     applied_at timestamptz NOT NULL DEFAULT now(),
     applied_by text NOT NULL DEFAULT current_user
   );
   INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
   VALUES (
     '0001-v047',
     'e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8',
     '3b222904f400509731b68871c8216ae5675b4dd6a2068553c1ca4623e5b30192'
   );`,
]);
const upgrade = migrate(upgraded);
if (
  !upgrade.includes('skipped 0001-v047') ||
  !upgrade.includes('applied 0002-api-foundation') ||
  !upgrade.includes('applied 0003-request-context') ||
  !upgrade.includes('applied 0004-identity-organizations') ||
  !upgrade.includes('applied 0005-identity-binding') ||
  !upgrade.includes('applied 0006-programs-enrollment') ||
  !upgrade.includes('applied 0007-programs-integrity') ||
  !upgrade.includes('applied 0008-programs-contracts') ||
  !upgrade.includes('applied 0009-programs-permissions') ||
  !upgrade.includes('applied 0010-commerce') ||
  !upgrade.includes('applied 0011-ws04-learning') ||
  !upgrade.includes('applied 0012-communications') ||
  !upgrade.includes('applied 0013-ws05-conference-lifecycle') ||
  !upgrade.includes('applied 0014-instruction-delivery') ||
  !upgrade.includes('applied 0015-ws06-launch') ||
  !upgrade.includes('applied 0016-phase02-closure') ||
  !upgrade.includes('applied 0017-claim-consent-bind') ||
  !upgrade.includes('applied 0018-integrity-closure') ||
  !upgrade.includes('applied 0019-funding-index-alignment') ||
  !upgrade.includes('applied 0020-file-platform') ||
  !upgrade.includes('applied 0021-curriculum-file-delivery') ||
  !upgrade.includes('applied 0022-versioned-site-media') ||
  !upgrade.includes('applied 0023-site-media-delivery') ||
  !upgrade.includes('applied 0024-file-maintenance-authority') ||
  !upgrade.includes('applied 0025-native-curriculum-manifest') ||
  !upgrade.includes('applied 0026-campaign-eligibility-alignment') ||
  !upgrade.includes('applied 0027-operation-staff-placement') ||
  !upgrade.includes('applied 0028-campaign-message-versions') ||
  !upgrade.includes('applied 0029-learner-gradebook-access') ||
  !upgrade.includes('applied 0030-campaign-dispatch') ||
  !upgrade.includes('applied 0031-campaign-delivery-receipts') ||
  !upgrade.includes('applied 0032-external-resources-meetings') ||
  !upgrade.includes('applied 0033-protected-resource-access') ||
  !upgrade.includes('applied 0034-shared-foundation-structure') ||
  !upgrade.includes('applied 0035-operational-closure') ||
  !upgrade.includes('applied 0036-reporting-foundation') ||
  !upgrade.includes('applied 0037-db01-structural-integrity') ||
  !upgrade.includes('applied 0038-db01-candidate-integrity') ||
  !upgrade.includes('applied 0039-db01-field-trip-scope') ||
  !upgrade.includes('applied 0040-joint03-guardian-website-consent') ||
  !upgrade.includes('applied 0041-resource-grants-meeting-launch') ||
  !upgrade.includes('applied 0042-personal-event-participation') ||
  !upgrade.includes('applied 0043-personal-calendar') ||
  !upgrade.includes('applied 0048-professional-profile-publication') ||
  !upgrade.includes('applied 0053-reporting-runtime') ||
  !upgrade.includes('applied 0054-native-access') ||
  !upgrade.includes('applied 0055-attendance-operations') ||
  !upgrade.includes('applied 0056-internal-communications') ||
  !upgrade.includes('applied 0057-report-cards-credentials') ||
  !upgrade.includes('applied 0058-enrollment-classroom-readback') ||
  !upgrade.includes('applied 0059-academic-transcript-snapshot') ||
  !upgrade.includes('applied 0060-workspace-site-scope') ||
  !upgrade.includes('applied 0061-registration-readback') ||
  !upgrade.includes('applied 0062-friendly-site-identity') ||
  !upgrade.includes('applied 0063-managed-go-links') ||
  !upgrade.includes('applied 0064-instruction-participant-scope') ||
  !upgrade.includes('applied 0065-platform-role-catalog') ||
  !upgrade.includes('applied 0066-generation-execution-accounting') ||
  !upgrade.includes('applied 0067-knowledge-production') ||
  !upgrade.includes('applied 0068-launch-foundation') ||
  !upgrade.includes('applied 0069-site-operational-lifecycle') ||
  !upgrade.includes('applied 0070-operational-scorecard') ||
  !upgrade.includes('applied 0071-curriculum-marketplace') ||
  !upgrade.includes('applied 0072-staff-invitation-withdrawal') ||
  !upgrade.includes('applied 0073-personal-calendar-operations') ||
  !upgrade.includes('applied 0074-ai-job-execution-durability')
) {
  throw new Error(
    `upgrade did not keep 0001 and apply the forward migrations:\n${upgrade}`,
  );
}

recreate(compiled);
psql(compiled, ['-f', schema]);

const fileCatalog = (name) =>
  psql(name, [
    '-At',
    '-c',
    `SELECT table_name || ':' || column_name || ':' || data_type || ':' || is_nullable
     FROM information_schema.columns
     WHERE table_schema='public'
       AND table_name IN ('file_upload_intents','assignment_revision_assets')
     ORDER BY table_name, ordinal_position`,
  ]).trim();
const fileBaseline = fileCatalog(fresh);
if (
  !fileBaseline.includes('file_upload_intents:id:uuid:NO') ||
  !fileBaseline.includes('assignment_revision_assets:revision_id:uuid:NO') ||
  fileBaseline !== fileCatalog(upgraded) ||
  fileBaseline !== fileCatalog(compiled)
) {
  throw new Error('Fresh, upgraded and compiled file platform columns differ.');
}

const sharedCatalog = (name) =>
  psql(name, [
    '-At',
    '-c',
    `SELECT 'column|' || table_name || '|' || ordinal_position || '|' ||
          column_name || '|' || data_type || '|' || is_nullable || '|' ||
          coalesce(column_default,'')
       FROM information_schema.columns
       WHERE table_schema='public' AND table_name='asset_derivatives'
     UNION ALL
     SELECT 'constraint|' || conrelid::regclass::text || '|' || conname || '|' ||
          pg_get_constraintdef(oid)
       FROM pg_constraint
       WHERE conrelid IN ('public.asset_derivatives'::regclass,
                          'public.site_geographic_assignments'::regclass)
     UNION ALL
     SELECT 'index|' || indexdef FROM pg_indexes
       WHERE schemaname='public' AND indexname LIKE 'shared_search_%'
     UNION ALL
     SELECT 'trigger|' || pg_get_triggerdef(t.oid)
       FROM pg_trigger t
       WHERE t.tgrelid='public.asset_derivatives'::regclass AND NOT t.tgisinternal
     UNION ALL
     SELECT 'privacy|' || relrowsecurity || '|' || relforcerowsecurity || '|' ||
          has_table_privilege('becomuna_app',oid,'SELECT,INSERT,UPDATE,DELETE') || '|' ||
          EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='becomuna_api_runtime'
            AND has_table_privilege(r.oid,pg_class.oid,'SELECT,INSERT,UPDATE,DELETE'))
       FROM pg_class WHERE oid='public.asset_derivatives'::regclass
     ORDER BY 1`,
  ]).trim();
const sharedBaseline = sharedCatalog(fresh);
if (
  !sharedBaseline.includes('site_geo_assignment_no_overlap') ||
  !sharedBaseline.includes('privacy|true|false|false|false') ||
  sharedBaseline !== sharedCatalog(upgraded) ||
  sharedBaseline !== sharedCatalog(compiled)
) {
  throw new Error(
    'Shared foundation fresh, upgrade and compiled catalogs differ.',
  );
}

const reportingArtifact = fileURLToPath(
  new URL(
    '../packages/database/schema/reporting/catalog-fingerprints.sql',
    import.meta.url,
  ),
);
const reportingCatalog = (name) =>
  psql(name, ['-At', '-f', reportingArtifact]).trim();
const reportingBaseline = reportingCatalog(fresh);
if (
  !reportingBaseline.includes('becomuna_app|f|0|0') ||
  reportingBaseline !== reportingCatalog(upgraded) ||
  reportingBaseline !== reportingCatalog(compiled)
) {
  throw new Error('Reporting catalogs or private ACLs differ.');
}

// Generation, knowledge production and launch tables are identical and closed to
// ordinary roles.
const productionTables = [
  'generation_budgets',
  'generation_executions',
  'generation_runs',
  'generation_execution_attempts',
  'generation_run_dependencies',
  'generation_provider_models',
  'provider_connections',
  'knowledge_packages',
  'knowledge_package_revisions',
  'knowledge_package_revision_sources',
  'production_requirement_revisions',
  'production_candidates',
  'launch_workstreams',
  'launch_inputs',
  'launch_proposals',
  'launch_brief_revisions',
  'launch_decisions',
  'launch_output_links',
];
const productionNames = productionTables.map((name) => `'${name}'`).join(',');
const productionOids = productionTables
  .map((name) => `'public.${name}'::regclass`)
  .join(',');
const productionCatalog = (name) =>
  psql(name, [
    '-At',
    '-c',
    `SELECT 'column|' || table_name || '|' || ordinal_position || '|' ||
          column_name || '|' || data_type || '|' || is_nullable || '|' ||
          coalesce(column_default,'')
       FROM information_schema.columns
       WHERE table_schema='public'
         AND table_name IN (${productionNames})
     UNION ALL
     SELECT 'constraint|' || conrelid::regclass::text || '|' || conname || '|' ||
          pg_get_constraintdef(oid)
       FROM pg_constraint
       WHERE conrelid IN (${productionOids})
     UNION ALL
     SELECT 'index|' || indexdef FROM pg_indexes
       WHERE schemaname='public'
         AND tablename IN (${productionNames})
     UNION ALL
     SELECT 'trigger|' || pg_get_triggerdef(oid) FROM pg_trigger
       WHERE NOT tgisinternal AND tgrelid IN (${productionOids})
     UNION ALL
     SELECT 'privacy|' || relname || '|' || relrowsecurity || '|' ||
          has_table_privilege('becomuna_app',oid,'SELECT,INSERT,UPDATE,DELETE') || '|' ||
          has_table_privilege('becomuna_generation_worker',oid,'SELECT,INSERT,UPDATE,DELETE')
       FROM pg_class
       WHERE oid IN (${productionOids})
     ORDER BY 1`,
  ]).trim();
const productionBaseline = productionCatalog(fresh);
if (
  !productionBaseline.includes('generation_executions_budget_organization') ||
  productionTables.some(
    (name) => !productionBaseline.includes(`privacy|${name}|true|false|false`),
  ) ||
  !productionBaseline.includes('generation_execution_attempts_one_open') ||
  !productionBaseline.includes('generation_run_dependencies_immutable') ||
  !productionBaseline.includes('generation_execution_attempts_guard') ||
  !productionBaseline.includes(
    'provider_connections_generation_policy_format',
  ) ||
  !productionBaseline.includes('production_candidate_decided_once') ||
  !productionBaseline.includes('launch_decision_reconsidered_once') ||
  productionBaseline !== productionCatalog(upgraded) ||
  productionBaseline !== productionCatalog(compiled)
) {
  throw new Error(
    'Knowledge production fresh, upgrade and compiled catalogs differ.',
  );
}

// A clean schema must define the platform role, but must not grant it.
for (const name of [fresh, upgraded, compiled]) {
  const platformRole = psql(name, [
    '-At',
    '-c',
    `SELECT r.code || '|' || r.name || '|' ||
        (SELECT string_agg(p.code, ',' ORDER BY p.code)
         FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id
         WHERE rp.role_id=r.id) || '|' ||
        (SELECT count(*) FROM role_assignments ra WHERE ra.role_id=r.id)
       FROM roles r WHERE r.code='platform_operator'`,
  ]).trim();
  if (
    platformRole !==
    'platform_operator|Platform Super Administrator|administer_accounts,approve_site_launch,establish_organization,install_website_templates,manage_ask_settings|0'
  ) {
    throw new Error(
      `Unexpected platform role catalog or assignment in ${name}.`,
    );
  }
}

const freshCatalog = catalog(fresh);
const upgradeCatalog = catalog(upgraded);
const compiledCatalog = catalog(compiled);
if (freshCatalog !== upgradeCatalog || freshCatalog !== compiledCatalog) {
  throw new Error(
    'Fresh, upgraded, and compiled authorization catalogs differ.',
  );
}
for (const name of [fresh, upgraded, compiled]) {
  const exposed = psql(name, [
    '-At',
    '-c',
    `SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'becomuna_auth' AND has_function_privilege('public',p.oid,'EXECUTE')`,
  ]).trim();
  if (exposed !== '0') {
    throw new Error(`Unexpected PUBLIC function execution in ${name}`);
  }
}
let aborted = false;
try {
  psql(fresh, [
    '-c',
    `BEGIN;
     INSERT INTO public.becomuna_migration_history(version, model_sha256, schema_sha256)
     VALUES ('0004-rollback-probe', 'model', 'schema');
     CREATE FUNCTION becomuna_auth.rollback_probe() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$;
     SELECT 1/0;
     COMMIT;`,
  ]);
} catch (error) {
  aborted = String(error).includes('division by zero');
}
if (!aborted) {
  throw new Error('A failing forward change was not aborted.');
}
const leftover = psql(fresh, [
  '-At',
  '-c',
  `SELECT count(*) FROM public.becomuna_migration_history WHERE version = '0004-rollback-probe'`,
]).trim();
const probe = psql(fresh, [
  '-At',
  '-c',
  `SELECT to_regprocedure('becomuna_auth.rollback_probe()') IS NOT NULL`,
]).trim();
if (leftover !== '0' || probe !== 'f') {
  throw new Error(
    'A failing forward change left a ledger row or function behind.',
  );
}
process.stdout.write(
  'Fresh installation, historical upgrade, and compiled catalog match.\n',
);
