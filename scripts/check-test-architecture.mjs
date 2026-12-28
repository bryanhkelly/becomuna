import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

// Enforces docs/engineering/TEST-ARCHITECTURE-STANDARD.md.
// Ceilings only decrease: lower one in the change that removes the debt.

export const LAYERS = new Set([
  'infrastructure_bootstrap',
  'database_integrity',
  'database_function',
  'api_integration',
  'business_workflow',
]);

// Database scenarios still narrating business workflows in SQL. No additions.
export const SQL_WORKFLOW_DEBT = new Set([
  'packages/database/schema/scenarios/cross_domain.sql',
  'packages/database/schema/scenarios/session_assessment_reporting.sql',
  'packages/database/schema/scenarios/persona_operations.sql',
  'packages/database/schema/scenarios/delivery_lifecycle.sql',
]);

// Raw business writes (INSERT, UPDATE, DELETE) allowed per file. New files: 0.
export const RAW_WRITE_CEILINGS = {
  'apps/api/tests/integration/account-security-devices.test.ts': 11,
  'apps/api/tests/integration/account-self-service.test.ts': 9,
  'apps/api/tests/integration/account-session-administration.test.ts': 5,
  'apps/api/tests/integration/ai-execution-crash-windows.test.ts': 2,
  'apps/api/tests/integration/ai-execution-durable-runtime.test.ts': 15,
  'apps/api/tests/integration/commerce-hosted-checkout.test.ts': 6,
  'apps/api/tests/integration/commerce-lifecycle.test.ts': 8,
  'apps/api/tests/integration/communications-journeys.test.ts': 13,
  'apps/api/tests/integration/curriculum-plan-import.test.ts': 2,
  'apps/api/tests/integration/family-materials.test.ts': 15,
  'apps/api/tests/integration/family-tutoring.test.ts': 19,
  'apps/api/tests/integration/fixtures/instruction_delivery.sql': 20,
  'apps/api/tests/integration/fixtures/native_access_candidate.sql': 2,
  'apps/api/tests/integration/instruction-delivery.test.ts': 3,
  'apps/api/tests/integration/integrity-closure.test.ts': 3,
  'apps/api/tests/integration/knowledge-generation-dispatch.test.ts': 3,
  'apps/api/tests/integration/launch-approval.test.ts': 1,
  'apps/api/tests/integration/launch-conversation.test.ts': 7,
  'apps/api/tests/integration/launch-workflows.test.ts': 23,
  'apps/api/tests/integration/launch-workspace.test.ts': 4,
  'apps/api/tests/integration/learning-journeys.test.ts': 26,
  'apps/api/tests/integration/marketplace-sites.test.ts': 8,
  'apps/api/tests/integration/my-sites.test.ts': 1,
  'apps/api/tests/integration/organization-curriculum.test.ts': 6,
  'apps/api/tests/integration/organization-journeys.test.ts': 9,
  'apps/api/tests/integration/phase02-closure.test.ts': 6,
  'apps/api/tests/integration/private-messages.test.ts': 20,
  'apps/api/tests/integration/product-activity-round-trip.test.ts': 5,
  'apps/api/tests/integration/program-configuration.test.ts': 15,
  'apps/api/tests/integration/program-record-measures.test.ts': 5,
  'apps/api/tests/integration/programs-enrollment.test.ts': 6,
  'apps/api/tests/integration/reference-workflows.test.ts': 79,
  'apps/api/tests/integration/session-activity-recording.test.ts': 6,
  'apps/api/tests/integration/session-security.test.ts': 10,
  'apps/api/tests/integration/shcu-setup.test.ts': 4,
  'apps/api/tests/integration/site-compliance-documents.test.ts': 2,
  'apps/api/tests/integration/site-setup-details.test.ts': 1,
  'apps/api/tests/integration/website-template-install.test.ts': 8,
  'packages/database/schema/fixtures/api_foundation_seed.sql': 64,
};

// Suites that still create their own database instead of using
// support/disposable-api.ts. Entries only leave; no additions.
export const OWN_HARNESS_DEBT = new Set([
  'apps/api/tests/integration/account-security-devices.test.ts',
  'apps/api/tests/integration/account-self-service.test.ts',
  'apps/api/tests/integration/account-session-administration.test.ts',
  'apps/api/tests/integration/ai-execution-crash-windows.test.ts',
  'apps/api/tests/integration/ai-execution-durable-runtime.test.ts',
  'apps/api/tests/integration/curriculum-plan-import.test.ts',
  'apps/api/tests/integration/family-materials.test.ts',
  'apps/api/tests/integration/family-tutoring.test.ts',
  'apps/api/tests/integration/knowledge-generation-dispatch.test.ts',
  'apps/api/tests/integration/launch-approval.test.ts',
  'apps/api/tests/integration/launch-studio-shared-facts.test.ts',
  'apps/api/tests/integration/marketplace-sites.test.ts',
  'apps/api/tests/integration/my-sites.test.ts',
  'apps/api/tests/integration/organization-curriculum.test.ts',
  'apps/api/tests/integration/private-messages.test.ts',
  'apps/api/tests/integration/product-activity-round-trip.test.ts',
  'apps/api/tests/integration/program-configuration.test.ts',
  'apps/api/tests/integration/program-record-measures.test.ts',
  'apps/api/tests/integration/session-activity-recording.test.ts',
  'apps/api/tests/integration/session-security.test.ts',
  'apps/api/tests/integration/site-compliance-documents.test.ts',
  'apps/api/tests/integration/site-setup-details.test.ts',
  'apps/api/tests/integration/site-signup.test.ts',
]);

export const FORBIDDEN_DATA_ACCESS = [
  'drizzle-orm',
  'drizzle-kit',
  'prisma',
  '@prisma/client',
  'typeorm',
  'sequelize',
  'knex',
  'kysely',
  '@mikro-orm/core',
];

const RAW_WRITE =
  /\b(INSERT\s+INTO|UPDATE\s+[a-z_."]+\s+SET|DELETE\s+FROM)\b/gi;
const OWN_HARNESS =
  /^(?:export )?(?:async )?function (?:resetDatabase|assertDisposable)\b|generateKeyPair\(|CREATE DATABASE/m;
const TEST_BRANCH =
  /NODE_ENV\s*===?\s*['"]test['"]|['"]test['"]\s*===?\s*[\w.]*NODE_ENV/;

export function rawWrites(text) {
  return (text.match(RAW_WRITE) ?? []).length;
}

export function ownsHarness(text) {
  return OWN_HARNESS.test(text);
}

function walk(directory, accept, files = []) {
  for (const name of readdirSync(directory)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) {
      continue;
    }
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      walk(path, accept, files);
    } else if (accept(name)) {
      files.push(path);
    }
  }
  return files;
}

export function scenarioFilesRun(runner) {
  const files = new Set();
  for (const match of runner.matchAll(
    /"(scenarios|candidates|closure)"\s*\/\s*"([^"]+\.sql)"/g,
  )) {
    files.add(`packages/database/schema/${match[1]}/${match[2]}`);
  }
  return files;
}

export function checkTestArchitecture(root) {
  const errors = [];
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const inventory = JSON.parse(read('docs/engineering/test-inventory.json'));

  const scenarios = new Map();
  for (const entry of inventory.scenarios) {
    if (!LAYERS.has(entry.layer)) {
      errors.push(`${entry.path}: unknown layer ${entry.layer}`);
    }
    if (!existsSync(join(root, entry.path))) {
      errors.push(`${entry.path}: listed in the inventory but missing`);
    }
    if (
      entry.layer === 'business_workflow' &&
      !SQL_WORKFLOW_DEBT.has(entry.path)
    ) {
      errors.push(
        `${entry.path}: business workflows run through the API and SDK, not SQL scenarios`,
      );
    }
    if (
      SQL_WORKFLOW_DEBT.has(entry.path) &&
      entry.layer !== 'business_workflow'
    ) {
      errors.push(
        `${entry.path}: reclassified; remove it from SQL_WORKFLOW_DEBT in the same change`,
      );
    }
    scenarios.set(entry.path, entry);
  }
  for (const path of SQL_WORKFLOW_DEBT) {
    if (!scenarios.has(path)) {
      errors.push(
        `${path}: workflow debt resolved; remove it from SQL_WORKFLOW_DEBT`,
      );
    }
  }
  const run = scenarioFilesRun(
    read('packages/database/schema/run_scenarios.py'),
  );
  const scenarioDirectory = join(root, 'packages/database/schema/scenarios');
  for (const name of readdirSync(scenarioDirectory)) {
    if (name.endsWith('.sql')) {
      run.add(`packages/database/schema/scenarios/${name}`);
    }
  }
  for (const path of run) {
    if (!scenarios.has(path)) {
      errors.push(
        `${path}: classify it in docs/engineering/test-inventory.json`,
      );
    }
  }

  const suites = new Map(
    inventory.apiSuites.map((entry) => [entry.path, entry]),
  );
  const integration = join(root, 'apps/api/tests/integration');
  for (const file of walk(integration, (name) => name.endsWith('.test.ts'))) {
    const path = relative(root, file).replaceAll('\\', '/');
    const entry = suites.get(path);
    if (!entry) {
      errors.push(
        `${path}: classify it in docs/engineering/test-inventory.json`,
      );
    } else if (
      !LAYERS.has(entry.layer) ||
      entry.layer === 'database_integrity'
    ) {
      errors.push(`${path}: invalid layer ${entry.layer} for an API suite`);
    }
    const text = readFileSync(file, 'utf8');
    if (ownsHarness(text) && !OWN_HARNESS_DEBT.has(path)) {
      errors.push(
        `${path}: use support/disposable-api.ts instead of a local database, reset or identity provider`,
      );
    }
    if (!ownsHarness(text) && OWN_HARNESS_DEBT.has(path)) {
      errors.push(
        `${path}: uses the shared harness; remove it from OWN_HARNESS_DEBT`,
      );
    }
  }
  const counted = [
    ...walk(
      integration,
      (name) => name.endsWith('.ts') || name.endsWith('.sql'),
    ),
    join(root, 'packages/database/schema/fixtures/api_foundation_seed.sql'),
  ];
  for (const file of counted) {
    const path = relative(root, file).replaceAll('\\', '/');
    if (path.startsWith('apps/api/tests/integration/support/')) {
      continue;
    }
    const count = rawWrites(readFileSync(file, 'utf8'));
    const ceiling = RAW_WRITE_CEILINGS[path] ?? 0;
    if (count > ceiling) {
      errors.push(
        `${path}: ${count} raw business writes exceed ${ceiling}; create state through the SDK and shared builders`,
      );
    } else if (count < ceiling) {
      errors.push(
        `${path}: ${count} raw writes; lower its ceiling from ${ceiling}`,
      );
    }
  }

  const manifests = walk(root, (name) => name === 'package.json');
  for (const file of manifests) {
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    for (const field of [
      'dependencies',
      'devDependencies',
      'peerDependencies',
    ]) {
      for (const name of Object.keys(manifest[field] ?? {})) {
        if (FORBIDDEN_DATA_ACCESS.includes(name)) {
          errors.push(
            `${relative(root, file)}: ${name} adds a parallel data-access layer`,
          );
        }
      }
    }
  }
  const sources = [
    ...walk(join(root, 'apps'), (name) => /\.(ts|tsx|mts|mjs)$/.test(name)),
    ...walk(join(root, 'packages'), (name) => /\.(ts|tsx|mts|mjs)$/.test(name)),
  ];
  for (const file of sources) {
    const path = relative(root, file).replaceAll('\\', '/');
    const text = readFileSync(file, 'utf8');
    for (const name of FORBIDDEN_DATA_ACCESS) {
      if (text.includes(`from '${name}`) || text.includes(`require('${name}`)) {
        errors.push(`${path}: imports ${name}, a parallel data-access layer`);
      }
    }
    if (
      path.startsWith('apps/') &&
      path.includes('/src/') &&
      TEST_BRANCH.test(text)
    ) {
      errors.push(
        `${path}: product code must not branch on a test environment`,
      );
    }
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const errors = checkTestArchitecture(root);
  if (errors.length > 0) {
    for (const error of errors) {
      process.stderr.write(`ERROR ${error}\n`);
    }
    process.exit(1);
  }
  process.stdout.write('Test architecture check passed.\n');
}
