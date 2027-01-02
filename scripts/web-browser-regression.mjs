import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';
import {
  createBecomunaClient,
  parseResourceSegment,
} from '../packages/sdk/dist/index.js';
import { chromium } from 'playwright';
import { openSyntheticNativeSession } from './synthetic-native-session.mjs';
import {
  syntheticNativeEmail,
  syntheticNativePersonas,
} from './synthetic-native-personas.mjs';
import { admissionQuestionsJourney } from './admission-questions-browser-journey.mjs';
import { programSettingsJourney } from './program-settings-browser-journey.mjs';
import { seedClassroomConnectBrowser } from './classroom-connect-browser-seed.mjs';
import {
  blockingImpacts,
  checkAccessibility,
  describeFindings,
} from './accessibility-check.mjs';
import { runGradebookJourney } from './gradebook-browser-journey.mjs';
import { runCredentialJourney } from './credential-browser-journey.mjs';
import { runGraduationJourney } from './graduation-browser-journey.mjs';
import { runJoinAndShareJourney } from './join-and-share-browser-journey.mjs';
import { runMinorAccountsJourney } from './minor-accounts-browser-journey.mjs';
import { runProgramPathwayJourney } from './program-pathway-browser-journey.mjs';
import { runLocationJourney } from './location-browser-journey.mjs';
import { runWebsiteFileJourney } from './website-file-browser-journey.mjs';

// Reuse the migrated, seeded CI database and the shared native-auth fixtures.
// Never run against a deployment or a shared database.
assert.equal(process.env.BECOMUNA_DISPOSABLE, '1');
const owner = new URL(process.env.MIGRATION_DATABASE_URL || '');
assert.ok(['localhost', '127.0.0.1'].includes(owner.hostname));
assert.equal(owner.pathname, '/becomuna_test_migration');
assert.equal(owner.username, 'postgres');
assert.equal(owner.port || '5432', '5432');

const apiUrl = 'http://127.0.0.1:3418';
const webUrl = 'http://127.0.0.1:4173';
const evidence = '/tmp/becomuna-brentwood-browser';
const attendanceSessionId = '1000000c-0000-4000-8000-000000000002';
const classroomPlanOccurrenceId = '1000000d-0000-4000-8000-000000000061';
const classroomConnectOccurrenceId = '1000000d-0000-4000-8000-000000000031';
/** @type {string} */
let classroomConnectRunId = '1000000d-0000-4000-8000-000000000050';
const classroomPrimarySupervisionStaffId =
  '1000000d-0000-4000-8000-000000000041';
const classroomHandoffOccurrenceId = '1000000d-0000-4000-8000-000000000081';
const classroomHandoffPrimaryId = '1000000d-0000-4000-8000-000000000087';
const classroomHandoffBackupId = '1000000d-0000-4000-8000-000000000088';
const classroomCancelOccurrenceId = '1000000d-0000-4000-8000-000000000065';
const classroomConnectClassId = '1000000d-0000-4000-8000-000000000001';
const classroomSupervisionBlockId = '1000000d-0000-4000-8000-000000000040';
const classroomActivityTitle = 'Browser check-in';
const classroomActivityPrompt = 'Where are you learning today?';
const classroomPollChoices = 'Harbor Hall\nAt home';
/** @type {string | undefined} */
let classroomJoinLink;
const runtimePassword = randomBytes(24).toString('hex');
const accessCode = randomBytes(24).toString('hex');
const runtime = new URL(owner);
runtime.username = 'becomuna_api_runtime';
runtime.password = runtimePassword;
const fixtureEnv = {
  ...process.env,
  BECOMUNA_ALLOW_SYNTHETIC_BOOTSTRAP: '1',
  BECOMUNA_BOOTSTRAP_DB_HOST: owner.hostname,
  BECOMUNA_BOOTSTRAP_DB_NAME: 'becomuna_test_migration',
  BECOMUNA_BOOTSTRAP_DB_OWNER: 'postgres',
  BECOMUNA_SYNTHETIC_BOOTSTRAP_SECRET: randomBytes(32).toString('hex'),
  BECOMUNA_SYNTHETIC_ACCESS_CODE: accessCode,
  BECOMUNA_SYNTHETIC_API_URL: apiUrl,
};

// Match the restricted runtime role setup in the canonical API integration suite.
mkdirSync(evidence, { recursive: true });
execFileSync('psql', ['-d', owner.toString(), '-v', 'ON_ERROR_STOP=1', '-X'], {
  input: `DO $$ BEGIN
      CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${runtimePassword}'
        NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
    EXCEPTION WHEN duplicate_object THEN
      ALTER ROLE becomuna_api_runtime PASSWORD '${runtimePassword}'
        NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
    END $$;
    GRANT becomuna_app TO becomuna_api_runtime;
    GRANT becomuna_api_media TO becomuna_api_runtime WITH INHERIT FALSE, SET TRUE;
    GRANT CONNECT ON DATABASE becomuna_test_migration TO becomuna_api_runtime;`,
  stdio: ['pipe', 'inherit', 'inherit'],
});

// The address bar shows names and short ids; these read it back as UUIDs.
const claimedSites = new Map();
const recordId = (segment) => parseResourceSegment(segment)?.id ?? segment;
function appPath(url) {
  const claimed = /^\/o\/([^/]+\/[^/]+)(\/.*)$/.exec(url.pathname);
  const site = claimed && claimedSites.get(claimed[1]);
  if (!site) return url.pathname.split('/').map(recordId).join('/');
  const page = claimed[2].split('/').map(recordId).join('/');
  const operation = /^\/(website|launches)(\/|$)/.test(page)
    ? `/operations/${site.operationId}`
    : '';
  return `/organizations/${site.organizationId}${operation}/sites/${site.siteId}${page}`;
}
const opens = (path) => (url) => appPath(url) === path;

const children = [];
const coverage = [];
const accessibility = [];
const adaptations = [];
function start(args, env, cwd) {
  const child = spawn(process.execPath, args, {
    env,
    cwd,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  children.push(child);
  return child;
}

async function ready(url, child) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    assert.equal(child.exitCode, null, 'Server exited before readiness.');
    try {
      if ((await globalThis.fetch(url)).ok) return;
    } catch {
      // The real server is still starting.
    }
    await delay(100);
  }
  throw new Error('Server did not become ready: ' + url);
}

function fixture(script) {
  execFileSync(process.execPath, [script], {
    env: fixtureEnv,
    stdio: 'inherit',
  });
}

async function inspect(page, label, width) {
  await page.setViewportSize({ width, height: 900 });
  await page.locator('main').first().waitFor({ state: 'visible' });
  await page.locator('main h1').first().waitFor({ state: 'visible' });
  await page.evaluate(() => globalThis.document.fonts.ready);
  await page.evaluate(
    () => new Promise((resolve) => globalThis.requestAnimationFrame(resolve)),
  );
  const layout = await page.evaluate(() => ({
    mainCount: globalThis.document.querySelectorAll('main').length,
    headingCount: globalThis.document.querySelectorAll('main h1').length,
    width: globalThis.document.documentElement.clientWidth,
    scrollWidth: globalThis.document.documentElement.scrollWidth,
  }));
  assert.equal(layout.mainCount, 1, label + ': main landmark');
  assert.equal(layout.headingCount, 1, label + ': page heading');
  assert.ok(
    layout.scrollWidth <= layout.width + 1,
    label + ': horizontal overflow at ' + width,
  );
  // Collected across the whole run and judged at its end, so one run names
  // every page that needs work.
  const { findings } = await checkAccessibility(page, label, width);
  accessibility.push(...findings);
}

// Records a birth date that shows an adult, on the person record's Access tab.
async function addAdultProfile(page) {
  const existing = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Save profile' }) });
  const added = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Add program profile' }) });
  await added.waitFor();
  const correct = (await existing.count()) > 0;
  const form = correct ? existing.first() : added;
  await form.getByRole('textbox', { name: /^Birth date/ }).fill('1985-04-12');
  await form
    .getByRole('button', {
      name: correct ? 'Save profile' : 'Add program profile',
    })
    .click();
  await page
    .getByText(correct ? 'Profile updated.' : 'Program profile added.')
    .waitFor();
}

// Opens the production web app as an already opened synthetic native session.
async function signedInPage(context, opened, organizationId) {
  const page = await context.newPage();
  await page.goto(webUrl);
  await page.evaluate(
    ({ credential, configuration }) => {
      globalThis.sessionStorage.setItem('becomuna.app.token', credential);
      globalThis.localStorage.setItem(
        'becomuna.app.context',
        JSON.stringify(configuration),
      );
    },
    {
      credential: opened.credentials.accessToken(),
      configuration: {
        baseUrl: apiUrl,
        organizationId:
          organizationId || opened.session.workspace.organizationId || '',
        operationId: opened.session.workspace.operationId || '',
        siteId: opened.session.workspace.siteId || '',
      },
    },
  );
  return page;
}

// Records a learner's room check-in or check-out from the Brentwood room
// roster and waits for the server-accepted state.
function roomRosterRow(page, learnerName) {
  return page
    .getByRole('table')
    .filter({ hasText: 'Room presence, not attendance.' })
    .getByRole('row')
    .filter({ hasText: learnerName });
}

async function recordRoomPresence(page, learnerName, action) {
  const row = roomRosterRow(page, learnerName);
  const path =
    action === 'Check in' ? '/presence/check-in' : '/presence/check-out';
  const accepted = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname ===
        `/api/v1/supervision-blocks/${classroomSupervisionBlockId}${path}`,
  );
  let response;
  try {
    await row
      .getByRole('button', { name: new RegExp(`^${action}`) })
      .click({ timeout: 20_000 });
    response = await accepted;
  } catch (error) {
    mkdirSync(evidence, { recursive: true });
    await page.screenshot({
      path: `${evidence}/room-presence-${action.replace(' ', '-')}.png`,
      fullPage: true,
    });
    throw error;
  }
  assert.equal(response.status(), 200, await response.text());
  await row
    .getByText(action === 'Check in' ? 'Here' : 'Departed', { exact: true })
    .waitFor();
  return row;
}

// Reads the canonical room roster entry for one learner.
async function recordDuty(page, name, supervisionStaffId) {
  const recorded = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname ===
        `/api/v1/supervision-assignments/${supervisionStaffId}/duty`,
  );
  await page.getByRole('button', { name, exact: true }).click();
  assert.equal((await recorded).status(), 200);
}

function roomSupervisorRecord(organizationId) {
  const facilitator = syntheticNativePersonas.find(
    (item) => item.key === 'facilitator',
  );
  return `/organizations/${organizationId}/people/${facilitator.personId}?section=teaching`;
}

// A manager approves the facilitator to supervise rooms for a few days, is
// told that it ends soon, and renews it. Duty check-in then relies on it.
async function approveRoomSupervisor(organizationId) {
  const manager = await openSyntheticNativeSession({
    personaKey: 'platform-administrator',
    organizationId,
    baseUrl: apiUrl,
    accessCode,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await signedInPage(context, manager, organizationId);
  try {
    await page.goto(
      new URL(roomSupervisorRecord(organizationId), webUrl).toString(),
    );
    await assertWorkspace(page);
    const rooms = page.getByRole('list', { name: /^Room supervision for / });
    await rooms.getByText('Not approved', { exact: true }).waitFor();
    for (const [action, days, status] of [
      ['Approve', 7, 'Ends soon'],
      ['Renew', 90, 'Approved'],
    ]) {
      await rooms
        .getByLabel(/^Approved until/)
        .fill(toDatetimeLocal(Date.now() + days * 86_400_000));
      const saved = page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          new URL(response.url()).pathname.endsWith('/room-supervision'),
      );
      await rooms
        .getByRole('button', { name: new RegExp(`^${action} for `) })
        .click();
      const response = await saved;
      assert.equal(response.status(), 200, await response.text());
      await rooms.getByText(status, { exact: true }).waitFor();
    }
    await rooms
      .getByRole('button', { name: /^Renew for / })
      .waitFor({ state: 'detached' });
    for (const width of [390, 1440]) {
      await inspect(page, 'manager room supervision', width);
    }
  } catch (error) {
    mkdirSync(evidence, { recursive: true });
    await page.screenshot({
      path: evidence + '/room-supervision.png',
      fullPage: true,
    });
    throw error;
  } finally {
    await context.close();
  }
}

// Opening and finishing a run each ask for confirmation in a dialog whose
// confirming button repeats the command's name.
async function confirmRunCommand(page, name) {
  await page.getByRole('button', { name, exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name, exact: true })
    .click();
}

function toDatetimeLocal(iso) {
  const d = new Date(iso);
  const pad = (value) => String(value).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function rosterEntry(opened, givenName) {
  const roster = await opened.client.GET(
    '/api/v1/supervision-blocks/{blockId}/presence/roster',
    {
      params: {
        path: { blockId: classroomSupervisionBlockId },
        query: { limit: 99 },
      },
    },
  );
  assert.equal(roster.response.status, 200);
  const entry = roster.data?.items.find((item) => item.givenName === givenName);
  assert.ok(entry, `${givenName} is on the room roster`);
  return entry;
}

async function inspectAdaptations(page, label, evidenceKey) {
  const original = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return ['data-theme', 'data-density', 'dir'].map((name) => ({
      name,
      value: root.getAttribute(name),
    }));
  });
  try {
    for (const mode of [
      {
        name: 'dark',
        theme: 'dark',
        density: 'standard',
        dir: 'ltr',
        forced: 'none',
      },
      {
        name: 'compact',
        theme: 'light',
        density: 'compact',
        dir: 'ltr',
        forced: 'none',
      },
      {
        name: 'rtl',
        theme: 'light',
        density: 'standard',
        dir: 'rtl',
        forced: 'none',
      },
      {
        name: 'forced-colors',
        theme: 'light',
        density: 'standard',
        dir: 'ltr',
        forced: 'active',
      },
    ]) {
      await page.emulateMedia({
        colorScheme: mode.theme,
        forcedColors: mode.forced,
        reducedMotion: 'reduce',
      });
      await page.evaluate(({ theme, density, dir }) => {
        const root = globalThis.document.documentElement;
        root.setAttribute('data-theme', theme);
        root.setAttribute('data-density', density);
        root.setAttribute('dir', dir);
      }, mode);
      for (const width of [320, 1280]) {
        await inspect(page, label + ' ' + mode.name, width);
        const filename = evidenceKey + '-' + mode.name + '-' + width + '.png';
        await page.screenshot({
          path: evidence + '/' + filename,
          fullPage: true,
          animations: 'disabled',
        });
        adaptations.push({ label, mode: mode.name, width, filename });
      }
    }
  } finally {
    await page.evaluate((attributes) => {
      const root = globalThis.document.documentElement;
      for (const { name, value } of attributes) {
        if (value === null) root.removeAttribute(name);
        else root.setAttribute(name, value);
      }
    }, original);
    await page.emulateMedia({
      colorScheme: null,
      forcedColors: null,
      reducedMotion: null,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
}

function accountMenuTrigger(page) {
  return page.getByRole('button', { name: /Account menu for / });
}

async function chooseAccountMenuItem(page, name) {
  await accountMenuTrigger(page).click();
  await page
    .getByRole('menu', { name: 'Account menu' })
    .getByRole('menuitem', { name, exact: true })
    .click();
}

// Role invitations are listed in Settings, under My organizations.
async function openRoleInvitations(page) {
  await chooseAccountMenuItem(page, 'Settings');
  await page
    .getByRole('link', { name: /^My organizations/ })
    .first()
    .click();
  await page.getByRole('heading', { name: 'Role invitations' }).waitFor();
  await page
    .getByRole('link', {
      name: /^(Review and accept|Enter an invitation reference)$/,
    })
    .click();
}

async function assertWorkspace(page) {
  await page.locator('[data-product-shell]').waitFor({ state: 'visible' });
  await accountMenuTrigger(page).waitFor();
}

let browser;
try {
  const vite = fileURLToPath(
    new URL('../node_modules/vite/bin/vite.js', import.meta.url),
  );
  const web = start(
    [vite, 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'],
    { ...process.env, VITE_API_BASE_URL: apiUrl },
    'apps/web',
  );
  await ready(webUrl, web);
  // Everything below runs under the policy production sends.
  assert.match(
    (await globalThis.fetch(webUrl)).headers.get('content-security-policy') ??
      '',
    /script-src 'self';/,
  );
  browser = await chromium.launch({ headless: true });

  // Retain real production sign-in evidence even when backend readiness fails.
  const anonymous = await browser.newContext();
  try {
    const page = await anonymous.newPage();
    await page.goto(webUrl);
    await page.getByRole('heading', { name: 'Sign in to Becomuna' }).waitFor();
    for (const width of [320, 390, 768, 1280, 1440]) {
      await inspect(page, 'Native sign-in', width);
      await page.screenshot({
        path: evidence + '/sign-in-' + width + '.png',
        fullPage: true,
      });
    }
    await inspectAdaptations(page, 'Native sign-in', 'sign-in');
    await page
      .getByRole('link', { name: 'Accept an invitation', exact: true })
      .click();
    await page
      .getByRole('heading', { name: 'Accept an invitation', exact: true })
      .waitFor();
    await page.getByLabel('Invitation code').waitFor();
    // The rules are stated before submitting, and a refusal lands on its field.
    const chosen = page.getByLabel('Choose a password');
    const repeated = page.getByLabel('Confirm password');
    const lengthRule = page.locator('li[data-met]', {
      hasText: 'At least 12 characters',
    });
    await lengthRule.waitFor();
    await page.getByLabel('Invitation code').fill('x'.repeat(32));
    await chosen.fill('eleven-char');
    await repeated.fill('eleven-char');
    await page
      .getByRole('button', { name: 'Accept access invitation' })
      .click();
    await page
      .locator('[role="alert"]', { hasText: 'Use at least 12 characters.' })
      .first()
      .waitFor();
    assert.equal(await chosen.getAttribute('aria-invalid'), 'true');
    assert.equal(await lengthRule.getAttribute('data-met'), 'false');
    await chosen.fill('twelve-chars');
    assert.equal(await lengthRule.getAttribute('data-met'), 'true');
    await page.screenshot({
      path: evidence + '/accept-invitation.png',
      fullPage: true,
    });
    // A new person can found a site from the sign-in page.
    await page.getByRole('button', { name: 'Back to sign in' }).click();
    await page.getByRole('heading', { name: 'Sign in to Becomuna' }).waitFor();
    await page
      .getByRole('link', { name: 'Create a site', exact: true })
      .click();
    await page.waitForURL(new URL('/site/new', webUrl).toString());
    await page
      .getByRole('heading', { name: 'Create your site', exact: true })
      .waitFor();
    await page.getByLabel('Site name').waitFor();
    await page.getByRole('radio', { name: /Online/ }).check();
    await page.getByRole('button', { name: 'Email me a code' }).waitFor();
    await inspect(page, 'Site sign-up', 390);
    await page.screenshot({
      path: evidence + '/site-sign-up.png',
      fullPage: true,
    });
    coverage.push({ persona: 'anonymous', destination: '/site/new' });
    // Privacy, terms and help are linked from account access and readable
    // without signing in.
    await page
      .getByRole('navigation', { name: 'Account help' })
      .getByRole('link', { name: 'Privacy', exact: true })
      .click();
    await page.waitForURL(new URL('/privacy', webUrl).toString());
    await page
      .getByRole('heading', { level: 1, name: 'Privacy notice' })
      .waitFor();
    await inspect(page, 'Privacy notice', 390);
    await page.screenshot({
      path: evidence + '/privacy-notice.png',
      fullPage: true,
    });
    await page.getByRole('link', { name: 'Terms of use', exact: true }).click();
    await page.waitForURL(new URL('/terms', webUrl).toString());
    await page
      .getByRole('heading', { level: 1, name: 'Terms of use' })
      .waitFor();
    await page
      .getByRole('link', { name: 'Help with your account', exact: true })
      .click();
    await page.waitForURL(new URL('/help', webUrl).toString());
    await page
      .getByRole('heading', { level: 1, name: 'Help with your account' })
      .waitFor();
    await inspect(page, 'Account help', 1280);
    await page
      .getByRole('link', { name: 'Back to sign in', exact: true })
      .click();
    await page.getByRole('heading', { name: 'Sign in to Becomuna' }).waitFor();
    for (const destination of ['/privacy', '/terms', '/help'])
      coverage.push({ persona: 'anonymous', destination });
    coverage.push({ persona: 'anonymous', destination: '/' });
    process.stdout.write('Production sign-in layout checks passed.\n');
  } finally {
    await anonymous.close();
  }

  fixture('scripts/bootstrap-synthetic-administrator.mjs');
  const apiEnv = {
    ...process.env,
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '3418',
    LOG_LEVEL: 'fatal',
    DATABASE_URL: runtime.toString(),
    DATABASE_NAME: 'becomuna_test_migration',
    RUNTIME_ROLE: 'becomuna_api_runtime',
    APP_ROLE: 'becomuna_app',
    CORS_ORIGINS: webUrl,
    // A synthetic LiveKit project. Nothing answers at this address.
    LIVEKIT_URL: 'wss://media.test.invalid/',
    LIVEKIT_API_KEY: 'browser-regression-key',
    LIVEKIT_API_SECRET: 'browser-regression-secret-0123456789abcdef',
  };
  const api = start(['apps/api/dist/index.js'], apiEnv, process.cwd());
  await ready(apiUrl + '/api/v1/health/ready', api);
  // The same API and database with email, which goes to a local file.
  const startEmailApi = async (env) => {
    const emailApi = start(
      [
        '--import',
        './scripts/synthetic-email-provider.mjs',
        'apps/api/dist/index.js',
      ],
      { ...apiEnv, PORT: '3419', ...env },
      process.cwd(),
    );
    const url = 'http://127.0.0.1:3419';
    await ready(url + '/api/v1/health/ready', emailApi);
    return url;
  };
  fixture('scripts/accept-synthetic-administrator.mjs');
  execFileSync(
    'psql',
    [
      '-d',
      owner.toString(),
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-f',
      'packages/database/schema/fixtures/study_groups_browser.sql',
    ],
    { stdio: 'inherit' },
  );
  execFileSync(
    'psql',
    [
      '-d',
      owner.toString(),
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-f',
      'packages/database/schema/fixtures/session_attendance_browser.sql',
    ],
    { stdio: 'inherit' },
  );
  seedClassroomConnectBrowser(owner.toString());
  execFileSync(
    'psql',
    [
      '-d',
      owner.toString(),
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-f',
      'packages/database/schema/fixtures/program_age_exception_browser.sql',
    ],
    { stdio: 'inherit' },
  );
  execFileSync(
    'psql',
    [
      '-d',
      owner.toString(),
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-f',
      'packages/database/schema/fixtures/registration_guardian_browser.sql',
    ],
    { stdio: 'inherit' },
  );
  execFileSync(
    'psql',
    [
      '-d',
      owner.toString(),
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-f',
      'packages/database/schema/fixtures/program_studio_browser.sql',
    ],
    { stdio: 'inherit' },
  );
  const auth = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  try {
    const page = await auth.newPage();
    await page.goto(webUrl);
    await page.getByRole('heading', { name: 'Sign in to Becomuna' }).waitFor();
    const learner = syntheticNativePersonas[0];
    await page
      .getByLabel('Email or username')
      .fill(syntheticNativeEmail(learner.personId));
    await page.getByLabel('Password', { exact: true }).fill(accessCode);
    for (const [action, heading] of [
      ['Forgot password?', 'Reset your password'],
      ['Email me a code instead', 'Sign in with an email code'],
    ]) {
      await page.getByRole('button', { name: action, exact: true }).click();
      await page.getByRole('heading', { name: heading, exact: true }).waitFor();
      await page.getByRole('button', { name: 'Email me a code' }).waitFor();
      assert.equal(
        await page.getByLabel('Email address').inputValue(),
        syntheticNativeEmail(learner.personId),
      );
      await page.getByRole('button', { name: 'Back to sign in' }).click();
      assert.equal(
        await page.getByLabel('Password', { exact: true }).inputValue(),
        '',
      );
      await page.getByLabel('Password', { exact: true }).fill(accessCode);
    }
    // The session is checked again after sign-in. Hold that answer: the open
    // workspace, and a menu opened meanwhile, must stay.
    const sessionCheck = '**/api/v1/auth/sessions/current';
    let release = () => {};
    const held = new Promise((resolve) => {
      release = resolve;
    });
    await page.route(sessionCheck, async (route) => {
      await held;
      await route.continue();
    });
    const checked = page.waitForResponse(sessionCheck);
    await page
      .locator('form')
      .getByRole('button', { name: 'Sign in', exact: true })
      .click();
    await assertWorkspace(page);
    await accountMenuTrigger(page).click();
    const accountMenu = page.getByRole('menu', { name: 'Account menu' });
    await accountMenu.waitFor();
    release();
    await checked;
    await page.unroute(sessionCheck);
    await page.waitForLoadState('networkidle');
    assert.ok(
      await accountMenu.isVisible(),
      'A menu opened during the session check stays open',
    );
    assert.ok(
      await accountMenu.evaluate((menu) =>
        menu.contains(globalThis.document.activeElement),
      ),
      'The page finishing its load leaves the focus in the open menu',
    );
    await page.keyboard.press('Escape');
    await accountMenu.waitFor({ state: 'hidden' });

    // Role invitations are reachable by the actor, not only administrators.
    await openRoleInvitations(page);
    await page
      .getByRole('heading', { name: 'Accept role invitation' })
      .waitFor();
    const assignment = page.getByLabel('Assignment reference', {
      exact: false,
    });
    const submitRole = page.getByRole('button', {
      name: 'Accept assigned role',
      exact: true,
    });
    // Knowing a different person's role reference must confer no authority.
    const other = syntheticNativePersonas[1];
    await assignment.fill(other.assignmentId);
    const rejected = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith('/' + other.assignmentId + '/acceptance'),
    );
    await submitRole.click();
    // Conceal assignments that do not belong to the actor.
    assert.equal((await rejected).status(), 404);
    await page.waitForFunction(() => {
      const buttons = [...globalThis.document.querySelectorAll('button')];
      return buttons.some(
        (button) =>
          button.textContent?.trim() === 'Accept assigned role' &&
          !button.disabled,
      );
    });
    await page
      .getByText('No pending role invitations.', { exact: true })
      .waitFor();
    await assignment.fill(learner.assignmentId);
    const accepted = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith('/' + learner.assignmentId + '/acceptance'),
    );
    await submitRole.click();
    assert.equal((await accepted).status(), 200);
    await page.waitForURL(webUrl + '/');
    await assertWorkspace(page);
    coverage.push({
      persona: learner.key,
      destination: '/me/role-invitation',
    });

    // The account routes are reached from the actual signed-in shell.
    // My profile opens Settings > My profile, which links to the editor.
    await chooseAccountMenuItem(page, 'My profile');
    await page.getByRole('link', { name: 'Edit professional profile' }).click();
    await page
      .getByRole('heading', { name: 'My professional profile' })
      .waitFor();
    await page
      .getByLabel('Professional name', { exact: false })
      .fill('Browser acceptance learner');
    await page
      .getByLabel('Professional title', { exact: false })
      .fill('Community learner');
    const profileSaved = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith('/me/professional-profile/versions'),
    );
    await page.getByRole('button', { name: 'Save profile version' }).click();
    assert.equal((await profileSaved).status(), 200);
    await page.reload();
    await assertWorkspace(page);
    // A saved profile opens as its record, titled with the profile name,
    // and the Edit tab stays selected from the address.
    await page
      .getByRole('heading', { name: 'Browser acceptance learner' })
      .first()
      .waitFor();
    await page.waitForFunction(() =>
      [...globalThis.document.querySelectorAll('input')].some(
        (input) => input.value === 'Browser acceptance learner',
      ),
    );
    coverage.push({
      persona: learner.key,
      destination: '/me/professional-profile',
    });

    await chooseAccountMenuItem(page, 'Settings');
    await page
      .getByRole('heading', { name: 'Settings', exact: true })
      .waitFor();
    await page
      .locator('#main-content')
      .getByRole('link', { name: 'Notifications', exact: true })
      .click();
    await page
      .getByRole('heading', { name: 'Notifications', exact: true })
      .waitFor();
    const learningEmail = () =>
      page
        .getByRole('group', { name: 'Learning updates', exact: true })
        .getByRole('checkbox', { name: /^Email/ });
    const learningInApp = page
      .getByRole('group', { name: 'Learning updates', exact: true })
      .getByRole('checkbox', { name: /^In the app \(required\)/ });
    await learningInApp.waitFor();
    assert.ok(await learningInApp.isChecked());
    assert.ok(await learningInApp.isDisabled());
    // The controlled preference remains unchanged until the mutation and
    // canonical readback complete. A Playwright check() requires a synchronous
    // state change; click and await the real command instead.
    const [preferenceSaved] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          response.url().endsWith('/me/channel-choices'),
      ),
      learningEmail().click(),
    ]);
    assert.equal(preferenceSaved.status(), 200);
    await page
      .getByRole('group', { name: 'Learning updates', exact: true })
      .getByRole('checkbox', { name: /^Email/, checked: true })
      .waitFor();
    // Reload to commit first, so a refetch from the old page cannot match.
    await page.reload({ waitUntil: 'commit' });
    const choicesReadback = await page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname === '/api/v1/me/channel-choices',
    );
    await assertWorkspace(page);
    await page
      .getByRole('heading', { name: 'Notifications', exact: true })
      .waitFor();
    assert.equal(choicesReadback.status(), 200);
    const choices = await choicesReadback.json();
    assert.ok(
      choices.items.some(
        (choice) =>
          choice.purpose === 'learning' &&
          choice.channel === 'email' &&
          choice.state === 'opted_in',
      ),
      'The persisted learning email choice survives reload',
    );
    await page
      .getByRole('group', { name: 'Learning updates', exact: true })
      .getByRole('checkbox', { name: /^Email/, checked: true })
      .waitFor();
    // Quiet hours are saved through the canonical command and survive reload.
    await page.getByLabel('Use quiet hours', { exact: true }).click();
    await page.getByLabel('Start', { exact: true }).fill('21:30');
    await page.getByLabel('End', { exact: true }).fill('06:45');
    const [quietSaved] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          response.url().endsWith('/me/notification-quiet-hours'),
      ),
      page.getByRole('button', { name: 'Save quiet hours' }).click(),
    ]);
    assert.equal(quietSaved.status(), 200);
    // Reload to commit first, so a refetch from the old page cannot match.
    await page.reload({ waitUntil: 'commit' });
    const quietReadback = await page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname ===
          '/api/v1/me/notification-quiet-hours',
    );
    await assertWorkspace(page);
    assert.equal(quietReadback.status(), 200);
    const quiet = await quietReadback.json();
    assert.equal(quiet.quietHours?.startsAt, '21:30');
    assert.equal(quiet.quietHours?.endsAt, '06:45');
    await page
      .getByText('Notification email waits from 21:30 to 06:45', {
        exact: false,
      })
      .waitFor();
    // A weekly summary is saved through the canonical command and survives reload.
    await page
      .getByLabel('Update email', { exact: true })
      .selectOption('weekly');
    await page.getByLabel('Day', { exact: true }).selectOption('5');
    await page.getByLabel('Time', { exact: true }).fill('17:30');
    const [digestSaved] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          response.url().endsWith('/me/notification-digest'),
      ),
      page.getByRole('button', { name: 'Save email summary' }).click(),
    ]);
    assert.equal(digestSaved.status(), 200);
    // Reload to commit first, so a refetch from the old page cannot match.
    await page.reload({ waitUntil: 'commit' });
    const digestReadback = await page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname === '/api/v1/me/notification-digest',
    );
    await assertWorkspace(page);
    assert.equal(digestReadback.status(), 200);
    const digest = await digestReadback.json();
    assert.equal(digest.digest?.cadence, 'weekly');
    assert.equal(digest.digest?.weekday, 5);
    assert.equal(digest.digest?.sendAt, '17:30');
    await page
      .getByText('Update email arrives as one summary every Friday at 17:30', {
        exact: false,
      })
      .waitFor();
    await page
      .locator('#main-content')
      .getByRole('link', { name: 'Appearance', exact: true })
      .click();
    await page
      .locator('#main-content')
      .getByRole('heading', { level: 1, name: 'Appearance', exact: true })
      .waitFor();
    const appearance = page.getByRole('region', {
      name: 'Appearance',
      exact: true,
    });
    await appearance.getByLabel('Theme', { exact: true }).selectOption('dark');
    await appearance
      .getByLabel('Display density', { exact: true })
      .selectOption('compact');
    await appearance.getByRole('button', { name: 'Save appearance' }).click();
    await page
      .locator('html[data-theme="dark"][data-density="compact"]')
      .waitFor();
    await page.reload();
    await assertWorkspace(page);
    await page
      .locator('#main-content')
      .getByRole('heading', { level: 1, name: 'Appearance', exact: true })
      .waitFor();
    await page
      .locator('html[data-theme="dark"][data-density="compact"]')
      .waitFor();
    assert.equal(
      await appearance.getByLabel('Theme', { exact: true }).inputValue(),
      'dark',
    );
    await appearance
      .getByLabel('Theme', { exact: true })
      .selectOption('system');
    await appearance
      .getByLabel('Display density', { exact: true })
      .selectOption('standard');
    await appearance.getByRole('button', { name: 'Save appearance' }).click();
    await page
      .locator('html[data-theme="system"][data-density="standard"]')
      .waitFor();
    coverage.push({ persona: learner.key, destination: '/me/settings' });

    await chooseAccountMenuItem(page, 'Sign out');
    await page.getByRole('heading', { name: 'Sign in to Becomuna' }).waitFor();
  } finally {
    await auth.close();
  }

  // Session management: signing out other sessions from Settings ends them
  // on the other client, which then explains why it was signed out.
  {
    const persona = syntheticNativePersonas[0];
    const contexts = [];
    try {
      const pages = [];
      for (let index = 0; index < 2; index += 1) {
        const opened = await openSyntheticNativeSession({
          personaKey: persona.key,
          baseUrl: apiUrl,
          accessCode,
        });
        const context = await browser.newContext({
          viewport: { width: 1440, height: 900 },
        });
        contexts.push(context);
        const page = await context.newPage();
        await page.goto(webUrl);
        await page.evaluate(
          ({ credential, configuration }) => {
            globalThis.sessionStorage.setItem('becomuna.app.token', credential);
            globalThis.localStorage.setItem(
              'becomuna.app.context',
              JSON.stringify(configuration),
            );
          },
          {
            credential: opened.credentials.accessToken(),
            configuration: {
              baseUrl: apiUrl,
              organizationId: opened.session.workspace.organizationId || '',
              operationId: opened.session.workspace.operationId || '',
              siteId: opened.session.workspace.siteId || '',
            },
          },
        );
        await page.reload();
        await assertWorkspace(page);
        pages.push(page);
      }
      const [here, elsewhere] = pages;
      await here.goto(webUrl + '/me/settings/security');
      const signOutOthers = here.getByRole('button', {
        name: 'Sign out of all other sessions',
      });
      await signOutOthers.waitFor();
      await here.screenshot({
        path: evidence + '/account-sessions-1440.png',
        fullPage: true,
      });
      await signOutOthers.click();
      const dialog = here.getByRole('dialog');
      await dialog
        .getByRole('heading', { name: 'Sign out of all other sessions?' })
        .waitFor();
      const [receipt] = await Promise.all([
        here.waitForResponse(
          (response) =>
            response.request().method() === 'DELETE' &&
            response.url().endsWith('/api/v1/auth/sessions/others'),
        ),
        dialog
          .getByRole('button', {
            name: 'Sign out of all other sessions',
            exact: true,
          })
          .click(),
      ]);
      assert.equal(receipt.status(), 200);
      assert.ok((await receipt.json()).revokedCount >= 1);
      await here.getByText(/Signed out of \d+ other sessions?\./).waitFor();
      await here.locator('[data-product-shell]').waitFor({ state: 'visible' });
      // The other client learns on its next request and names the reason.
      await chooseAccountMenuItem(elsewhere, 'Settings');
      await elsewhere
        .getByRole('heading', { name: 'Sign in to Becomuna' })
        .waitFor();
      await elsewhere
        .getByText(
          'This session was signed out from another device. Sign in again to continue.',
        )
        .waitFor();
      coverage.push({
        persona: persona.key,
        destination: '/me/settings/security (sign out other sessions)',
      });

      // Account settings saved through the API apply on the next load.
      const preferencesSaved = () =>
        here.waitForResponse(
          (response) =>
            response.request().method() === 'PUT' &&
            response.url().endsWith('/api/v1/me/preferences'),
        );
      await here.goto(webUrl + '/me/settings/accessibility');
      const largerText = here.getByLabel('Larger text');
      await largerText.waitFor();
      const [largerSaved] = await Promise.all([
        preferencesSaved(),
        largerText.check(),
      ]);
      assert.equal(largerSaved.status(), 200);
      await here.waitForFunction(
        () => globalThis.document.documentElement.dataset.textSize === 'large',
      );
      await here.reload();
      await assertWorkspace(here);
      await here.waitForFunction(
        () => globalThis.document.documentElement.dataset.textSize === 'large',
      );
      await here.screenshot({
        path: evidence + '/account-accessibility-1440.png',
        fullPage: true,
      });
      const [largerCleared] = await Promise.all([
        preferencesSaved(),
        here.getByLabel('Larger text').uncheck(),
      ]);
      assert.equal(largerCleared.status(), 200);
      await here.goto(webUrl + '/me/settings/language');
      await here.getByLabel('Time zone').selectOption('Asia/Tokyo');
      const [zoneSaved] = await Promise.all([
        preferencesSaved(),
        here.getByRole('button', { name: 'Save language and region' }).click(),
      ]);
      assert.equal(zoneSaved.status(), 200);
      assert.equal((await zoneSaved.json()).timeZone, 'Asia/Tokyo');
      await here.getByText('Language and region saved.').waitFor();
      await here.goto(webUrl + '/me/settings/profile');
      await here
        .getByRole('heading', { name: 'Personal information' })
        .waitFor();
      await here.getByRole('heading', { name: 'Sign-in email' }).waitFor();
      await here.goto(webUrl + '/me/settings/data');
      const [exported] = await Promise.all([
        here.waitForResponse((response) =>
          response.url().endsWith('/api/v1/me/data-export'),
        ),
        here.getByRole('button', { name: 'Download my data' }).click(),
      ]);
      assert.equal(exported.status(), 200);
      await here.getByText(/Your data was downloaded\./).waitFor();
      await here.screenshot({
        path: evidence + '/account-data-1440.png',
        fullPage: true,
      });
      coverage.push({
        persona: persona.key,
        destination: '/me/settings (preferences, profile and data)',
      });
    } finally {
      for (const context of contexts) await context.close();
    }
  }

  // Age exceptions: the registrar asks for one learner in one Class whose
  // program allows exceptions; the site leader of the Class's site approves
  // it, and the enrollment the program refused then succeeds.
  {
    const harbor = '10000000-0000-4000-8000-000000000013';
    const exceptionRow = 'Jordan Rivers in Young makers lab';
    const contexts = [];
    try {
      const registrar = await openSyntheticNativeSession({
        personaKey: 'registrar',
        organizationId: harbor,
        baseUrl: apiUrl,
        accessCode,
      });
      const registrarContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      contexts.push(registrarContext);
      // The registrar enrolls Jordan through the canonical enrollment command.
      let attempt = 0;
      const enrollJordan = async () => {
        attempt += 1;
        const result = await registrar.client.POST(
          '/api/v1/class-enrollments',
          {
            body: {
              personId: '10000010-0000-4000-8000-000000000010',
              classId: '10000010-0000-4000-8000-000000000008',
              creditMode: 'noncredit',
              idempotencyKey: 'browser-age-exception-enroll-' + attempt,
            },
          },
        );
        return {
          status: result.response.status,
          detail: JSON.stringify(result.error ?? result.data),
        };
      };
      const refused = await enrollJordan();
      assert.equal(refused.status, 422, refused.detail);
      const requester = await signedInPage(registrarContext, registrar, harbor);
      await requester.goto(new URL('/enrollments', webUrl).toString());
      await assertWorkspace(requester);
      await requester
        .getByRole('heading', { name: 'Age exceptions', exact: true })
        .waitFor();
      const classChoice = requester.locator('#age-exception-class');
      assert.equal(
        await classChoice.getAttribute('placeholder'),
        'Search classes',
      );
      await classChoice.click();
      await classChoice.fill('Young makers lab');
      await requester
        .getByRole('option')
        .filter({ hasText: 'Young makers lab' })
        .first()
        .click();
      const learnerChoice = requester.locator('#age-exception-learner');
      await learnerChoice.click();
      await learnerChoice.fill('Jordan');
      await requester
        .getByRole('option')
        .filter({ hasText: 'Jordan Rivers' })
        .first()
        .click();
      await requester
        .locator('#age-exception-reason')
        .fill('Joins with a younger sibling as a helper.');
      await requester
        .getByRole('button', { name: 'Request an exception', exact: true })
        .click();
      const requestDialog = requester.getByRole('dialog', {
        name: 'Request an age exception',
      });
      await requestDialog.waitFor();
      const requested = requester.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname ===
            `/api/v1/organizations/${harbor}/program-age-exceptions`,
      );
      await requestDialog
        .getByRole('button', { name: 'Request exception', exact: true })
        .click();
      const requestResponse = await requested;
      assert.equal(requestResponse.status(), 200, await requestResponse.text());
      await requester.getByText('Exception requested.').waitFor();
      await requester
        .getByText('Waiting for a decision', { exact: true })
        .first()
        .waitFor();
      // The registrar asks; only the site's or organization's managers decide.
      assert.equal(
        await requester
          .getByRole('button', { name: 'Approve ' + exceptionRow })
          .count(),
        0,
      );
      const onRequest = await enrollJordan();
      assert.equal(onRequest.status, 422, 'enrolled on a request alone');
      await requester.screenshot({
        path: evidence + '/registrar-age-exception-requested-1440.png',
        fullPage: true,
      });

      const leader = await openSyntheticNativeSession({
        personaKey: 'site-leader',
        organizationId: harbor,
        baseUrl: apiUrl,
        accessCode,
      });
      const leaderContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      contexts.push(leaderContext);
      const decider = await signedInPage(leaderContext, leader, harbor);
      await decider.goto(new URL('/enrollments', webUrl).toString());
      await assertWorkspace(decider);
      // A site's managers decide; they do not request.
      assert.equal(await decider.locator('#age-exception-class').count(), 0);
      await decider
        .getByRole('button', { name: 'Approve ' + exceptionRow })
        .click();
      const approveDialog = decider.getByRole('dialog', {
        name: 'Approve the age exception',
      });
      await approveDialog.waitFor();
      const decided = decider.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname.endsWith('/decision'),
      );
      await approveDialog
        .getByRole('button', { name: 'Approve', exact: true })
        .click();
      const decision = await decided;
      assert.equal(decision.status(), 200, await decision.text());
      await decider
        .getByText('Exception approved. The learner can now be enrolled.')
        .waitFor();
      await decider
        .getByRole('button', { name: 'Withdraw approval ' + exceptionRow })
        .waitFor();
      for (const width of [390, 1440]) {
        await inspect(decider, 'Age exceptions', width);
        await decider.screenshot({
          path:
            evidence + '/site-leader-age-exception-approved-' + width + '.png',
          fullPage: true,
        });
      }
      // The registrar holds Jordan's seat and enrolls from it. Every record is
      // chosen by name, and the held seat already says whose it is.
      await requester.goto(new URL('/enrollments', webUrl).toString());
      await assertWorkspace(requester);
      const holdForm = requester.getByRole('form', { name: 'Hold a seat' });
      await holdForm.waitFor();
      const pageText = await requester.getByRole('main').innerText();
      assert.doesNotMatch(
        pageText,
        /[0-9a-f]{8}-[0-9a-f]{4}|\b(IDs?|authoritative|readback|lifecycle|server-side)\b/,
      );
      const choose = async (form, label, search, option) => {
        const field = form.getByRole('combobox', { name: label });
        await field.click();
        await field.fill(search);
        await requester
          .getByRole('option')
          .filter({ hasText: option })
          .first()
          .click();
      };
      const sent = async (path, form, button) => {
        const response = requester.waitForResponse(
          (item) =>
            item.request().method() === 'POST' &&
            path.test(new URL(item.url()).pathname),
        );
        await form.getByRole('button', { name: button, exact: true }).click();
        const result = await response;
        assert.equal(result.status(), 200, await result.text());
      };
      await choose(holdForm, /^Learner/, 'Jordan', 'Jordan Rivers');
      await choose(holdForm, /^Class/, 'Young makers lab', 'Young makers lab');
      await sent(/\/seat-reservations$/, holdForm, 'Hold seat');
      const heldForm = requester.getByRole('form', {
        name: 'Enroll from a held seat',
      });
      assert.equal(await heldForm.getByLabel(/^Learner/).count(), 0);
      assert.equal(await heldForm.getByRole('textbox').count(), 0);
      const offer = heldForm.getByRole('combobox', {
        name: /^Admission offer/,
      });
      assert.equal(await offer.isDisabled(), true);
      await choose(heldForm, /^Held seat/, 'Jordan', 'Jordan Rivers');
      assert.equal(await offer.isDisabled(), false);
      for (const width of [390, 1440]) {
        await inspect(requester, 'Enrollment held seat', width);
        await requester.screenshot({
          path: evidence + '/enrollment-held-seat-' + width + '.png',
          fullPage: true,
        });
      }
      await sent(/\/seat-reservations\/[^/]+\/claim$/, heldForm, 'Enroll');
      // Staff see everyone enrolled at their site, by name.
      for (const [reader, evidenceKey] of [
        [requester, 'registrar'],
        [decider, 'site-leader'],
      ]) {
        await reader.goto(new URL('/enrollments', webUrl).toString());
        await assertWorkspace(reader);
        const jordanRow = reader
          .getByRole('table', { name: 'Class enrollments' })
          .getByRole('row')
          .filter({ hasText: 'Jordan Rivers' })
          .filter({ hasText: 'Young makers lab' });
        await jordanRow.waitFor();
        assert.match(await jordanRow.innerText(), /Active/);
        for (const width of [390, 1440]) {
          await inspect(reader, 'Site enrollments', width);
          await reader.screenshot({
            path:
              evidence +
              '/site-enrollments-' +
              evidenceKey +
              '-' +
              width +
              '.png',
          });
        }
      }
      // Follow an actual person-to-enrollment handoff using the enrollment
      // that the registrar just persisted through the canonical API.
      const jordanId = '10000010-0000-4000-8000-000000000010';
      await requester.goto(
        new URL(
          '/organizations/' +
            harbor +
            '/people/' +
            jordanId +
            '?section=learning',
          webUrl,
        ).toString(),
      );
      await assertWorkspace(requester);
      // The adult is in a youth program by exception, but the actual placement
      // is noncredit. His learner record must not become a K–12 academic record
      // or require minor pickup because of the program's intended audience.
      await requester
        .getByText('Direct enrollment · Noncredit classes', { exact: true })
        .waitFor();
      await requester
        .getByText(/^Not for credit · /)
        .first()
        .waitFor();
      await requester
        .getByText(
          'Jordan Rivers is an adult. Minor pickup and release requirements do not apply.',
          { exact: true },
        )
        .waitFor();
      assert.equal(
        await requester
          .getByRole('heading', { name: 'Safety and release', exact: true })
          .count(),
        0,
      );
      assert.equal(
        await requester
          .getByRole('link', {
            name: 'Grades, transcripts and academic records',
            exact: true,
          })
          .count(),
        0,
      );
      assert.equal(
        await requester
          .getByRole('heading', { name: 'Academic standing', exact: true })
          .count(),
        0,
      );
      await requester
        .getByRole('button', {
          name: 'Withdraw from Young makers lab',
          exact: true,
        })
        .waitFor();
      for (const width of [390, 1440]) {
        await inspect(requester, 'Adult noncredit learner record', width);
      }
      coverage.push({
        persona: 'registrar',
        destination:
          '/organizations/:organizationId/people/:personId?section=learning',
        check: 'adult-noncredit-learner-record',
      });
      await requester
        .getByRole('link', { name: 'Admit or enroll Jordan', exact: true })
        .click();
      await requester.waitForURL(
        (url) =>
          appPath(url) === '/enrollments' &&
          recordId(url.searchParams.get('personId') ?? '') === jordanId,
      );
      const filteredTable = requester.getByRole('table', {
        name: 'Class enrollments',
      });
      const assertJordanOnly = async () => {
        await filteredTable
          .getByRole('row')
          .filter({ hasText: 'Jordan Rivers' })
          .filter({ hasText: 'Young makers lab' })
          .waitFor();
        const rows = await filteredTable.locator('tbody tr').allTextContents();
        assert.ok(rows.length > 0);
        assert.ok(rows.every((row) => row.includes('Jordan Rivers')));
      };
      await requester
        .getByText(
          'Showing enrollments matching the selected learner, class or site program.',
          { exact: true },
        )
        .waitFor();
      await assertJordanOnly();
      await requester.reload();
      await assertWorkspace(requester);
      await assertJordanOnly();
      await requester
        .getByRole('link', { name: 'Show all enrollments', exact: true })
        .click();
      await requester.waitForURL(
        (url) => appPath(url) === '/enrollments' && !url.search,
      );
      await requester
        .getByText(
          'Everyone enrolled in your classes, current enrollments first.',
          { exact: true },
        )
        .waitFor();
      coverage.push({
        persona: 'registrar',
        destination: '/enrollments?personId=...',
        check: 'person-to-enrollment-filter-reload-clear',
      });
      coverage.push({
        persona: 'registrar and site-leader',
        destination: '/enrollments',
        check: 'program-age-exception-request-approve-hold-enroll-by-name',
      });
    } finally {
      for (const context of contexts) await context.close();
    }
  }

  // Guardian registration: Ruth registers her child Mila. The studio needs
  // a consent first; the enrollment response is lost on the way back and the
  // retry replays the same command; a reload reads the result back; the full
  // robotics Class puts Mila on its waitlist.
  {
    const harbor = '10000000-0000-4000-8000-000000000013';
    const mila = '10000011-0000-4000-8000-000000000020';
    const studio = '10000011-0000-4000-8000-000000000008';
    const robotics = '10000011-0000-4000-8000-000000000009';
    const count = (sql) =>
      execFileSync('psql', ['-d', owner.toString(), '-X', '-qAt', '-c', sql], {
        encoding: 'utf8',
      }).trim();
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    try {
      const guardian = await openSyntheticNativeSession({
        personaKey: 'guardian',
        organizationId: harbor,
        baseUrl: apiUrl,
        accessCode,
      });
      const page = await signedInPage(context, guardian, harbor);
      const chooseMila = async () => {
        await page
          .getByLabel('Learner', { exact: true })
          .selectOption({ label: 'Mila Harbor' });
      };
      await page.goto(new URL('/register/' + studio, webUrl).toString());
      await assertWorkspace(page);
      await chooseMila();
      // Registration waits for the consent.
      await page
        .getByText('Record the current consent before registering.')
        .waitFor();
      assert.equal(
        await page
          .getByRole('button', { name: 'Register now', exact: true })
          .isDisabled(),
        true,
      );
      await page
        .getByLabel(
          'I have read and accept this registration policy for the selected learner.',
        )
        .check();
      const consented = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/api/v1/enrollment-consents',
      );
      await page
        .getByRole('button', { name: 'Record consent', exact: true })
        .click();
      assert.equal((await consented).status(), 200);
      await page
        .getByText('Current consent is recorded for this learner.')
        .waitFor();

      // The first enrollment reaches the server, but its response is lost.
      const keys = [];
      let dropped = false;
      await page.route('**/api/v1/class-enrollments', async (route) => {
        const request = route.request();
        if (request.method() !== 'POST') return route.continue();
        keys.push(request.postDataJSON().idempotencyKey);
        if (dropped) return route.continue();
        dropped = true;
        await route.fetch();
        await route.abort('connectionreset');
      });
      const register = page.getByRole('button', {
        name: 'Register now',
        exact: true,
      });
      await register.click();
      // The page reports the failure and keeps the same command to retry.
      await page.getByText(/^Changes were not saved\./).waitFor();
      assert.equal(dropped, true, 'the enrollment request was not sent');
      assert.equal(
        count(
          `SELECT count(*) FROM class_enrollments WHERE class_id = '${studio}' AND person_id = '${mila}'`,
        ),
        '1',
      );
      // The page still offers the same command; the retry carries the same
      // key and replays the enrollment rather than creating another.
      const retried = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/api/v1/class-enrollments',
      );
      await register.click();
      const replay = await retried;
      assert.equal(replay.status(), 200, await replay.text());
      assert.equal(keys.length, 2);
      assert.equal(keys[0], keys[1], 'the retry used a new key');
      await page.unroute('**/api/v1/class-enrollments');
      await page
        .getByText(/^Active enrollment confirmed for this learner/)
        .waitFor();
      assert.equal(
        count(
          `SELECT count(*) FROM class_enrollments WHERE class_id = '${studio}' AND person_id = '${mila}'`,
        ),
        '1',
      );

      // A reload reads the recorded consent and the enrollment back.
      await page.reload();
      await assertWorkspace(page);
      await chooseMila();
      await page
        .getByText('Current consent is recorded for this learner.')
        .waitFor();
      await page
        .getByText(/^Active enrollment confirmed for this learner/)
        .waitFor();
      for (const width of [390, 1440]) {
        await inspect(page, 'Guardian registration', width);
        await page.screenshot({
          path: evidence + '/guardian-registration-enrolled-' + width + '.png',
          fullPage: true,
        });
      }

      // The guardian's persisted noncredit enrollment also appears on the
      // registrar's single learner record for a minor. Age alone does not
      // imply academic-credit enrollment or official student records.
      const registrarContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      try {
        const registrar = await openSyntheticNativeSession({
          personaKey: 'registrar',
          organizationId: harbor,
          baseUrl: apiUrl,
          accessCode,
        });
        const staff = await signedInPage(registrarContext, registrar, harbor);
        await staff.goto(
          new URL(
            '/organizations/' +
              harbor +
              '/people/' +
              mila +
              '?section=learning',
            webUrl,
          ).toString(),
        );
        await assertWorkspace(staff);
        await staff
          .getByText(/^Not for credit · /)
          .first()
          .waitFor();
        await staff
          .getByText('Mila Harbor is a minor.', { exact: true })
          .waitFor();
        await staff
          .getByRole('heading', { name: 'Safety and release', exact: true })
          .waitFor();
        assert.equal(
          await staff
            .getByRole('link', {
              name: 'Grades, transcripts and academic records',
              exact: true,
            })
            .count(),
          0,
        );
        await inspect(staff, 'Minor noncredit learner record', 390);
        coverage.push({
          persona: 'registrar',
          destination:
            '/organizations/:organizationId/people/:personId?section=learning',
          check: 'minor-noncredit-learner-record',
        });
      } finally {
        await registrarContext.close();
      }

      // Robotics is full: Mila can only wait, and the place survives a reload.
      await page.goto(new URL('/register/' + robotics, webUrl).toString());
      await assertWorkspace(page);
      await chooseMila();
      await page
        .getByText('No active enrollment is recorded for this learner.')
        .waitFor();
      assert.equal(await register.isDisabled(), true);
      const waited = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/api/v1/waitlist-entries',
      );
      await page
        .getByRole('button', { name: 'Join waitlist', exact: true })
        .click();
      const waitResponse = await waited;
      assert.equal(waitResponse.status(), 200, await waitResponse.text());
      assert.equal(
        count(
          `SELECT w.state FROM waitlist_entries w JOIN registration_windows r ON r.id = w.window_id WHERE r.class_id = '${robotics}' AND w.person_id = '${mila}'`,
        ),
        'waiting',
      );
      assert.equal(
        count(
          `SELECT count(*) FROM class_enrollments WHERE class_id = '${robotics}' AND state = 'active'`,
        ),
        '1',
      );
      await page.reload();
      await assertWorkspace(page);
      await chooseMila();
      assert.equal(
        await page
          .getByRole('button', { name: 'Join waitlist', exact: true })
          .count(),
        0,
      );
      await page.screenshot({
        path: evidence + '/guardian-registration-waitlisted-1440.png',
        fullPage: true,
      });
      // Her child's enrollment is listed by name, never by a record's id.
      await page.goto(new URL('/enrollments', webUrl).toString());
      await assertWorkspace(page);
      const milaRow = page
        .getByRole('table', { name: 'Class enrollments' })
        .getByRole('row')
        .filter({ hasText: 'Mila Harbor' })
        .first();
      await milaRow.waitFor();
      assert.doesNotMatch(await milaRow.innerText(), /[0-9a-f]{8}-[0-9a-f]{4}/);
      await page.screenshot({
        path: evidence + '/enrollment-by-name-1440.png',
        fullPage: true,
      });
      coverage.push({
        persona: 'guardian',
        destination: '/register/:classId',
        check: 'guardian-consent-enroll-lost-response-retry-reload-waitlist',
      });
    } finally {
      await context.close();
    }
  }

  const visited = new Set();
  // The teacher creates the group before the learner accepts its invitation.
  const orderedPersonas = [
    ...syntheticNativePersonas.filter((item) => item.key === 'teacher'),
    ...syntheticNativePersonas.filter((item) => item.key !== 'teacher'),
  ];
  for (const persona of orderedPersonas) {
    const opened = await openSyntheticNativeSession({
      personaKey: persona.key,
      baseUrl: apiUrl,
      accessCode,
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    try {
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      page.on('console', (message) => {
        if (/content security policy/i.test(message.text()))
          pageErrors.push(message.text());
      });
      await page.goto(webUrl);
      await page.evaluate(
        ({ credential, configuration }) => {
          globalThis.sessionStorage.setItem('becomuna.app.token', credential);
          globalThis.localStorage.setItem(
            'becomuna.app.context',
            JSON.stringify(configuration),
          );
        },
        {
          credential: opened.credentials.accessToken(),
          configuration: {
            baseUrl: apiUrl,
            organizationId: opened.session.workspace.organizationId || '',
            operationId: opened.session.workspace.operationId || '',
            siteId: opened.session.workspace.siteId || '',
          },
        },
      );
      const learnerCalendarRead =
        persona.key === 'learner-harbor'
          ? page.waitForResponse(
              (response) =>
                new URL(response.url()).pathname === '/api/v1/me/calendar' &&
                response.request().method() === 'GET',
            )
          : null;
      await page.reload();
      await assertWorkspace(page);
      if (persona.key === 'teacher') {
        await page
          .getByRole('heading', {
            name: "Today's facilitated sessions",
            exact: true,
          })
          .waitFor();
        await page
          .getByRole('heading', {
            name: "Today's room supervision",
            exact: true,
          })
          .waitFor();
        await page
          .getByRole('link', {
            name: 'View all sessions and room duties',
            exact: true,
          })
          .waitFor();
        coverage.push({
          persona: persona.key,
          destination: '/',
          check: 'teaching-day',
        });
      }
      if (learnerCalendarRead) {
        assert.equal((await learnerCalendarRead).status(), 200);
        await page
          .getByRole('heading', {
            name: "Today's learning schedule",
            exact: true,
          })
          .waitFor();
        coverage.push({
          persona: persona.key,
          destination: '/',
          check: 'learner-day',
        });
      }
      for (const width of [390, 1440]) {
        await inspect(page, persona.key + ' home', width);
        await page.screenshot({
          path: evidence + '/' + persona.key + '-' + width + '.png',
          fullPage: true,
        });
      }
      if (persona.key === 'teacher' || persona.key === 'learner-harbor') {
        await inspectAdaptations(
          page,
          persona.key + ' home',
          persona.key + '-home',
        );
        const classId = '1000000b-0000-4000-8000-000000000007';
        const role = persona.key === 'teacher' ? 'teaching' : 'learning';
        const destination = `/${role}/classes/${classId}?view=study-groups`;
        await page.goto(new URL(destination, webUrl).toString());
        await assertWorkspace(page);
        await page
          .getByRole('heading', { name: 'Study groups', exact: true })
          .waitFor();
        if (persona.key === 'teacher') {
          await page
            .getByLabel('Group name (required)', { exact: true })
            .fill('Browser peer study');
          await page
            .getByRole('button', { name: 'Create group', exact: true })
            .click();
          await page
            .getByRole('heading', { name: 'Browser peer study', exact: true })
            .waitFor();
          await page
            .getByRole('button', { name: 'Open group', exact: true })
            .click();
          await page
            .getByLabel('Invite active class learner (required)', {
              exact: true,
            })
            .selectOption('1000000b-0000-4000-8000-00000000000a');
          await page
            .getByRole('button', { name: 'Send invitation', exact: true })
            .click();
          await page.getByText('invited', { exact: true }).waitFor();
          // A session shortly ahead, with hosted video its members can join.
          const sessionTitle = page.getByLabel('Session title (required)', {
            exact: true,
          });
          const sessionForm = page
            .locator('form')
            .filter({ has: sessionTitle });
          await sessionForm
            .getByLabel('Calendar (required)', { exact: true })
            .selectOption({ index: 1 });
          await sessionTitle.fill('Browser online session');
          const localTime = (minutes) =>
            page.evaluate((ahead) => {
              const at = new Date(Date.now() + ahead * 60_000);
              const local = at.getTime() - at.getTimezoneOffset() * 60_000;
              return new Date(local).toISOString().slice(0, 16);
            }, minutes);
          await sessionForm
            .getByLabel('Start (local time) (required)', { exact: true })
            .fill(await localTime(12));
          await sessionForm
            .getByLabel('End (local time) (required)', { exact: true })
            .fill(await localTime(180));
          await sessionForm
            .getByRole('button', { name: 'Schedule session', exact: true })
            .click();
          await page
            .getByRole('heading', { name: 'Browser online session' })
            .waitFor();
          await page
            .getByRole('button', { name: 'Add online video', exact: true })
            .click();
          await page
            .getByRole('button', { name: 'Join meeting', exact: true })
            .waitFor();
          await page.getByText('No messages yet.', { exact: true }).waitFor();
          await page
            .getByLabel('Message (required)', { exact: true })
            .fill('Browser instructor discussion prompt.');
          await page
            .getByRole('button', { name: 'Post message', exact: true })
            .click();
          await page
            .getByText('Browser instructor discussion prompt.', { exact: true })
            .waitFor();
        } else {
          // The invitation reached the learner and leads to the group.
          await page.goto(webUrl + '/notifications');
          await page
            .getByRole('main')
            .getByText('Study group invitation')
            .first()
            .waitFor();
          await inspect(page, 'learner study group invitation notice', 390);
          await page
            .getByRole('main')
            .getByRole('link', { name: 'Open study groups' })
            .first()
            .click();
          await page.waitForURL(
            (url) =>
              opens(`/learning/classes/${classId}`)(url) &&
              url.searchParams.get('view') === 'study-groups',
          );
          await page
            .getByLabel('Response (required)', { exact: true })
            .selectOption('accept');
          await page
            .getByRole('button', { name: 'Respond', exact: true })
            .click();
          await page
            .getByRole('button', { name: 'Open group', exact: true })
            .click();
          await page
            .getByText('Browser instructor discussion prompt.', { exact: true })
            .waitFor();
          await page
            .getByRole('button', { name: 'Join meeting', exact: true })
            .waitFor();
          // Recovered from #84: read state and a threaded reply are
          // persisted commands, verified in the readback below.
          await page.getByText('Unread', { exact: true }).waitFor();
          await page
            .getByRole('button', { name: 'Mark read', exact: true })
            .click();
          await page
            .getByText('Unread', { exact: true })
            .waitFor({ state: 'hidden' });
          await page
            .getByRole('button', { name: 'Reply', exact: true })
            .click();
          await page.getByText('Replying to', { exact: false }).waitFor();
          await page
            .getByLabel('Message (required)', { exact: true })
            .fill('Browser collaboration acceptance.');
          await page
            .getByRole('button', { name: 'Post message', exact: true })
            .click();
          // Wait for the posted message in the thread, not the composer text.
          await page
            .locator('p')
            .filter({ hasText: /^Browser collaboration acceptance\.$/ })
            .waitFor();
          const discussionMessages = await page.locator('p').allTextContents();
          const promptIndex = discussionMessages.indexOf(
            'Browser instructor discussion prompt.',
          );
          const replyIndex = discussionMessages.indexOf(
            'Browser collaboration acceptance.',
          );
          assert.ok(
            promptIndex >= 0 && replyIndex > promptIndex,
            'Instructor prompt precedes learner reply in the discussion',
          );
        }
        for (const width of [390, 1440]) {
          await inspect(page, persona.key + ' Study Groups', width);
          await page.screenshot({
            path:
              evidence + '/' + persona.key + '-study-groups-' + width + '.png',
            fullPage: true,
          });
        }
        coverage.push({ persona: persona.key, destination });
        visited.add(destination);
        if (persona.key === 'teacher') {
          // Assessment authoring lives in the Class workspace it serves.
          const assessments = `/teaching/classes/${classId}?view=assessments`;
          await page.goto(new URL(assessments, webUrl).toString());
          await assertWorkspace(page);
          await page
            .getByRole('heading', {
              name: 'Assessment authoring and administration',
              exact: true,
            })
            .waitFor();
          await inspect(page, 'teacher class assessments', 1440);
          coverage.push({ persona: persona.key, destination: assessments });
          visited.add(assessments);
        }
      }
      if (persona.key === 'learner-harbor' || persona.key === 'guardian') {
        // Program progress is a section of My Learning (a tab) and of a
        // child's page in My Family (an expandable section), kept in the
        // address.
        const family = persona.key === 'guardian';
        const home = family ? '/family' : '/learning';
        await page.goto(new URL(home, webUrl).toString());
        await assertWorkspace(page);
        if (family) {
          // My Family lists the children; each opens their own page, and no
          // child is named in the address.
          await page
            .getByRole('heading', { name: 'My Family', exact: true })
            .waitFor();
          await page.getByText('Theo Minor', { exact: true }).first().waitFor();
          for (const width of [390, 1440]) {
            await inspect(page, 'guardian my family', width);
            await page.screenshot({
              path: evidence + `/guardian-my-family-${width}.png`,
              fullPage: true,
            });
          }
          await page
            .getByRole('main')
            .getByRole('link', { name: /Mila Harbor/ })
            .first()
            .click();
          await page
            .getByRole('heading', { name: /Mila Harbor/ })
            .first()
            .waitFor();
          assert.match(page.url(), /learnerId=/);
          assert.doesNotMatch(page.url(), /mila|harbor/i);
          await page
            .getByText('Family clay studio', { exact: true })
            .first()
            .waitFor();
        }
        await page
          .getByRole(family ? 'button' : 'tab', {
            name: /^Program progress/,
          })
          .click();
        await page.waitForURL(
          (url) =>
            url.pathname === home &&
            url.searchParams.get('section') === 'programs',
        );
        await page
          .getByRole('heading', { name: /^Program progress/ })
          .first()
          .waitFor();
        await (family ? page.locator('#programs') : page.getByRole('tabpanel'))
          .getByText(/^(No program enrollments|.+ requirements)$/)
          .first()
          .waitFor();
        await inspect(page, persona.key + ' program progress', 1440);
        const destination = home + '?section=programs';
        coverage.push({ persona: persona.key, destination });
        visited.add(destination);
        // Retired addresses open the page that now holds their content.
        for (const [retired, pathname, section] of family
          ? [
              ['/start/family', '/family', null],
              ['/family/attendance', '/family', 'attendance'],
              ['/family/records', '/family', 'transcripts'],
              ['/family/report-cards', '/family', 'report-cards'],
              ['/family/credentials', '/family', 'credentials'],
              ['/family/enrichment', '/discover', null],
            ]
          : [
              ['/start/student', '/learning', null],
              ['/learning/school', '/learning', 'records'],
            ]) {
          await page.goto(new URL(retired, webUrl).toString());
          await assertWorkspace(page);
          await page.waitForURL(
            (url) =>
              url.pathname === pathname &&
              url.searchParams.get('section') === section,
          );
          coverage.push({ persona: persona.key, destination: retired });
        }
        if (!family) {
          // Every record the learner holds opens from one section.
          const records = page.getByRole('tabpanel');
          await records
            .getByRole('heading', { name: 'Records released to you' })
            .waitFor();
          for (const [name, href] of [
            ['Released grades', '/learning/grades'],
            ['Attendance', '/learning/attendance'],
            ['Transcripts', '/learning/records'],
            ['Report card grades', '/learning/report-cards'],
            ['Certificates and badges', '/learning/credentials'],
          ]) {
            const link = records.getByRole('link', { name }).first();
            await link.waitFor();
            assert.equal(await link.getAttribute('href'), href);
          }
          for (const width of [390, 1440]) {
            await inspect(page, 'learner records section', width);
            await page.screenshot({
              path: evidence + '/learner-records-' + width + '.png',
              fullPage: true,
            });
          }
        }
      }
      if (persona.key === 'teacher') {
        // Record, then correct, the learner's session attendance. The
        // correction must name the first revision as its expected head.
        const destination = `/sessions/${attendanceSessionId}`;
        await page.goto(new URL(destination, webUrl).toString());
        await assertWorkspace(page);
        const decision = page.getByLabel(/^Attendance for /);
        const record = page.getByRole('button', {
          name: 'Record attendance',
          exact: true,
        });
        for (const state of ['late', 'present']) {
          await decision.selectOption(state);
          await record.click();
          await page
            .getByText(new RegExp(`recorded as ${state}\\.$`))
            .waitFor();
        }
        await inspect(page, persona.key + ' session attendance', 1440);
        coverage.push({ persona: persona.key, destination });
        visited.add(destination);

        // Assigned session staff plan the occurrence before the run opens.
        const planDestination = `/sessions/${classroomPlanOccurrenceId}`;
        await page.goto(new URL(planDestination, webUrl).toString());
        await assertWorkspace(page);
        await page
          .getByRole('heading', {
            level: 1,
            name: 'Browser plan sync',
            exact: true,
          })
          .waitFor();
        const planSynced = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response
              .url()
              .endsWith(
                `/api/v1/class-sessions/${classroomPlanOccurrenceId}/activity-plan/sync`,
              ),
        );
        await page
          .getByRole('button', {
            name: 'Sync from adopted curriculum',
            exact: true,
          })
          .click();
        const planResponse = await planSynced;
        assert.equal(planResponse.status(), 200, await planResponse.text());
        await page.getByText(/Session plan updated with 1 planned/i).waitFor();
        coverage.push({
          persona: persona.key,
          destination: planDestination,
          check: 'classroom-plan-sync',
        });
        visited.add(planDestination);

        // The teacher hands a room to a checked-in backup. This runs on its own
        // session: a handoff releases the teacher, who must stay on duty below.
        const handoffDestination = `/sessions/${classroomHandoffOccurrenceId}`;
        await page.goto(new URL(handoffDestination, webUrl).toString());
        await assertWorkspace(page);
        await recordDuty(page, 'Check in for duty', classroomHandoffPrimaryId);
        await approveRoomSupervisor(persona.organizationId);
        coverage.push({
          persona: 'platform-administrator',
          destination: roomSupervisorRecord(persona.organizationId),
          check: 'room-supervisor-approval-renewal',
        });
        const facilitatorOpened = await openSyntheticNativeSession({
          personaKey: 'facilitator',
          organizationId: '10000000-0000-4000-8000-000000000013',
          baseUrl: apiUrl,
          accessCode,
        });
        const facilitatorContext = await browser.newContext({
          viewport: { width: 1440, height: 900 },
        });
        try {
          const facilitatorPage = await signedInPage(
            facilitatorContext,
            facilitatorOpened,
            '10000000-0000-4000-8000-000000000013',
          );
          await facilitatorPage.goto(
            new URL(handoffDestination, webUrl).toString(),
          );
          await assertWorkspace(facilitatorPage);
          await recordDuty(
            facilitatorPage,
            'Check in for duty',
            classroomHandoffBackupId,
          );
          // The takeover appears once the staff read shows both on duty.
          await facilitatorPage
            .getByLabel(/^Reason for taking over/)
            .fill('Browser regression primary handoff');
          const handoffAccepted = facilitatorPage.waitForResponse(
            (response) =>
              response.request().method() === 'POST' &&
              new URL(response.url()).pathname.endsWith('/handoff'),
          );
          await facilitatorPage
            .getByRole('button', { name: /^Take over from/ })
            .click();
          assert.equal((await handoffAccepted).status(), 200);
          coverage.push({
            persona: 'facilitator',
            destination: handoffDestination,
            check: 'classroom-supervision-handoff',
          });
        } finally {
          await facilitatorContext.close();
        }

        const connectDestination = `/sessions/${classroomConnectOccurrenceId}`;
        await page.goto(new URL(connectDestination, webUrl).toString());
        await assertWorkspace(page);
        await page
          .getByRole('heading', {
            level: 1,
            name: 'Browser classroom connect',
            exact: true,
          })
          .waitFor();
        await recordDuty(
          page,
          'Check in for duty',
          classroomPrimarySupervisionStaffId,
        );
        await page
          .getByText('You are checked in for room duty.', { exact: false })
          .waitFor();
        coverage.push({
          persona: persona.key,
          destination: connectDestination,
          check: 'classroom-duty-check-in',
        });
        const openedRun = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            new URL(response.url()).pathname.endsWith('/open'),
        );
        await confirmRunCommand(page, 'Open run');
        const openResponse = await openedRun;
        assert.equal(openResponse.status(), 200, await openResponse.text());
        const openBody = await openResponse.json();
        assert.ok(openBody.runId);
        classroomConnectRunId = openBody.runId;
        coverage.push({
          persona: persona.key,
          destination: connectDestination,
          check: 'classroom-open-run',
        });
        await page
          .getByRole('button', { name: 'Generate new code', exact: true })
          .click();
        await page
          .getByText('Pairing window opened', { exact: false })
          .waitFor();
        const pairingDisplay = await page
          .getByText('Pairing code', { exact: true })
          .first()
          .locator('xpath=following-sibling::p[1]')
          .innerText();
        const pairingToken = pairingDisplay.replace(/\s/g, '');
        const joinCode = [
          classroomConnectOccurrenceId,
          classroomConnectRunId,
          pairingToken,
        ].join('.');
        classroomJoinLink = new URL('/learning/classroom-connect', webUrl);
        classroomJoinLink.hash = `code=${joinCode}`;
        classroomJoinLink = classroomJoinLink.toString();

        await page
          .getByLabel('Activity title', { exact: true })
          .fill(classroomActivityTitle);
        await page
          .getByLabel('Question', { exact: true })
          .fill(classroomActivityPrompt);
        await page
          .getByLabel('Answer format', { exact: true })
          .selectOption('single');
        await page
          .getByLabel('Choices, one per line', { exact: true })
          .fill(classroomPollChoices);
        const released = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response
              .url()
              .includes(
                `/api/v1/class-runs/${classroomConnectRunId}/activities`,
              ),
        );
        await page
          .getByRole('button', { name: 'Release question', exact: true })
          .click();
        assert.equal((await released).status(), 200);

        await page
          .getByRole('heading', {
            name: 'Record an assisted response',
            exact: true,
          })
          .waitFor();
        await page
          .getByRole('combobox', { name: /^Learner(?!'s answer)/ })
          .selectOption({ label: 'Theo Minor' });
        await page.getByLabel(/^Learner's answer/).selectOption('Harbor Hall');
        const assistedRecorded = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response.url().includes('/api/v1/activity-releases/') &&
            response.url().endsWith('/responses'),
        );
        await page
          .getByRole('button', {
            name: 'Record assisted response',
            exact: true,
          })
          .click();
        assert.equal((await assistedRecorded).status(), 200);
        coverage.push({
          persona: persona.key,
          destination: connectDestination,
          check: 'classroom-assisted-response',
        });

        const deviceContext = await browser.newContext({
          viewport: { width: 1440, height: 900 },
        });
        try {
          // Registered through the API: the settings screen for it needs an
          // operation workspace and site access, which no persona has together.
          const deviceId = randomUUID();
          const deviceKey = randomBytes(32).toString('hex');
          const deviceRegistered = await opened.client.POST(
            '/api/v1/sites/{siteId}/devices',
            {
              headers: {
                'x-becomuna-organization':
                  '10000000-0000-4000-8000-000000000013',
              },
              params: {
                path: { siteId: '10000000-0000-4000-8000-000000002001' },
              },
              body: {
                deviceId,
                deviceKey,
                label: 'Browser regression tablet',
                category: 'tablet',
                managed: false,
              },
            },
          );
          assert.equal(
            deviceRegistered.response.status,
            200,
            JSON.stringify(deviceRegistered.error),
          );
          await deviceContext.addInitScript(
            (registration) =>
              globalThis.localStorage.setItem(
                'becomuna.classroom-device',
                JSON.stringify(registration),
              ),
            {
              deviceId,
              deviceKey,
              siteId: '10000000-0000-4000-8000-000000002001',
              label: 'Browser regression tablet',
            },
          );
          const learnerOnDevice = await openSyntheticNativeSession({
            personaKey: 'learner-harbor',
            organizationId: '10000000-0000-4000-8000-000000000013',
            baseUrl: apiUrl,
            accessCode,
          });
          const learnerPage = await signedInPage(
            deviceContext,
            learnerOnDevice,
            '10000000-0000-4000-8000-000000000013',
          );
          await learnerPage.goto(classroomJoinLink);
          await assertWorkspace(learnerPage);
          await learnerPage
            .getByLabel('Device type', { exact: true })
            .selectOption('registered');
          const registeredJoined = learnerPage.waitForResponse(
            (response) =>
              response.request().method() === 'POST' &&
              response
                .url()
                .includes(
                  `/api/v1/class-runs/${classroomConnectRunId}/device-connections`,
                ),
          );
          await learnerPage
            .getByRole('button', { name: 'Join classroom', exact: true })
            .click();
          assert.equal((await registeredJoined).status(), 200);
          await learnerPage
            .getByText('You are connected to the classroom.', {
              exact: true,
            })
            .waitFor();
          coverage.push({
            persona: 'learner-harbor',
            destination: '/learning/classroom-connect',
            check: 'classroom-registered-device-pairing',
          });
          // One open connection per participant: free it for the later join.
          await learnerPage
            .getByRole('button', { name: 'Leave class', exact: true })
            .click();
          await learnerPage
            .getByText('You are disconnected.', {
              exact: true,
            })
            .waitFor();
        } finally {
          await deviceContext.close();
        }

        const displayLink = page.getByRole('link', {
          name: 'Open presentation window',
          exact: true,
        });
        await displayLink.waitFor();
        const displayPath = await displayLink.getAttribute('href');
        assert.ok(displayPath?.startsWith('/classroom/display/'));
        const projector = await context.newPage();
        try {
          await projector.goto(new URL(displayPath, webUrl).toString());
          await projector
            .getByText(classroomActivityTitle, { exact: true })
            .waitFor({ timeout: 60_000 });
          await projector
            .getByText(classroomActivityPrompt, { exact: true })
            .waitFor();
          coverage.push({
            persona: persona.key,
            destination: displayPath.split('#')[0],
            check: 'classroom-display-pairing',
          });
        } finally {
          await projector.close();
        }

        coverage.push({
          persona: persona.key,
          destination: connectDestination,
          check: 'classroom-pairing-release',
        });
        visited.add(connectDestination);

        // Room presence on the same console: an adult leaves on their own;
        // a minor is released only to a collector the server verifies.
        const adultRow = await recordRoomPresence(
          page,
          'Ada Learner',
          'Check in',
        );
        await adultRow
          .getByText('May leave independently', { exact: true })
          .waitFor();
        await recordRoomPresence(page, 'Ada Learner', 'Check out');
        const minorRow = await recordRoomPresence(
          page,
          'Theo Minor',
          'Check in',
        );
        await minorRow
          .getByText('Release to an approved adult', { exact: true })
          .waitFor();
        assert.equal(
          await minorRow.getByRole('button', { name: /^Check out/ }).count(),
          0,
          'a minor who requires release has no direct check-out',
        );
        await minorRow
          .getByRole('button', { name: /^Release to adult/ })
          .click();
        await page
          .getByLabel('Approved adult', { exact: false })
          .selectOption({ label: 'Ruth Guardian' });
        await page
          .getByLabel('I checked this adult', {
            exact: false,
          })
          .check();
        const releaseAccepted = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            new URL(response.url()).pathname.endsWith('/authorized-checkout'),
        );
        await page
          .getByRole('button', { name: 'Confirm release', exact: true })
          .click();
        const releaseResponse = await releaseAccepted;
        assert.equal(
          releaseResponse.status(),
          200,
          await releaseResponse.text(),
        );
        await minorRow.getByText('Departed', { exact: true }).waitFor();
        const adultEntry = await rosterEntry(opened, 'Ada');
        assert.equal(adultEntry.departure, 'self');
        assert.equal(adultEntry.onSite, false);
        const minorEntry = await rosterEntry(opened, 'Theo');
        assert.equal(minorEntry.departure, 'release_required');
        assert.equal(minorEntry.onSite, false);
        coverage.push({
          persona: persona.key,
          destination: connectDestination,
          check: 'classroom-room-presence-release',
        });

        // The registrar (the Class catalog manager) sets the age designation. A
        // designation current enrollments do not satisfy is refused. Room
        // departure then follows the Class on this console.
        const designationScope = '10000000-0000-4000-8000-000000000013';
        const classManager = await openSyntheticNativeSession({
          personaKey: 'registrar',
          organizationId: designationScope,
          baseUrl: apiUrl,
          accessCode,
        });
        const managerContext = await browser.newContext({
          viewport: { width: 1440, height: 900 },
        });
        const classDestination = `/classes/${classroomConnectClassId}`;
        try {
          const managerPage = await signedInPage(
            managerContext,
            classManager,
            designationScope,
          );
          const failedReads = [];
          managerPage.on('response', (response) => {
            if (response.status() >= 400) {
              failedReads.push(
                `${response.status()} ${new URL(response.url()).pathname}`,
              );
            }
          });
          await managerPage.goto(new URL(classDestination, webUrl).toString());
          await assertWorkspace(managerPage);
          try {
            await managerPage
              .getByText('Not designated', { exact: true })
              .first()
              .waitFor();
          } catch (error) {
            mkdirSync(evidence, { recursive: true });
            await managerPage.screenshot({
              path: `${evidence}/class-age-designation.png`,
              fullPage: true,
            });
            throw new Error(
              `Class detail failed: ${failedReads.join(', ') || 'no failed reads'}`,
              { cause: error },
            );
          }
          const designation = managerPage.getByLabel(
            'Age designation (required)',
            { exact: true },
          );
          const submitDesignation = async (expected) => {
            const saved = managerPage.waitForResponse(
              (response) =>
                response.request().method() === 'PUT' &&
                new URL(response.url()).pathname ===
                  `/api/v1/classes/${classroomConnectClassId}/age-policy`,
            );
            await managerPage
              .getByRole('button', { name: 'Set age designation', exact: true })
              .click();
            const response = await saved;
            assert.equal(response.status(), expected, await response.text());
          };
          // Theo is ten, so an 18+ designation is refused.
          await designation.selectOption('adult_only');
          await submitDesignation(422);
          await designation.selectOption('all_ages');
          await managerPage
            .getByLabel('Authorized pickup required', { exact: true })
            .uncheck();
          await submitDesignation(200);
          await managerPage
            .getByText('All ages', { exact: true })
            .first()
            .waitFor();
          await managerPage
            .getByText('Learners may leave alone', { exact: true })
            .waitFor();
          const policy = await classManager.client.GET(
            '/api/v1/classes/{classId}/age-policy',
            { params: { path: { classId: classroomConnectClassId } } },
          );
          assert.equal(policy.response.status, 200);
          assert.equal(policy.data?.ageClassification, 'all_ages');
          assert.equal(policy.data?.authorizedPickupRequired, false);
          assert.equal(policy.data?.canManage, true);
          coverage.push({
            persona: 'registrar',
            destination: classDestination,
            check: 'class-age-designation',
          });
          // The registrar chooses from the sessions that may still change; the
          // whole schedule stays with Class staff and learners.
          const chooseSession = async (form, title) => {
            const field = form.getByRole('combobox', { name: /^Session/ });
            await field.click();
            await field.fill(title);
            await managerPage
              .getByRole('option', { name: new RegExp(title) })
              .first()
              .click();
          };
          const scheduleRead = await opened.client.GET(
            '/api/v1/classes/{classId}/schedule',
            {
              params: { path: { classId: classroomConnectClassId } },
            },
          );
          assert.equal(scheduleRead.response.status, 200);
          const planRow = scheduleRead.data?.items?.find(
            (item) => item.id === classroomPlanOccurrenceId,
          );
          const cancelRow = scheduleRead.data?.items?.find(
            (item) => item.id === classroomCancelOccurrenceId,
          );
          assert.ok(planRow && cancelRow, 'schedule rows for SC-02-08');
          const movedStart = new Date(
            new Date(planRow.startsAt).getTime() + 30 * 60_000,
          ).toISOString();
          const movedEnd = new Date(
            new Date(planRow.endsAt).getTime() + 30 * 60_000,
          ).toISOString();
          const commandForm = (submit) =>
            managerPage.locator('form').filter({
              has: managerPage.getByRole('button', {
                name: submit,
                exact: true,
              }),
            });
          const rescheduleForm = commandForm('Reschedule');
          const cancelForm = commandForm('Cancel session');
          await chooseSession(rescheduleForm, planRow.title);
          await rescheduleForm
            .getByLabel('New start (required)', { exact: true })
            .fill(toDatetimeLocal(movedStart));
          await rescheduleForm
            .getByLabel('New end (required)', { exact: true })
            .fill(toDatetimeLocal(movedEnd));
          const rescheduled = managerPage.waitForResponse(
            (response) =>
              response.request().method() === 'POST' &&
              new URL(response.url()).pathname.endsWith('/reschedule'),
          );
          await rescheduleForm
            .getByRole('button', { name: 'Reschedule', exact: true })
            .click();
          const rescheduledResponse = await rescheduled;
          assert.equal(
            rescheduledResponse.status(),
            200,
            await rescheduledResponse.text(),
          );
          await chooseSession(cancelForm, cancelRow.title);
          const cancelled = managerPage.waitForResponse(
            (response) =>
              response.request().method() === 'POST' &&
              new URL(response.url()).pathname.endsWith('/cancel'),
          );
          await cancelForm
            .getByRole('button', { name: 'Cancel session', exact: true })
            .click();
          await managerPage
            .getByRole('dialog', { name: 'Cancel this session?' })
            .getByRole('button', { name: 'Cancel session', exact: true })
            .click();
          const cancelledResponse = await cancelled;
          assert.equal(
            cancelledResponse.status(),
            200,
            await cancelledResponse.text(),
          );
          coverage.push({
            persona: 'registrar',
            destination: classDestination,
            check: 'sc-02-08-reschedule-cancel',
          });
          visited.add(classDestination);
        } finally {
          await managerContext.close();
        }

        await page.reload();
        await assertWorkspace(page);
        const independentRow = await recordRoomPresence(
          page,
          'Theo Minor',
          'Check in',
        );
        await independentRow
          .getByText('May leave independently', { exact: true })
          .waitFor();
        await recordRoomPresence(page, 'Theo Minor', 'Check out');
        const independentEntry = await rosterEntry(opened, 'Theo');
        assert.equal(independentEntry.departure, 'self');
        assert.equal(independentEntry.onSite, false);
        coverage.push({
          persona: persona.key,
          destination: connectDestination,
          check: 'classroom-departure-follows-class',
        });
      }
      if (persona.key === 'learner-harbor' && classroomJoinLink) {
        const destination = '/learning/classroom-connect';
        // Well formed but never issued, so the refusal is the server's.
        const deniedLink = classroomJoinLink.replace(
          /\.[^.]+$/,
          '.ABCDEFGHJKLMNPQR',
        );
        assert.notEqual(deniedLink, classroomJoinLink);
        await page.goto(deniedLink);
        await assertWorkspace(page);
        await page
          .getByLabel('Learning location', { exact: true })
          .selectOption({ label: 'Harbor Hall' });
        await page
          .getByLabel('Personal device', { exact: true })
          .selectOption('laptop');
        const refused = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            new URL(response.url()).pathname ===
              `/api/v1/class-runs/${classroomConnectRunId}/personal-device-connections`,
        );
        await page
          .getByRole('button', { name: 'Join classroom', exact: true })
          .click();
        const refusal = await refused;
        assert.ok(
          refusal.status() >= 400 && refusal.status() < 500,
          `unissued pairing code: ${refusal.status()}`,
        );
        await page.getByText(/Connection was not confirmed/).waitFor();
        coverage.push({
          persona: persona.key,
          destination,
          check: 'classroom-pairing-denial',
        });
        await page.goto(classroomJoinLink);
        await assertWorkspace(page);
        await page
          .getByRole('heading', { name: 'Classroom Connect', exact: true })
          .waitFor();
        await page
          .getByLabel('Learning location', { exact: true })
          .selectOption({ label: 'Harbor Hall' });
        await page
          .getByLabel('Personal device', { exact: true })
          .selectOption('laptop');
        const joined = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response
              .url()
              .includes(
                `/api/v1/class-runs/${classroomConnectRunId}/personal-device-connections`,
              ),
        );
        await page
          .getByRole('button', { name: 'Join classroom', exact: true })
          .click();
        assert.equal((await joined).status(), 200);
        await page
          .getByText('You are connected to the classroom.', {
            exact: true,
          })
          .waitFor();
        await page
          .getByText('Recent device contact confirmed.', { exact: true })
          .waitFor({ timeout: 90_000 });
        // Joining opens the class over the page, with its question to answer.
        const room = page.getByRole('dialog');
        await room.getByText(classroomActivityPrompt, { exact: true }).waitFor({
          timeout: 60_000,
        });
        const responded = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response.url().includes('/api/v1/activity-releases/') &&
            response.url().endsWith('/responses'),
        );
        await room.getByRole('radio', { name: 'Harbor Hall' }).check();
        await room
          .getByRole('button', { name: 'Send answer', exact: true })
          .click();
        assert.equal((await responded).status(), 200);
        await room
          .getByRole('button', { name: 'Answer sent', exact: true })
          .waitFor();
        const handRaised = page.waitForResponse(
          (response) =>
            response.request().method() === 'PUT' &&
            response.url().endsWith('/hand'),
        );
        await room
          .getByRole('button', { name: 'Raise hand', exact: true })
          .click();
        assert.equal((await handRaised).status(), 200);
        await room
          .getByRole('button', { name: 'Lower hand', exact: true })
          .waitFor();
        await page.screenshot({
          path: evidence + '/learner-class-room.png',
        });
        await room
          .getByRole('button', { name: 'Leave class', exact: true })
          .click();
        await page
          .getByText('You are disconnected.', {
            exact: true,
          })
          .waitFor();
        // Leaving clears the code, so rejoining starts from the link again.
        await page.goto(classroomJoinLink);
        await assertWorkspace(page);
        await page
          .getByLabel('Learning location', { exact: true })
          .selectOption({ label: 'Harbor Hall' });
        await page
          .getByLabel('Personal device', { exact: true })
          .selectOption('laptop');
        const rejoined = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response
              .url()
              .includes(
                `/api/v1/class-runs/${classroomConnectRunId}/personal-device-connections`,
              ),
        );
        await page
          .getByRole('button', { name: 'Join classroom', exact: true })
          .click();
        assert.equal((await rejoined).status(), 200);
        coverage.push({
          persona: persona.key,
          destination,
          check: 'classroom-disconnect-reconnect',
        });
        await inspect(page, persona.key + ' Classroom Connect', 1440);
        coverage.push({
          persona: persona.key,
          destination,
          check: 'classroom-learner-pair-response',
        });
        visited.add(destination);

        const teacherSession = await openSyntheticNativeSession({
          personaKey: 'teacher',
          organizationId: '10000000-0000-4000-8000-000000000013',
          baseUrl: apiUrl,
          accessCode,
        });
        const teacherContext = await browser.newContext({
          viewport: { width: 1440, height: 900 },
        });
        try {
          const teacherPage = await signedInPage(
            teacherContext,
            teacherSession,
            '10000000-0000-4000-8000-000000000013',
          );
          await teacherPage.goto(
            new URL(
              `/sessions/${classroomConnectOccurrenceId}`,
              webUrl,
            ).toString(),
          );
          await assertWorkspace(teacherPage);
          // The teacher shows the counts from inside the class.
          await teacherPage
            .getByRole('button', { name: 'Open class', exact: true })
            .click();
          const teaching = teacherPage.getByRole('dialog');
          const counted = teacherPage.waitForResponse(
            (response) =>
              response.request().method() === 'PUT' &&
              response.url().endsWith('/results'),
          );
          await teaching
            .getByRole('button', { name: 'Show results', exact: true })
            .click();
          assert.equal((await counted).status(), 200);
          await teaching
            .getByRole('button', { name: 'Hide results', exact: true })
            .waitFor();
          await teacherPage.screenshot({
            path: evidence + '/teacher-class-room.png',
          });
          await teaching
            .getByRole('button', {
              name: 'Leave without ending the class',
              exact: true,
            })
            .click();
          const closeActivity = teacherPage.waitForResponse(
            (response) =>
              response.request().method() === 'POST' &&
              new URL(response.url()).pathname.endsWith('/close'),
          );
          await teacherPage
            .getByRole('button', { name: /^Close activity/ })
            .click();
          const activityClosed = await closeActivity;
          assert.equal(
            activityClosed.status(),
            200,
            await activityClosed.text(),
          );
          coverage.push({
            persona: 'teacher',
            destination: `/sessions/${classroomConnectOccurrenceId}`,
            check: 'classroom-close-activity',
          });
          // A run finishes only after everyone is off duty.
          await recordDuty(
            teacherPage,
            'Check out of duty',
            classroomPrimarySupervisionStaffId,
          );
          const finished = teacherPage.waitForResponse(
            (response) =>
              response.request().method() === 'POST' &&
              new URL(response.url()).pathname.endsWith('/finish'),
          );
          await confirmRunCommand(teacherPage, 'Finish run');
          assert.equal(
            (await finished).status(),
            200,
            await (await finished).text(),
          );
          coverage.push({
            persona: 'teacher',
            destination: `/sessions/${classroomConnectOccurrenceId}`,
            check: 'classroom-finish-run',
          });
          const verification = await teacherSession.client.GET(
            '/api/v1/class-sessions/{occurrenceId}/attendance-verification',
            {
              params: {
                path: { occurrenceId: classroomConnectOccurrenceId },
              },
            },
          );
          assert.equal(verification.response.status, 200);
          coverage.push({
            persona: 'teacher',
            destination: `/sessions/${classroomConnectOccurrenceId}`,
            check: 'classroom-attendance-verification-read',
          });
          await teacherPage.goto(
            new URL('/reports/facilitated-sessions', webUrl).toString(),
          );
          await assertWorkspace(teacherPage);
          await teacherPage
            .getByRole('heading', { level: 1 })
            .first()
            .waitFor();
          coverage.push({
            persona: 'teacher',
            destination: '/reports/facilitated-sessions',
            check: 'classroom-evidence-report-smoke',
          });
        } finally {
          await teacherContext.close();
        }
      }
      if (persona.key === 'site-leader') {
        // Native authorized site leader, actual API, production-built UI.
        const scope = {
          organizationId: persona.organizationId,
          operationId: '10000000-0000-4000-8000-000000003001',
          siteId: '10000000-0000-4000-8000-000000002001',
        };
        const headers = { 'x-becomuna-organization': scope.organizationId };
        const settingsDestination = `/organizations/${scope.organizationId}/settings`;
        const siteDestination = `/organizations/${scope.organizationId}/sites/${scope.siteId}/settings`;
        // A separate authorized organization manager creates a facility
        // through the UI. The site leader then reads that same persisted row.
        const manager = await openSyntheticNativeSession({
          personaKey: 'platform-administrator',
          organizationId: scope.organizationId,
          baseUrl: apiUrl,
          accessCode,
        });
        const managerContext = await browser.newContext({
          viewport: { width: 1440, height: 900 },
        });
        const facilityName = 'Browser readback learning space';
        try {
          const managerPage = await managerContext.newPage();
          await managerPage.goto(webUrl);
          await managerPage.evaluate(
            ({ credential, configuration }) => {
              globalThis.sessionStorage.setItem(
                'becomuna.app.token',
                credential,
              );
              globalThis.localStorage.setItem(
                'becomuna.app.context',
                JSON.stringify(configuration),
              );
            },
            {
              credential: manager.credentials.accessToken(),
              configuration: {
                baseUrl: apiUrl,
                organizationId: scope.organizationId,
                operationId: manager.session.workspace.operationId || '',
                siteId: manager.session.workspace.siteId || '',
              },
            },
          );
          // Rooms need the site's physical address: the rooms section says
          // so and links to Location and delivery, where it is added.
          await managerPage.goto(
            new URL(siteDestination + '/rooms', webUrl).toString(),
          );
          await assertWorkspace(managerPage);
          await managerPage
            .getByText(
              /physical address in Location and delivery before adding rooms/,
            )
            .waitFor();
          await managerPage
            .locator('#main-content')
            .getByRole('link', { name: 'Location and delivery', exact: true })
            .last()
            .click();
          await managerPage.waitForURL(opens(siteDestination + '/location'));
          await managerPage
            .getByLabel(/^Address line 1/)
            .fill('1 Harbor Hall Way');
          await managerPage.getByLabel(/^City or locality/).fill('Oakland');
          await managerPage.getByLabel(/^Country/).selectOption('US');
          const located = managerPage.waitForResponse(
            (response) =>
              response.request().method() === 'POST' &&
              response
                .url()
                .endsWith('/sites/' + scope.siteId + '/setup-details'),
          );
          await managerPage
            .getByRole('button', {
              name: 'Save location and delivery',
              exact: true,
            })
            .click();
          assert.equal((await located).status(), 200);
          await managerPage.goto(
            new URL(siteDestination + '/rooms', webUrl).toString(),
          );
          await assertWorkspace(managerPage);
          await managerPage
            .getByLabel('Space name (required)', { exact: true })
            .fill(facilityName);
          await managerPage
            .getByLabel('Space type (required)', { exact: true })
            .selectOption('classroom');
          await managerPage.getByLabel('Capacity', { exact: true }).fill('24');
          await managerPage
            .getByRole('button', { name: 'Create space', exact: true })
            .click();
          const row = managerPage
            .getByRole('row')
            .filter({ hasText: facilityName });
          await row.waitFor();
          await row.getByRole('cell', { name: '24', exact: true }).waitFor();
          const readback = await manager.client.GET(
            '/api/v1/organizations/{organizationId}/spaces',
            {
              headers,
              params: {
                path: { organizationId: scope.organizationId },
                query: { limit: 99 },
              },
            },
          );
          assert.equal(readback.response.status, 200);
          const persisted = readback.data?.items.filter(
            (space) => space.name === facilityName,
          );
          assert.equal(persisted?.length, 1);
          assert.equal(persisted[0].siteId, scope.siteId);
          assert.equal(persisted[0].kind, 'classroom');
          assert.equal(persisted[0].capacity, 24);
          await managerPage.reload();
          await assertWorkspace(managerPage);
          await row.waitFor();
          await row.getByRole('cell', { name: '24', exact: true }).waitFor();
          coverage.push({
            persona: 'platform-administrator',
            destination: siteDestination,
            check: 'facility-create-read-reload',
          });
          // Claiming the site's names moves its pages to /o/<names>, which
          // also opens directly; the UUID address keeps working.
          const names = { organizationSlug: 'harbor', siteSlug: 'harbor-hall' };
          const claimed = await manager.client.POST(
            '/api/v1/organizations/{organizationId}/sites/{siteId}/route-identity',
            {
              headers,
              params: {
                path: {
                  organizationId: scope.organizationId,
                  siteId: scope.siteId,
                },
              },
              body: names,
            },
          );
          assert.equal(claimed.response.status, 200);
          claimedSites.set('harbor/harbor-hall', {
            organizationId: scope.organizationId,
            operationId: scope.operationId,
            siteId: scope.siteId,
          });
          const friendlyRooms = new URL(
            '/o/harbor/harbor-hall/settings/rooms',
            webUrl,
          ).toString();
          for (const address of [
            new URL(siteDestination + '/rooms', webUrl).toString(),
            friendlyRooms,
          ]) {
            await managerPage.goto(address);
            await assertWorkspace(managerPage);
            await managerPage.waitForURL(friendlyRooms);
            await row.waitFor();
          }
          coverage.push({
            persona: 'platform-administrator',
            destination: friendlyRooms,
            check: 'site-name-address-opens-directly',
          });
          // The name can change; the old address then opens the same page.
          claimedSites.set(
            'harbor/harbor-main',
            claimedSites.get('harbor/harbor-hall'),
          );
          await managerPage.goto(
            new URL(siteDestination + '/routes', webUrl).toString(),
          );
          await assertWorkspace(managerPage);
          const siteName = managerPage.getByLabel(/^Site name in the address/);
          await siteName.waitFor();
          assert.equal(await siteName.inputValue(), 'harbor-hall');
          await siteName.fill('harbor-main');
          await managerPage
            .getByRole('button', { name: 'Save site address', exact: true })
            .click();
          await managerPage.waitForURL(
            new URL('/o/harbor/harbor-main/settings/routes', webUrl).toString(),
          );
          await managerPage.goto(friendlyRooms);
          await assertWorkspace(managerPage);
          await managerPage.waitForURL(
            new URL('/o/harbor/harbor-main/settings/rooms', webUrl).toString(),
          );
          await row.waitFor();
          coverage.push({
            persona: 'platform-administrator',
            destination: friendlyRooms,
            check: 'renamed-site-old-address-opens',
          });
          // Documents and compliance: record a fire inspection that expires
          // within its reminder window; it reads back as expiring soon.
          await managerPage.goto(
            new URL(siteDestination + '/documents', webUrl).toString(),
          );
          await assertWorkspace(managerPage);
          await managerPage
            .getByRole('heading', { name: 'Documents and compliance' })
            .first()
            .waitFor();
          await managerPage
            .getByRole('list', { name: 'Advised documents not yet recorded' })
            .getByText('Certificate of occupancy', { exact: true })
            .waitFor();
          await managerPage
            .getByLabel(/^Document type/)
            .selectOption('fire_inspection');
          await managerPage.getByLabel(/^Issued by/).fill('Oakland Fire');
          const soon = new Date(Date.now() + 10 * 86_400_000)
            .toISOString()
            .slice(0, 10);
          await managerPage.getByLabel(/^Expires on/).fill(soon);
          const recorded = managerPage.waitForResponse(
            (response) =>
              response.request().method() === 'PUT' &&
              response.url().includes('/compliance-documents/'),
          );
          await managerPage
            .getByRole('button', { name: 'Record document', exact: true })
            .click();
          assert.equal((await recorded).status(), 200);
          const documents = managerPage.getByRole('list', {
            name: 'Site documents',
          });
          await documents
            .getByText('Fire inspection', { exact: true })
            .first()
            .waitFor();
          await documents.getByText(/Expiring soon/).waitFor();
          const register = await manager.client.GET(
            '/api/v1/organizations/{organizationId}/sites/{siteId}/compliance-documents',
            {
              headers,
              params: {
                path: {
                  organizationId: scope.organizationId,
                  siteId: scope.siteId,
                },
              },
            },
          );
          assert.equal(register.response.status, 200);
          assert.equal(register.data?.documents.length, 1);
          assert.equal(register.data?.documents[0]?.status, 'expiring');
          assert.equal(register.data?.documents[0]?.issuer, 'Oakland Fire');
          coverage.push({
            persona: 'platform-administrator',
            destination: siteDestination + '/documents',
            check: 'compliance-document-record-read',
          });
          // The manager creates a managed Go Link for the site, then pauses
          // it, through the production UI; the API reads both back.
          const goLinksDestination = `/organizations/${scope.organizationId}/go-links`;
          const siteRecord = await manager.client.GET(
            '/api/v1/organizations/{organizationId}/sites/{siteId}',
            {
              headers,
              params: {
                path: {
                  organizationId: scope.organizationId,
                  siteId: scope.siteId,
                },
              },
            },
          );
          assert.equal(siteRecord.response.status, 200);
          const goLinkCode = 'browser-site-link';
          const goLinkTitle = 'Browser site Go Link';
          await managerPage.goto(
            new URL(goLinksDestination, webUrl).toString(),
          );
          await assertWorkspace(managerPage);
          await managerPage
            .getByRole('button', { name: 'New Go Link', exact: true })
            .click();
          const goLinkForm = managerPage.locator('form').filter({
            has: managerPage.getByRole('button', {
              name: 'Create Go Link',
              exact: true,
            }),
          });
          await goLinkForm.getByLabel(/^Code/).fill(goLinkCode);
          await goLinkForm.getByLabel(/^Title/).fill(goLinkTitle);
          const siteChoice = goLinkForm.getByRole('combobox', {
            name: /^Site \(when it opens a site\)/,
          });
          await siteChoice.click();
          await siteChoice.fill(siteRecord.data.name);
          await managerPage
            .getByRole('option')
            .filter({ hasText: siteRecord.data.name })
            .first()
            .click();
          const goLinkCreated = managerPage.waitForResponse(
            (r) =>
              r.request().method() === 'POST' && r.url().endsWith('/go-links'),
          );
          await goLinkForm
            .getByRole('button', { name: 'Create Go Link', exact: true })
            .click();
          assert.equal((await goLinkCreated).status(), 200);
          await managerPage.getByText('Go Link created.').waitFor();
          await managerPage.keyboard.press('Escape');
          const goLinkRow = managerPage
            .getByRole('row')
            .filter({ hasText: goLinkTitle });
          await goLinkRow.waitFor();
          const readGoLink = async () => {
            const listed = await manager.client.GET(
              '/api/v1/organizations/{organizationId}/go-links',
              {
                headers,
                params: {
                  path: { organizationId: scope.organizationId },
                  query: { limit: 10, search: goLinkCode },
                },
              },
            );
            assert.equal(listed.response.status, 200);
            const matches = listed.data?.items.filter(
              (item) => item.code === goLinkCode,
            );
            assert.equal(matches?.length, 1);
            return matches[0];
          };
          const createdLink = await readGoLink();
          assert.equal(createdLink.kind, 'site');
          assert.equal(createdLink.siteId, scope.siteId);
          assert.equal(createdLink.state, 'active');
          await goLinkRow
            .getByRole('button', { name: `Pause ${goLinkTitle}`, exact: true })
            .click();
          await goLinkRow.getByText('Paused', { exact: true }).waitFor();
          assert.equal((await readGoLink()).state, 'paused');
          await inspect(managerPage, 'platform-administrator Go Links', 1440);
          coverage.push({
            persona: 'platform-administrator',
            destination: goLinksDestination,
            check: 'go-link-create-pause-readback',
          });
          const peopleUrl =
            '/organizations/' + scope.organizationId + '/people';
          await managerPage.goto(new URL(peopleUrl, webUrl).toString());
          const email = 'pending-registrar@example.test';
          const form = managerPage.locator('form').filter({
            has: managerPage.getByRole('button', {
              name: 'Create invitation',
              exact: true,
            }),
          });
          // With one operation a registrar's role covers the organization, and
          // no other level is offered.
          await form.getByLabel(/^Role /).selectOption('registrar');
          const places = form.getByLabel(/^Applies to/).locator('option');
          await places
            .filter({ hasText: 'Whole organization' })
            .waitFor({ state: 'attached' });
          await managerPage.waitForFunction(
            () =>
              ![...globalThis.document.querySelectorAll('option')].some(
                (option) => option.textContent === 'Program operation',
              ),
          );
          // An organization that runs separate programs chooses among them.
          const answerStructure = async (multipleOperations) => {
            const answered = await manager.client.PUT(
              '/api/v1/organizations/{organizationId}/structure',
              {
                headers,
                params: { path: { organizationId: scope.organizationId } },
                body: { multipleSites: false, multipleOperations },
              },
            );
            assert.equal(answered.response.status, 200);
          };
          await answerStructure(true);
          await managerPage.reload();
          await form.getByLabel(/^Given name/).fill('Pending');
          await form.getByLabel(/^Family name/).fill('Registrar');
          await form.getByLabel(/^Email/).fill(email);
          await form.getByLabel(/^Role /).selectOption('registrar');
          await form.getByLabel(/^Applies to/).selectOption('operation');
          // The operation is chosen by name; the request still carries its id.
          const operations = await manager.client.GET(
            '/api/v1/organizations/{organizationId}/operations',
            {
              headers,
              params: {
                path: { organizationId: scope.organizationId },
                query: { limit: 99 },
              },
            },
          );
          assert.equal(operations.response.status, 200);
          const operationName = operations.data?.items.find(
            (operation) => operation.id === scope.operationId,
          )?.name;
          assert.ok(operationName);
          const scopeChoice = form.getByRole('combobox', {
            name: /^Assigned organization, site or class/,
          });
          await scopeChoice.click();
          await scopeChoice.fill(operationName);
          // An option's name also carries its description (the operation kind).
          await managerPage
            .getByRole('option')
            .filter({ hasText: operationName })
            .first()
            .click();
          const issued = managerPage.waitForResponse(
            (r) =>
              r.request().method() === 'POST' &&
              r.url().endsWith('/invitations'),
          );
          await form.getByRole('button', { name: 'Create invitation' }).click();
          const response = await issued;
          assert.equal(response.status(), 201);
          assert.equal(
            response.request().postDataJSON().scopeId,
            scope.operationId,
          );
          const invitation = await response.json();
          await answerStructure(false);
          const staffRow = managerPage
            .getByRole('row')
            .filter({ hasText: email });
          await staffRow.waitFor();
          await managerPage.reload();
          await staffRow.waitFor();
          // An invited person is listed under Everyone before accepting.
          await managerPage.goto(new URL('/people', webUrl).toString());
          await managerPage
            .getByRole('row')
            .filter({ hasText: 'Pending Registrar' })
            .getByText(/invited/i)
            .first()
            .waitFor();
          await managerPage.screenshot({
            path: evidence + '/people-everyone-invited.png',
            fullPage: true,
          });
          await managerPage.goto(new URL(peopleUrl, webUrl).toString());
          await staffRow.waitFor();
          const guest = createBecomunaClient({ baseUrl: apiUrl });
          const registration = await guest.POST('/api/v1/auth/registrations', {
            body: {
              email,
              accessCode,
              invitationCode: invitation.invitationCode,
            },
          });
          assert.equal(registration.response.status, 201);
          let token = registration.data.credential;
          const personal = createBecomunaClient({
            baseUrl: apiUrl,
            accessToken: () => token,
          });
          const readPending = async () => {
            const result = await personal.GET('/api/v1/me/role-invitations');
            assert.equal(result.response.status, 200);
            return result.data.items.map((item) => item.assignmentId);
          };
          assert.deepEqual(await readPending(), [invitation.assignmentId]);
          const inviteContext = await browser.newContext({
            viewport: { width: 390, height: 844 },
          });
          try {
            const recipient = await inviteContext.newPage();
            await recipient.goto(webUrl);
            await recipient.evaluate(
              (credential) =>
                globalThis.sessionStorage.setItem(
                  'becomuna.app.token',
                  credential,
                ),
              token,
            );
            const destination = new URL(
              '/me/role-invitation',
              webUrl,
            ).toString();
            // The offered role is its own screen before the workspace.
            await recipient.goto(webUrl);
            const welcome = recipient.getByRole('heading', {
              name: 'Welcome, Pending',
            });
            await welcome.waitFor();
            assert.equal(
              await recipient.locator('[data-product-shell]').count(),
              0,
            );
            await recipient.screenshot({
              path: evidence + '/role-acceptance.png',
              fullPage: true,
            });
            // "Not now" opens the workspace and lasts through a reload.
            await recipient.getByRole('button', { name: 'Not now' }).click();
            await assertWorkspace(recipient);
            await recipient.reload();
            await assertWorkspace(recipient);
            assert.deepEqual(await readPending(), [invitation.assignmentId]);
            await recipient.evaluate(() =>
              globalThis.sessionStorage.removeItem(
                'becomuna.app.roles-deferred',
              ),
            );
            await recipient.goto(webUrl);
            await welcome.waitFor();
            const accept = recipient.getByRole('button', {
              name: /^Accept .+ at .+/,
            });
            await accept.waitFor();
            assert.equal(await accept.count(), 1);
            const acceptance = recipient.waitForResponse(
              (r) =>
                r.request().method() === 'POST' &&
                r.url().endsWith('/' + invitation.assignmentId + '/acceptance'),
            );
            await accept.click();
            assert.equal((await acceptance).status(), 200);
            await recipient.waitForURL(webUrl + '/');
            // Wait for the restored authenticated shell after acceptance before
            // leaving it. Role acceptance can re-resolve the operation and
            // briefly unmount the shell; navigate through the user's actual
            // account action, then prove the empty read survives a full reload.
            await assertWorkspace(recipient);
            // Opening the accepted workspace replaces the session credential.
            token = await recipient.evaluate(() =>
              globalThis.sessionStorage.getItem('becomuna.app.token'),
            );
            assert.deepEqual(await readPending(), []);
            const noPending = recipient.getByText(
              'No pending role invitations.',
              { exact: true },
            );
            try {
              await openRoleInvitations(recipient);
              await recipient.waitForURL(destination);
              await noPending.waitFor();
              await recipient.reload();
              await assertWorkspace(recipient);
              await noPending.waitFor();
              assert.deepEqual(await readPending(), []);
            } catch (error) {
              // The runner uses disposable synthetic data; retain the relevant
              // screen when this post-acceptance regression fails.
              await recipient
                .screenshot({
                  path: evidence + '/invited-registrar-post-acceptance.png',
                  fullPage: true,
                })
                .catch(() => undefined);
              globalThis.console.error('Post-acceptance view:', {
                pathname: new URL(recipient.url()).pathname,
                main: await recipient
                  .locator('#main-content')
                  .innerText({ timeout: 2000 })
                  .catch(() => 'Unavailable'),
              });
              throw error;
            }
            await managerPage.reload();
            await staffRow.getByText(/^accepted$/i).waitFor();
            coverage.push({
              persona: 'invited-registrar',
              destination: peopleUrl,
              check: 'staff-invitation-create-discover-accept-reload',
            });
            // The accepted person appears once in the directory and opens one
            // person record that lists the accepted role.
            const directory = managerPage.getByRole('table', {
              name: 'People',
            });
            await managerPage
              .getByLabel('Search', { exact: true })
              .fill('Pending');
            // Wait for the filtered read itself: the loading text can be
            // absent before that request starts, and the unfiltered rows it
            // replaces may also list this person.
            const filteredRead = managerPage.waitForResponse(
              (response) =>
                response.request().method() === 'GET' &&
                new URL(response.url()).pathname.endsWith('/people-view') &&
                new URL(response.url()).searchParams.get('name') === 'Pending',
            );
            await managerPage
              .getByRole('button', { name: 'Apply filters' })
              .click();
            await managerPage.waitForURL(
              (url) => url.searchParams.get('name') === 'Pending',
            );
            assert.equal((await filteredRead).status(), 200);
            await managerPage
              .getByText('Loading people.', { exact: true })
              .waitFor({ state: 'detached' });
            const personLink = directory.getByRole('button', {
              name: 'Pending Registrar',
              exact: true,
            });
            // The table can re-render while its read settles; wait until the
            // person is listed, then require exactly one entry for them.
            await personLink.first().waitFor();
            for (
              let attempt = 0;
              attempt < 50 && (await personLink.count()) !== 1;
              attempt += 1
            ) {
              await delay(100);
            }
            assert.equal(await personLink.count(), 1);
            // A new personal list appears among the rail's views.
            const rail = managerPage.getByRole('navigation', {
              name: 'People views',
            });
            await rail
              .getByRole('button', { name: 'New list', exact: true })
              .click();
            const listSaved = managerPage.waitForResponse(
              (response) =>
                response.request().method() === 'PUT' &&
                /\/person-lists\/[0-9a-f-]+$/.test(
                  new URL(response.url()).pathname,
                ),
            );
            await rail
              .getByRole('textbox', { name: /^List name/ })
              .fill('Registrar follow-up');
            await rail
              .getByRole('button', { name: 'Save', exact: true })
              .click();
            assert.equal((await listSaved).status(), 200);
            await rail
              .getByRole('button', { name: /^Registrar follow-up/ })
              .waitFor({ state: 'attached' });
            // The name opens the person beside the directory, kept in the
            // address; the drawer leads on to the full record.
            await personLink.click();
            await managerPage.waitForURL(
              (url) =>
                recordId(url.searchParams.get('person') ?? '') ===
                invitation.personId,
            );
            const summary = managerPage.getByRole('dialog', {
              name: 'Person summary',
            });
            await summary
              .getByRole('heading', { name: 'Pending Registrar' })
              .waitFor();
            await summary.getByText(/^Registrar ·/).waitFor();
            await inspect(
              managerPage,
              'platform-administrator person summary',
              1440,
            );
            // People circles: a favorite marked in the drawer is saved,
            // pressed, and counted in the rail's Favorites view.
            const favoriteSaved = managerPage.waitForResponse(
              (response) =>
                response.request().method() === 'PUT' &&
                new URL(response.url()).pathname.endsWith(
                  '/people/' + invitation.personId + '/favorite',
                ),
            );
            await summary
              .getByRole('button', { name: 'Add to favorites', exact: true })
              .click();
            assert.equal((await favoriteSaved).status(), 200);
            await summary
              .getByRole('button', {
                name: 'Remove from favorites',
                exact: true,
                pressed: true,
              })
              .waitFor();
            await managerPage
              .getByRole('navigation', { name: 'People views' })
              .getByRole('button', { name: /^Favorites\b.*1/ })
              .first()
              .waitFor({ state: 'attached' });
            await summary
              .getByRole('link', { name: 'Open full profile', exact: true })
              .click();
            const recordUrl = peopleUrl + '/' + invitation.personId;
            // The person link carries the applied directory search, so the
            // record's breadcrumb leads back to the same filtered directory.
            await managerPage.waitForURL(
              (url) =>
                appPath(url) === new URL(recordUrl, webUrl).pathname &&
                new URL(
                  '?' + (url.searchParams.get('people') ?? ''),
                  url,
                ).searchParams.get('name') === 'Pending',
            );
            await managerPage
              .getByRole('heading', { name: 'Pending Registrar' })
              .first()
              .waitFor();
            await managerPage.getByRole('tab', { name: 'Access' }).click();
            const roleList = managerPage.getByRole('list', {
              name: 'Roles for Pending Registrar',
            });
            await roleList.getByText('Registrar', { exact: true }).waitFor();
            await roleList.getByText('Active', { exact: true }).waitFor();
            await managerPage.reload();
            await managerPage
              .getByRole('heading', { name: 'Pending Registrar' })
              .first()
              .waitFor();
            coverage.push({
              persona: 'platform-administrator',
              destination: recordUrl,
              check: 'person-directory-record-roles-reload',
            });
            // A role end date saved from the record persists and appears in
            // the audited activity with who made the change.
            const endsOn = new Date(Date.now() + 30 * 86_400_000);
            const pad = (part) => String(part).padStart(2, '0');
            await managerPage.getByRole('tab', { name: 'Access' }).click();
            await managerPage
              .getByLabel('End registrar role on (local time)')
              .fill(
                `${endsOn.getFullYear()}-${pad(endsOn.getMonth() + 1)}-${pad(endsOn.getDate())}T09:00`,
              );
            await managerPage
              .getByRole('button', { name: 'Save end date', exact: true })
              .click();
            await managerPage
              .getByText('Role end date saved.', { exact: true })
              .waitFor();
            // The same manager gives a finance role, which opens billing.
            const financeForm = managerPage.locator('form').filter({
              has: managerPage.getByRole('button', { name: 'Assign role' }),
            });
            // It waits for a birth date that shows the person is an adult.
            await financeForm.getByLabel(/^Role/).selectOption('finance');
            await financeForm
              .getByRole('button', { name: 'Assign role' })
              .click();
            await managerPage
              .getByText(/This role is only for adults\./)
              .waitFor();
            await inspect(managerPage, 'adult role refusal', 390);
            await addAdultProfile(managerPage);
            await financeForm.getByLabel(/^Role/).selectOption('finance');
            await financeForm
              .getByRole('button', { name: 'Assign role' })
              .click();
            await managerPage.getByText('Role assigned.').waitFor();
            await roleList.getByText('Finance', { exact: true }).waitFor();
            await managerPage.reload();
            await managerPage.getByRole('tab', { name: 'Activity' }).click();
            await managerPage
              .getByRole('list', { name: 'Activity for Pending Registrar' })
              .getByText(/^Role end date changed by /)
              .first()
              .waitFor();
            await managerPage.getByRole('tab', { name: 'Schedule' }).click();
            await managerPage
              .getByRole('heading', { name: 'Next two weeks', exact: true })
              .waitFor();
            coverage.push({
              persona: 'platform-administrator',
              destination: recordUrl,
              check: 'person-record-role-end-audit-schedule',
            });
          } finally {
            await inviteContext.close();
            await personal.DELETE('/api/v1/auth/sessions/current');
          }
          // The same manager sets the policy a guardian agrees to before a
          // child joins one of this class's study groups.
          const groupClass = '1000000b-0000-4000-8000-000000000007';
          await managerPage.goto(
            new URL(`/classes/${groupClass}`, webUrl).toString(),
          );
          await assertWorkspace(managerPage);
          await managerPage
            .getByText('None. Only adults can join.', { exact: true })
            .waitFor();
          await managerPage
            .getByLabel('Policy name (required)', { exact: true })
            .fill('Browser study group rules');
          await managerPage
            .getByLabel('What guardians agree to (required)', { exact: true })
            .fill(
              'A teacher starts each group and can read its messages. A guardian can withdraw at any time.',
            );
          const policyForm = managerPage.locator('form').filter({
            has: managerPage.getByLabel('Policy name (required)', {
              exact: true,
            }),
          });
          await policyForm
            .getByRole('button', { name: 'Publish policy', exact: true })
            .click();
          await managerPage
            .getByText('Browser study group rules', { exact: true })
            .waitFor();
          await managerPage
            .getByRole('button', {
              name: 'Read Browser study group rules',
              exact: true,
            })
            .click();
          await managerPage
            .getByText('A teacher starts each group and can read', {
              exact: false,
            })
            .filter({ visible: true })
            .first()
            .waitFor();
          await inspect(managerPage, 'manager study group policy', 1440);
          coverage.push({
            persona: 'platform-administrator',
            destination: `/classes/${groupClass}`,
            check: 'study-group-participation-policy',
          });
        } finally {
          await managerContext.close();
          await manager.logout();
        }
        // Organization settings is a section of the organization; its sites
        // open from the same record.
        await page.goto(new URL(settingsDestination, webUrl).toString());
        await assertWorkspace(page);
        await page.waitForURL(
          (url) => url.searchParams.get('section') === 'settings',
        );
        await page.getByRole('tab', { name: 'Sites', exact: true }).click();
        await page
          .getByRole('link', { name: 'Harbor Hall', exact: true })
          .click();
        await page.waitForURL(opens(siteDestination));
        await page
          .getByRole('heading', { name: 'Site settings', exact: true })
          .waitFor();
        await page
          .getByRole('link', { name: 'Open Launch Studio', exact: true })
          .waitFor();
        // Site settings has a section menu like personal settings; a
        // delegated leader sees the site's sections but not the
        // organization's.
        const settingsMenu = page.getByRole('navigation', {
          name: 'Settings categories',
        });
        for (const label of [
          'Overview',
          'Profile',
          'Location and delivery',
          'Rooms and spaces',
          'Documents and compliance',
          'Website and brand',
        ]) {
          await settingsMenu
            .getByRole('link', { name: label, exact: true })
            .waitFor();
        }
        assert.equal(
          await settingsMenu
            .getByRole('link', { name: 'Close site', exact: true })
            .count(),
          0,
        );
        await settingsMenu
          .getByRole('link', { name: 'Website and brand', exact: true })
          .click();
        await page.waitForURL(opens(siteDestination + '/website'));
        await page
          .getByRole('link', { name: 'Manage website and brand', exact: true })
          .waitFor();
        await page.goto(new URL(siteDestination + '/rooms', webUrl).toString());
        await assertWorkspace(page);
        assert.equal(
          await page
            .getByRole('button', { name: 'Save site address', exact: true })
            .count(),
          0,
          'Delegated site leader does not receive organization-only commands',
        );
        assert.equal(
          await page
            .getByRole('button', { name: 'Create space', exact: true })
            .count(),
          0,
        );
        const delegatedFacility = page
          .getByRole('row')
          .filter({ hasText: facilityName });
        await delegatedFacility.waitFor();
        await delegatedFacility
          .getByRole('cell', { name: '24', exact: true })
          .waitFor();
        const delegatedRead = await opened.client.GET(
          '/api/v1/organizations/{organizationId}/spaces',
          {
            headers,
            params: {
              path: { organizationId: scope.organizationId },
              query: { limit: 99 },
            },
          },
        );
        assert.equal(delegatedRead.response.status, 200);
        assert.equal(
          delegatedRead.data?.items.filter(
            (space) =>
              space.name === facilityName && space.siteId === scope.siteId,
          ).length,
          1,
        );
        await page.goto(
          new URL(siteDestination + '/profile', webUrl).toString(),
        );
        await assertWorkspace(page);
        const nameField = page.getByLabel('Site display name (required)', {
          exact: true,
        });
        const revisedName = 'Harbor site profile readback';
        await nameField.fill(revisedName);
        const savedProfile = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response.url().endsWith('/sites/' + scope.siteId + '/profile'),
        );
        await page
          .getByRole('button', { name: 'Save site profile', exact: true })
          .click();
        assert.equal((await savedProfile).status(), 200);
        const profile = await opened.client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
          {
            headers,
            params: {
              path: {
                organizationId: scope.organizationId,
                siteId: scope.siteId,
              },
            },
          },
        );
        assert.equal(profile.data?.name, revisedName);
        assert.ok(profile.data.profileRevision);
        await page.reload();
        await assertWorkspace(page);
        assert.equal(await nameField.inputValue(), revisedName);
        await settingsMenu
          .getByRole('link', { name: 'Overview', exact: true })
          .click();
        await page
          .getByRole('link', { name: 'Open Launch Studio', exact: true })
          .click();
        await page
          .getByRole('heading', { name: 'Site launch', exact: true })
          .waitFor();
        await page.getByText(revisedName, { exact: true }).waitFor();
        await page
          .locator('#main-content')
          .getByRole('link', { name: 'Site settings', exact: true })
          .click();
        await page
          .getByRole('heading', { name: 'Set up and launch', exact: true })
          .waitFor();
        coverage.push({
          persona: persona.key,
          destination: siteDestination,
          check: 'site-profile-save-read-reload-launch',
        });
        await inspect(page, 'Standard site settings delegated leader', 390);
        await inspect(page, 'Standard site settings delegated leader', 1440);
        coverage.push({
          persona: persona.key,
          destination: settingsDestination,
        });
        coverage.push({ persona: persona.key, destination: siteDestination });
        visited.add(settingsDestination);
        visited.add(siteDestination);
        // Launch Studio's website step (0176, 0177) is the six-step studio
        // over the seeded designs. The site leader, who manages this site but
        // not the organization, chooses a design, writes the content, saves
        // the website's brand and a revision through the canonical API, and
        // reopens it from the persisted revision.
        const studioPage = page;
        const studioFailures = [];
        const recordStudioFailure = async (response) => {
          if (response.url().includes('/api/v1/') && response.status() >= 400)
            studioFailures.push(
              `${response.request().method()} ${new URL(response.url()).pathname} ${response.status()} ${(await response.text().catch(() => '')).slice(0, 300)}`,
            );
        };
        studioPage.on('response', recordStudioFailure);
        const websiteDestination = `/organizations/${scope.organizationId}/operations/${scope.operationId}/sites/${scope.siteId}/website`;
        await studioPage.goto(new URL(websiteDestination, webUrl).toString());
        await studioPage
          .getByRole('heading', { name: 'Website & Brand', exact: true })
          .waitFor();
        const step = (name) =>
          studioPage
            .getByRole('button', { name: new RegExp(name) })
            .first()
            .click();
        await studioPage.getByRole('radio', { name: /^Atlas/ }).check();
        // The chosen design draws a wireframe of the chosen page through the
        // API's pinned renderer.
        const wireframe = studioPage
          .frameLocator('main iframe')
          .first()
          .locator('#site-page-home');
        await wireframe
          .getByText('A short welcome that says who the site serves.')
          .first()
          .waitFor();
        await studioPage
          .getByRole('combobox', { name: 'Preview page structure' })
          .selectOption('contact');
        await wireframe.getByText('How to reach you').first().waitFor();
        // Site Story reuse is recorded as a consent from the studio.
        await step('Content Consent');
        await studioPage
          .getByText('Site Story is not shared with your website', {
            exact: true,
          })
          .waitFor();
        await studioPage
          .getByRole('checkbox', {
            name: /Allow website copy suggestions from this Site Story/,
          })
          // The box follows the recorded decision, not the click.
          .click();
        await studioPage
          .getByText('Site Story reuse recorded.', { exact: true })
          .waitFor();
        await studioPage
          .getByText('Site Story is shared with your website', { exact: true })
          .waitFor();
        await step('Brand Identity');
        await studioPage
          .getByRole('textbox', { name: /^Site identity/ })
          .fill('Harbor Learning Collective');
        await step('Your Content');
        await studioPage.getByRole('radio', { name: /^About us/ }).check();
        await studioPage
          .getByRole('textbox', { name: /^About/ })
          .fill('Community-rooted learning for adults and families.');
        await studioPage.getByRole('radio', { name: /^Contact/ }).check();
        await studioPage
          .getByRole('textbox', { name: /^Public contact/ })
          .fill('learning@example.org');
        await step('Review & Finish');
        // The unsaved draft, drawn in its chosen colors before saving.
        await studioPage
          .getByRole('heading', { name: 'Unsaved draft', exact: true })
          .waitFor();
        await studioPage
          .frameLocator('main iframe')
          .first()
          .locator('body')
          .getByText('Community-rooted learning for adults and families.')
          .first()
          .waitFor({ state: 'attached' });
        await studioPage
          .getByRole('button', { name: 'Save version', exact: true })
          .click();
        await studioPage
          .getByText('Website revision saved.')
          .waitFor()
          .catch(async (error) => {
            const visible = await studioPage
              .locator('main')
              .innerText()
              .catch(() => '');
            throw new Error(
              `The website studio save did not complete.\nAPI failures:\n${studioFailures.join('\n') || 'none'}\nPage:\n${visible.slice(0, 2000)}`,
              { cause: error },
            );
          });
        studioPage.off('response', recordStudioFailure);
        assert.deepEqual(studioFailures, [], 'No studio request failed');
        await studioPage
          .getByRole('button', { name: 'Create preview link', exact: true })
          .waitFor();
        await studioPage
          .getByRole('heading', { name: 'Unsaved draft', exact: true })
          .waitFor({ state: 'detached' });
        await studioPage.reload();
        await studioPage
          .getByRole('heading', { name: 'Website & Brand', exact: true })
          .waitFor();
        await step('Review & Finish');
        await studioPage
          .getByText('All changes saved', { exact: true })
          .waitFor();
        await step('Content Consent');
        await studioPage
          .getByText('Site Story is shared with your website', { exact: true })
          .waitFor();
        await step('Choose Wireframe');
        assert.equal(
          await studioPage.getByRole('radio', { name: /^Atlas/ }).isChecked(),
          true,
          'The saved design reopens from the persisted revision',
        );
        await inspect(studioPage, 'Website studio', 1440);
        coverage.push({
          persona: persona.key,
          destination: websiteDestination,
          check: 'website-studio-save-reload',
        });
        // The question form is off until someone turns it on, and stays one
        // form when its wording changes.
        const questionForm = studioPage.locator('section').filter({
          has: studioPage.getByRole('heading', {
            name: 'Questions from visitors',
            exact: true,
          }),
        });
        await questionForm.getByText(/^The form is off\./).waitFor();
        const saveQuestionForm = async (button, wording, revision) => {
          await questionForm
            .getByLabel('What visitors read before they send (required)', {
              exact: true,
            })
            .fill(wording);
          const saved = studioPage.waitForResponse(
            (response) =>
              response.request().method() === 'POST' &&
              response.url().endsWith('/forms'),
          );
          await questionForm
            .getByRole('button', { name: button, exact: true })
            .click();
          const response = await saved;
          assert.equal(response.status(), 200);
          const form = await response.json();
          assert.equal(form.revision, revision);
          return form.id;
        };
        const firstForm = await saveQuestionForm(
          'Turn on the form',
          'We reply by email.',
          1,
        );
        await questionForm.getByText(/^The form is ready/).waitFor();
        assert.equal(
          await saveQuestionForm(
            'Save new wording',
            'We reply by email within two days.',
            2,
          ),
          firstForm,
          'New wording updates the same form',
        );
        coverage.push({
          persona: persona.key,
          destination: websiteDestination,
          check: 'website-question-form',
        });
        visited.add(websiteDestination);
        // A complete website from its files, for more than the studio writes.
        await runWebsiteFileJourney({
          page: studioPage,
          webUrl,
          destination: websiteDestination,
          design: 'Atlas',
        });
        await inspect(studioPage, 'Website file', 1440);
        coverage.push({
          persona: persona.key,
          destination: websiteDestination,
          check: 'website-file-save-reload',
        });
        const created = await opened.client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
          {
            headers,
            params: { path: scope },
            body: { idempotencyKey: 'browser-launch-workspace' },
          },
        );
        assert.equal(created.response.status, 200);
        assert.ok(created.data?.id);
        const path = { ...scope, launchId: created.data.id };
        const destination = `/organizations/${scope.organizationId}/operations/${scope.operationId}/sites/${scope.siteId}/launches/${path.launchId}`;
        await page.goto(new URL(destination, webUrl).toString());
        await assertWorkspace(page);
        const openWorkspace = page.getByRole('button', {
          name: 'Open Launch Studio',
          exact: true,
        });
        await openWorkspace.waitFor();
        const opening = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response.url().endsWith('/' + path.launchId + '/workspace'),
        );
        await openWorkspace.click();
        assert.equal((await opening).status(), 200);
        const name = page.locator('li').filter({
          has: page.getByText('Institution name (required)', { exact: true }),
        });
        await name
          .getByRole('button', { name: 'Review field', exact: true })
          .click();
        await page
          .getByLabel('Institution name (required)', { exact: true })
          .fill('Harbor evening academy');
        const save = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response.url().endsWith('/website_brand/brief-revisions'),
        );
        await page
          .getByRole('button', { name: 'Save confirmed value', exact: true })
          .click();
        assert.equal((await save).status(), 200);
        await name
          .getByText('Harbor evening academy', { exact: true })
          .waitFor();

        const sourceTitle = 'Browser website reference';
        const sourceUri = 'https://example.invalid/harbor';
        await page
          .getByRole('button', { name: 'Website reference', exact: true })
          .click();
        await page
          .getByLabel('Source title (required)', { exact: true })
          .fill(sourceTitle);
        await page
          .getByLabel('Website address (required)', { exact: true })
          .fill(sourceUri);
        await page
          .getByLabel('Rights basis (required)', { exact: true })
          .selectOption('public_reference');
        const added = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response.url().endsWith('/' + path.launchId + '/inputs'),
        );
        await page
          .getByRole('button', {
            name: 'Save source to selected workstream',
            exact: true,
          })
          .click();
        assert.equal((await added).status(), 200);
        const reference = page.locator('li').filter({
          has: page.getByText(sourceTitle, { exact: true }),
        });
        await reference.getByText(sourceUri, { exact: true }).waitFor();
        // Use a retained text source and the canonical manual proposal command
        // to exercise the same evidence and approval interface as AI proposals.
        const sourceText = 'Working adults seeking evening education';
        await page
          .getByRole('button', { name: 'Notes or pasted text', exact: true })
          .click();
        await page
          .getByLabel('Source title (required)', { exact: true })
          .fill('Browser audience evidence');
        await page
          .getByLabel('Notes or source text (required)', { exact: true })
          .fill(sourceText);
        await page
          .getByLabel('Rights basis (required)', { exact: true })
          .selectOption('owned');
        const textSaved = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response.url().endsWith('/' + path.launchId + '/inputs'),
        );
        await page
          .getByRole('button', {
            name: 'Save source to selected workstream',
            exact: true,
          })
          .click();
        const textResponse = await textSaved;
        assert.equal(textResponse.status(), 200);
        const textInput = await textResponse.json();
        assert.ok(textInput.id);
        const workstreamPath = { ...path, workstream: 'website_brand' };
        const manual = await opened.client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/workstreams/{workstream}/proposals',
          {
            headers,
            params: { path: workstreamPath },
            body: {
              baseBriefRevision: 1,
              idempotencyKey: 'browser-evidence-proposal',
              changes: {
                set: {
                  'audience.primary': {
                    state: 'known',
                    basis: 'source',
                    value: sourceText,
                    evidence: [
                      {
                        inputId: textInput.id,
                        start: 0,
                        end: sourceText.length,
                      },
                    ],
                  },
                },
                clear: [],
              },
            },
          },
        );
        assert.equal(manual.response.status, 200);
        assert.ok(manual.data?.id);
        await page.reload();
        await assertWorkspace(page);
        await page
          .getByRole('button', { name: 'Inspect evidence (1)', exact: true })
          .click();
        await page
          .locator('blockquote')
          .filter({ hasText: sourceText })
          .waitFor();
        const applied = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response.url().endsWith('/' + manual.data.id + '/decision'),
        );
        await page
          .getByRole('button', { name: 'Apply proposed changes', exact: true })
          .click();
        assert.equal((await applied).status(), 200);
        const audience = page.locator('li').filter({
          has: page.getByText('Primary audience (required)', { exact: true }),
        });
        await audience.getByText(sourceText, { exact: true }).waitFor();
        // Reload rather than rely on local component state.
        await page.reload();
        await assertWorkspace(page);
        await name
          .getByText('Harbor evening academy', { exact: true })
          .waitFor();
        await reference.getByText(sourceUri, { exact: true }).waitFor();
        for (const width of [390, 1440]) {
          await inspect(page, 'Launch Studio site leader', width);
          await page.screenshot({
            path: evidence + '/site-leader-launch-' + width + '.png',
            fullPage: true,
          });
        }
        const saved = await opened.client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/workstreams/{workstream}',
          {
            headers,
            params: { path: { ...path, workstream: 'website_brand' } },
          },
        );
        assert.equal(saved.response.status, 200);
        assert.equal(
          saved.data?.fields['institution.name']?.value,
          'Harbor evening academy',
        );
        assert.equal(saved.data?.fields['audience.primary']?.value, sourceText);
        assert.equal(saved.data?.briefRevision, 2);
        const reviewed = await opened.client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/workstreams/{workstream}/proposals',
          { headers, params: { path: workstreamPath } },
        );
        assert.equal(
          reviewed.data?.items.find((item) => item.id === manual.data.id)
            ?.state,
          'applied',
        );
        const sources = await opened.client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/inputs',
          { headers, params: { path } },
        );
        assert.equal(sources.response.status, 200);
        assert.equal(
          sources.data?.items.filter((item) => item.sourceUri === sourceUri)
            .length,
          1,
        );
        const readiness = await opened.client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/workspace',
          { headers, params: { path } },
        );
        assert.equal(readiness.data?.readiness.published.ready, false);
        assert.equal(readiness.data?.readiness.operate.ready, false);
        coverage.push({ persona: persona.key, destination });
        visited.add(destination);

        // The guided studio opens with forms. Its site details are the
        // same details as site settings: one save shows in both.
        const studioDestination = destination + '/studio';
        await page.goto(new URL(studioDestination, webUrl).toString());
        await assertWorkspace(page);
        await page
          .getByRole('heading', { name: 'Launch Studio', exact: true })
          .waitFor();
        const studioMode = page.getByRole('group', {
          name: 'Set up with',
        });
        assert.equal(
          await studioMode
            .getByRole('radio', { name: 'Forms', exact: true })
            .isChecked(),
          true,
        );
        await page
          .getByRole('heading', { name: 'Site details', exact: true })
          .waitFor();
        const siteDescription = 'An evening academy for working adults.';
        await page.getByLabel(/^Address line 1/).fill('12 Harbor Way');
        await page.getByLabel(/^City or locality/).fill('Oakland');
        await page.getByLabel(/^Country/).selectOption('US');
        await page.getByLabel(/^What the site is/).fill(siteDescription);
        await page.getByLabel(/^Community served/).fill('Harbor families');
        const savedDetails = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response
              .url()
              .endsWith('/sites/' + scope.siteId + '/setup-details'),
        );
        await page
          .getByRole('button', { name: 'Save site details', exact: true })
          .click();
        assert.equal((await savedDetails).status(), 200);
        const detailed = await opened.client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
          {
            headers,
            params: {
              path: {
                organizationId: scope.organizationId,
                siteId: scope.siteId,
              },
            },
          },
        );
        assert.equal(detailed.data?.details.description, siteDescription);
        assert.equal(detailed.data?.details.communityServed, 'Harbor families');
        // The Site Story is saved beside the details, and shows the reuse
        // consent the website studio recorded.
        const siteStoryText = 'Started in a boathouse in 1998.';
        await page.getByLabel(/^Purpose and site story/).fill(siteStoryText);
        const savedStory = page.waitForResponse(
          (response) =>
            response.request().method() === 'PUT' &&
            response.url().endsWith('/sites/' + scope.siteId + '/site-story'),
        );
        await page
          .getByRole('button', { name: 'Save site story', exact: true })
          .click();
        assert.equal((await savedStory).status(), 200);
        await page.getByText('Site story saved.', { exact: true }).waitFor();
        assert.equal(
          await page
            .getByRole('checkbox', {
              name: /Allow website copy suggestions from this Site Story/,
            })
            .isChecked(),
          true,
          'Launch Studio shows the reuse consent recorded in the website studio',
        );
        const storyRead = await opened.client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/site-story',
          { headers, params: { path: scope } },
        );
        assert.equal(storyRead.data?.story, siteStoryText);
        for (const width of [390, 1440]) {
          await inspect(page, 'Launch Studio forms', width);
          await page.screenshot({
            path:
              evidence + '/site-leader-launch-studio-forms-' + width + '.png',
            fullPage: true,
          });
        }
        await page.goto(
          new URL(siteDestination + '/profile', webUrl).toString(),
        );
        await assertWorkspace(page);
        assert.equal(
          await page.getByLabel(/^What the site is/).inputValue(),
          siteDescription,
        );
        // The address saved in Launch Studio is edited in Location and
        // delivery, which offers hybrid.
        await page.goto(
          new URL(siteDestination + '/location', webUrl).toString(),
        );
        await page
          .getByRole('radio', { name: 'Hybrid', exact: true })
          .waitFor();
        assert.equal(
          await page.getByLabel(/^Address line 1/).inputValue(),
          '12 Harbor Way',
        );
        await page.goto(new URL(siteDestination, webUrl).toString());
        await assertWorkspace(page);
        await page
          .getByRole('heading', { name: 'Set up and launch', exact: true })
          .waitFor();
        await page.getByText(/^(No programs yet|\d+ programs?, .+)$/).waitFor();
        await page
          .getByRole('link', { name: 'Review launch answers', exact: true })
          .waitFor();

        // Sections show progress from the site's records, and the page a
        // section opens leads back to Launch Studio.
        await page.goto(
          new URL(
            studioDestination + '?mode=forms&section=programs',
            webUrl,
          ).toString(),
        );
        await page.getByText(/^(No programs yet|\d+ programs?, .+)$/).waitFor();
        await page
          .getByRole('link', { name: 'Open programs', exact: true })
          .click();
        await page.waitForURL((url) => url.pathname === '/programs');
        await page
          .getByRole('link', { name: 'Return to Launch Studio', exact: true })
          .click();
        await page.waitForURL(
          (url) =>
            appPath(url) === studioDestination &&
            url.searchParams.get('section') === 'programs',
        );
        // CI configures no assistant, so Launch Studio stays on forms and
        // says why.
        await page.getByText(/so Launch Studio uses forms/).waitFor();
        assert.equal(
          await studioMode
            .getByRole('radio', { name: 'Assistant', exact: true })
            .isDisabled(),
          true,
        );

        // In the assistant: CI configures no assistant, so each section
        // shows its brief from the canonical API and points to its form.
        await page.goto(
          new URL(
            studioDestination + '?mode=assistant&section=site_identity',
            webUrl,
          ).toString(),
        );
        await assertWorkspace(page);
        await page
          .getByRole('heading', { name: 'Launch Studio', exact: true })
          .waitFor();
        await page
          .getByRole('heading', { name: 'Your site', exact: true })
          .waitFor();
        await page
          .getByText(/available right now\. Answer with the form/)
          .waitFor();
        assert.equal(await page.getByRole('textbox').count(), 0);
        const studioBrief = page.getByRole('complementary', {
          name: 'Your brief',
        });
        await studioBrief.getByText('Site name', { exact: true }).waitFor();
        // Sections keep their own briefs: the confirmed website answer shows.
        await page.getByRole('button', { name: /^Website and brand/ }).click();
        await studioBrief
          .getByText('Harbor evening academy', { exact: true })
          .waitFor();
        for (const width of [390, 1440]) {
          await inspect(page, 'Launch Studio guided setup', width);
          await page.screenshot({
            path: evidence + '/site-leader-launch-studio-' + width + '.png',
            fullPage: true,
          });
        }
        await page
          .getByRole('link', { name: 'Answer with the form instead' })
          .first()
          .click();
        await page.waitForURL(
          (url) =>
            appPath(url) === destination &&
            url.searchParams.get('section') === 'website_brand',
        );
        await name
          .getByText('Harbor evening academy', { exact: true })
          .waitFor();
        coverage.push({ persona: persona.key, destination: studioDestination });
        visited.add(studioDestination);

        // Create a site returns to the unfinished launch instead of starting
        // another site, and Site settings groups the work and opens the site.
        await page.goto(new URL('/site/new', webUrl).toString());
        await page.waitForURL(opens(studioDestination));
        await page
          .getByRole('heading', { name: 'Launch Studio', exact: true })
          .waitFor();
        await page.goto(new URL('/site/new?another=1', webUrl).toString());
        await page
          .getByRole('heading', { name: 'Create your site', exact: true })
          .waitFor();
        await page.goto(new URL('/site/settings', webUrl).toString());
        await page
          .getByRole('heading', {
            level: 1,
            name: 'Site settings',
            exact: true,
          })
          .waitFor();
        // This leader holds no student permissions, so Students is left out.
        for (const name of [
          'Needs attention',
          'Communications',
          'Organization',
        ])
          await page
            .getByRole('main')
            .getByRole('heading', { level: 2, name, exact: true })
            .waitFor();
        await page
          .getByRole('main')
          .getByRole('status')
          .filter({ hasText: 'Checking' })
          .waitFor({ state: 'detached' });
        for (const width of [390, 1440]) {
          await inspect(page, 'site leader operations', width);
          await page.screenshot({
            path: evidence + `/operations-${width}.png`,
            fullPage: true,
          });
        }
        await page
          .getByRole('button', { name: /^Open settings for / })
          .first()
          .click();
        await page.waitForURL((url) =>
          /^\/organizations\/[^/]+\/sites\/[^/]+\/settings$/.test(appPath(url)),
        );
        await page
          .getByRole('heading', { name: 'Site settings', exact: true })
          .waitFor();
        coverage.push({ persona: persona.key, destination: '/site/settings' });
        visited.add('/site/settings');
      }
      if (persona.key === 'learner-harbor') {
        // The one calendar shows and hides its sources, and "Create event"
        // opens the new appointment beside it, which offers repetition.
        await page.goto(new URL('/calendar', webUrl).toString());
        await assertWorkspace(page);
        await page
          .getByRole('heading', { level: 1, name: 'Calendar', exact: true })
          .waitFor();
        const sources = page.getByRole('complementary', {
          name: 'Calendar sources',
        });
        await sources
          .getByRole('checkbox', { name: /Classes/ })
          .first()
          .uncheck();
        await sources
          .getByRole('button', { name: 'Show all', exact: true })
          .click();
        await page
          .getByRole('button', { name: 'Create event', exact: true })
          .click();
        await page.waitForURL((url) => url.pathname === '/calendar/new');
        await assertWorkspace(page);
        const appointment = page.getByRole('dialog', {
          name: 'New appointment',
        });
        await appointment.getByLabel(/^Repeats/).waitFor();
        await inspect(page, persona.key + ' new appointment', 1440);
        await appointment.getByLabel(/^Title/).fill('Browser appointment');
        const added = page.waitForResponse(
          (response) =>
            response.request().method() === 'PUT' &&
            new URL(response.url()).pathname.startsWith(
              '/api/v1/me/calendar/events/',
            ),
        );
        await appointment
          .getByRole('button', { name: 'Add appointment', exact: true })
          .click();
        assert.equal((await added).status(), 200);
        await page.waitForURL((url) => url.pathname === '/calendar');
        await page.getByText('Browser appointment').first().waitFor();
        coverage.push({
          persona: persona.key,
          destination: '/calendar',
          check: 'calendar-sources-and-new-appointment',
        });
      }
      if (persona.key === 'registrar') {
        // Only the authorized operation registrar can exercise the day-level
        // filters. Site-scoped and academic-only roles have different views.
        const operationId = '10000000-0000-4000-8000-000000003001';
        assert.ok(
          opened.session.workspace.capabilities.includes('read_attendance'),
          'The registrar has official attendance read authority.',
        );
        assert.ok(
          opened.session.workspace.operationIds.includes(operationId),
          'Harbor is an authorized registrar operation.',
        );
        await page.evaluate((selectedOperationId) => {
          const context = JSON.parse(
            globalThis.localStorage.getItem('becomuna.app.context') || '{}',
          );
          globalThis.localStorage.setItem(
            'becomuna.app.context',
            JSON.stringify({ ...context, operationId: selectedOperationId }),
          );
        }, operationId);
        const initialAttendance = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === '/api/v1/daily-attendance' &&
            response.request().method() === 'GET',
        );
        await page.goto(new URL('/attendance', webUrl).toString());
        await assertWorkspace(page);
        assert.equal((await initialAttendance).status(), 200);
        const state = page.getByRole('combobox', { name: 'Attendance state' });
        const history = page.getByRole('combobox', {
          name: 'Records to show',
        });
        await state.selectOption('late');
        await page.waitForURL(
          (url) => url.searchParams.get('state') === 'late',
        );
        await history.selectOption('all');
        await page.waitForURL(
          (url) =>
            url.searchParams.get('state') === 'late' &&
            url.searchParams.get('history') === 'all',
        );
        await page.reload();
        await assertWorkspace(page);
        await state.waitFor();
        assert.equal(await state.inputValue(), 'late');
        assert.equal(await history.inputValue(), 'all');
        await inspect(page, 'registrar attendance filters', 320);
        await page.setViewportSize({ width: 1440, height: 900 });
        coverage.push({
          persona: persona.key,
          destination: '/attendance',
          check: 'attendance-window-filters-and-deep-link',
        });
        // Catalog managers add days with no classes from "Create event".
        const closureDay = new Date(Date.now() + 200 * 86400000)
          .toISOString()
          .slice(0, 10);
        await page.goto(
          new URL('/calendar?date=' + closureDay, webUrl).toString(),
        );
        await assertWorkspace(page);
        await page
          .getByRole('heading', { level: 1, name: 'Calendar', exact: true })
          .waitFor();
        const createEvent = page.getByRole('button', {
          name: 'Create event',
          exact: true,
        });
        if (await createEvent.count()) {
          await createEvent.click();
          // One "Create event" opens the panel; its Type field picks the kind
          // when there is more than one.
          const panel = page.getByRole('dialog').last();
          await panel.waitFor();
          const type = panel.getByRole('combobox', { name: 'Type' });
          if (
            (await type.count()) &&
            (await type.locator('option[value="closure"]').count())
          )
            await type.selectOption('closure');
          const form = page.getByRole('dialog', {
            name: 'Add days with no classes',
          });
          const offered = await form.waitFor({ timeout: 5000 }).then(
            () => true,
            () => false,
          );
          if (offered) {
            await form.getByLabel(/^Name/).fill('Browser closure day');
            await form.getByLabel(/^First day/).fill(closureDay);
            await form.getByLabel(/^Last day/).fill(closureDay);
            const declared = page.waitForResponse(
              (response) =>
                response.request().method() === 'PUT' &&
                new URL(response.url()).pathname.startsWith(
                  '/api/v1/school-closures/',
                ),
            );
            await form
              .getByRole('button', { name: 'Add days', exact: true })
              .click();
            const declaredResponse = await declared;
            assert.equal(
              declaredResponse.status(),
              200,
              await declaredResponse.text(),
            );
            await form
              .getByRole('button', { name: /^Close/ })
              .first()
              .click();
            await page
              .getByRole('button', {
                name: 'Preview Browser closure day',
                exact: true,
              })
              .waitFor();
            coverage.push({
              persona: persona.key,
              destination: '/calendar',
              check: 'school-closure-declared',
            });
          } else {
            await page.keyboard.press('Escape');
          }
        }
        await inspect(page, persona.key + ' calendar', 1440);
      }
      const destinations = await page
        .locator('nav[aria-label="Primary navigation"] a[href]')
        .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
      const personaDestinations = new Set();
      for (const destination of new Set(destinations)) {
        if (
          !destination ||
          !destination.startsWith('/') ||
          destination.startsWith('//') ||
          destination === '/' ||
          personaDestinations.has(destination)
        ) {
          continue;
        }
        await page.goto(new URL(destination, webUrl).toString());
        await assertWorkspace(page);
        const routeKey = destination.replace(/[^a-zA-Z0-9-]+/g, '_');
        for (const width of [390, 1440]) {
          await inspect(page, persona.key + ' ' + destination, width);
          await page.screenshot({
            path:
              evidence + '/' + persona.key + routeKey + '-' + width + '.png',
            fullPage: true,
          });
        }
        personaDestinations.add(destination);
        visited.add(destination);
        coverage.push({ persona: persona.key, destination });
      }
      if (persona.key === 'teacher') {
        // People: a teacher sees the site leader and other staff they work
        // with, by name and role.
        await page.goto(new URL('/people', webUrl).toString());
        await assertWorkspace(page);
        await page
          .getByRole('row')
          .filter({ hasText: 'Lee Site Leader' })
          .getByText('Site leader · Harbor Learning Center')
          .waitFor();
        await page.screenshot({
          path: evidence + '/people-teacher-staff.png',
          fullPage: true,
        });
        coverage.push({
          persona: persona.key,
          destination: '/people',
          check: 'people-staff-colleagues',
        });
      }
      if (persona.key === 'learner-harbor' || persona.key === 'guardian') {
        // People: circles from the persona's own records, and the choice to
        // share contact details with a class.
        const guardian = persona.key === 'guardian';
        await page.goto(new URL('/people', webUrl).toString());
        await assertWorkspace(page);
        const peopleRail = page.getByRole('navigation', {
          name: 'People views',
        });
        await peopleRail
          .getByRole('button', {
            name: guardian ? /^Theo Minor/ : /^Browser facilitated connect/,
          })
          .click();
        const personName = guardian ? /^Grace / : /^Theo /;
        await page
          .getByRole('main')
          .getByRole('button', { name: personName })
          .click();
        const summary = page.getByRole('dialog', { name: 'Person summary' });
        await summary.waitFor();
        if (guardian) {
          await summary
            .getByRole('link', { name: 'Message', exact: true })
            .waitFor();
        }
        await page.keyboard.press('Escape');
        await summary.waitFor({ state: 'hidden' });
        await peopleRail
          .getByRole('button', { name: 'Choose what to share' })
          .click();
        const sharingDialog = page.getByRole('dialog', {
          name: 'Contact sharing',
        });
        await sharingDialog.waitFor();
        await inspect(page, persona.key + ' contact sharing', 1440);
        const shareButton = sharingDialog.getByRole('button', {
          name: guardian
            ? /^Share my email and phone for Theo Minor with Browser facilitated connect/
            : /^Share my email and phone with Browser facilitated connect/,
        });
        const shared = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              `/api/v1/me/contact-sharing/${classroomConnectClassId}/${guardian ? '1000000d-0000-4000-8000-000000000070' : persona.personId}` &&
            response.request().method() === 'PUT',
        );
        await shareButton.click();
        assert.equal((await shared).status(), 200);
        await sharingDialog
          .getByText(guardian ? /^Shared by Ruth / : /^Shared by Ada /)
          .waitFor();
        const withdrawn = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname.startsWith(
              `/api/v1/me/contact-sharing/${classroomConnectClassId}/`,
            ) && response.request().method() === 'DELETE',
        );
        await sharingDialog
          .getByRole('button', {
            name: 'Stop sharing with Browser facilitated connect',
          })
          .click();
        assert.equal((await withdrawn).status(), 200);
        await page.keyboard.press('Escape');
        coverage.push({
          persona: persona.key,
          destination: '/people',
          check: 'people-circles-and-sharing',
        });
      }
      if (persona.key === 'platform-administrator') {
        // The pinned website designs ship with the release (0176): the
        // template list offers them without an install.
        await page.goto(new URL('/website-templates', webUrl).toString());
        for (const design of ['Atlas', 'Folio', 'Summit']) {
          await page.getByText(design, { exact: true }).first().waitFor();
        }
        // Program Studio: an organization administrator creates a program
        // from a blank start, then says who it's for and what learners earn,
        // each saved through the canonical API.
        await page.goto(new URL('/programs', webUrl).toString());
        await page
          .getByRole('link', { name: 'Create program', exact: true })
          .first()
          .click();
        await page.waitForURL((url) => url.pathname === '/programs/new');
        await page
          .getByRole('heading', { name: 'Program Studio', exact: true })
          .waitFor();
        await page.getByRole('radio', { name: 'Blank program' }).check();
        await page
          .getByRole('textbox', { name: /Program name/ })
          .fill('Evening robotics');
        await page
          .getByRole('textbox', { name: /Description/ })
          .fill('Build and program robots after school.');
        await page
          .getByRole('button', { name: 'Continue', exact: true })
          .click();
        await page
          .getByRole('heading', { name: "Who it's for", exact: true })
          .waitFor();
        await page.getByRole('checkbox', { name: /Grades 6-8/ }).check();
        await page
          .getByRole('button', { name: "Save who it's for", exact: true })
          .click();
        await page.waitForURL(
          (url) =>
            /^\/programs\/evening-robotics-[\w-]{22}\/studio$/.test(
              url.pathname,
            ) && url.searchParams.get('step') === 'outcomes',
        );
        await page
          .getByText('Evening robotics', { exact: true })
          .first()
          .waitFor();
        await page
          .getByRole('heading', { name: 'What learners earn', exact: true })
          .waitFor();
        // Yes and No are a segmented control: the person clicks the label.
        const creditAnswers = page.getByRole('group', {
          name: 'Credit',
          exact: true,
        });
        await creditAnswers.getByText('No', { exact: true }).click();
        const certificateAnswers = page.getByRole('group', {
          name: 'Certificates',
          exact: true,
        });
        await certificateAnswers.getByText('Yes', { exact: true }).click();
        await certificateAnswers
          .getByRole('checkbox', { name: 'Participation certificate' })
          .check();
        await certificateAnswers
          .getByRole('textbox', { name: /What learners must complete/ })
          .fill('Attend six of the eight sessions.');
        await page
          .getByRole('button', { name: 'Save what learners earn', exact: true })
          .click();
        // Saving moves on to the rules: attendance, finishing, eligibility
        // beyond age and staffing.
        await page.waitForURL(
          (url) => url.searchParams.get('step') === 'rules',
        );
        await page
          .getByRole('heading', { name: 'Rules', exact: true })
          .waitFor();
        await page
          .getByRole('group', { name: 'Attendance', exact: true })
          .getByText('Daily sign-in and sign-out', { exact: true })
          .click();
        await page
          .getByRole('textbox', { name: /Minimum attendance/ })
          .fill('75');
        await page
          .getByRole('button', { name: 'Add a condition', exact: true })
          .click();
        const condition = page.getByRole('group', {
          name: 'Who else may enroll',
          exact: true,
        });
        await condition
          .getByRole('combobox', { name: /Kind/ })
          .selectOption('residency');
        await condition
          .getByRole('textbox', { name: /Condition/ })
          .fill('Lives in the Riverbend school district.');
        await condition
          .getByRole('combobox', { name: /checked/ })
          .selectOption('document');
        await page
          .getByRole('textbox', { name: /Learners per adult/ })
          .fill('12');
        await page
          .getByRole('button', { name: 'Save rules', exact: true })
          .click();
        // Saving moves on to the calendar: dates, meetings, delivery and site.
        await page.waitForURL(
          (url) => url.searchParams.get('step') === 'calendar',
        );
        await page
          .getByRole('heading', { name: 'Calendar', exact: true })
          .waitFor();
        await page
          .getByLabel(/Starts on/)
          .first()
          .fill('2027-09-07');
        await page
          .getByLabel(/Ends on/)
          .first()
          .fill('2027-12-14');
        await page
          .getByRole('combobox', { name: /Pattern/ })
          .selectOption('weekly');
        await page
          .getByRole('group', { name: 'Days', exact: true })
          .getByRole('checkbox', { name: 'Tuesday', exact: true })
          .check();
        await page.getByLabel(/Start time/).fill('15:30');
        await page.getByLabel(/End time/).fill('17:00');
        await page
          .getByRole('combobox', { name: /Time zone/ })
          .selectOption('America/Chicago');
        await page
          .getByRole('combobox', { name: /Delivery/ })
          .selectOption('onsite');
        await page
          .getByRole('combobox', { name: /Site/ })
          .selectOption({ label: 'Browser studio hall' });
        await page
          .getByRole('button', { name: 'Save calendar', exact: true })
          .click();
        // Then admission: how learners get a place and when registration opens.
        await page.waitForURL(
          (url) => url.searchParams.get('step') === 'admission',
        );
        await page
          .getByRole('heading', { name: 'Admission', exact: true })
          .waitFor();
        await page.getByRole('radio', { name: /^Open registration/ }).check();
        // The commitment is a segmented control: its visible label takes the click.
        await page
          .getByRole('group', { name: 'How learners join' })
          .getByText('The whole program', { exact: true })
          .click();
        await page.getByRole('textbox', { name: /Capacity/ }).fill('16');
        await page.getByRole('checkbox', { name: /Keep a waitlist/ }).check();
        await page
          .getByRole('button', { name: 'Save admission', exact: true })
          .click();
        // Then pricing: what families pay, refunds and funding.
        await page.waitForURL(
          (url) => url.searchParams.get('step') === 'pricing',
        );
        await page
          .getByRole('heading', { name: 'Pricing', exact: true })
          .waitFor();
        await page.getByRole('radio', { name: /^Tuition/ }).check();
        await page.getByRole('textbox', { name: /Amount/ }).fill('240');
        await page
          .getByRole('combobox', { name: /Refunds/ })
          .selectOption('full_before_start');
        await page
          .getByRole('button', { name: 'Save pricing', exact: true })
          .click();
        // Then the website: the page's own words beside the facts it shows.
        await page.waitForURL(
          (url) => url.searchParams.get('step') === 'website',
        );
        await page
          .getByRole('heading', { name: 'Website', exact: true })
          .waitFor();
        await page
          .getByRole('region', { name: 'From your answers' })
          .getByText('Browser studio hall')
          .waitFor();
        await page
          .getByRole('textbox', { name: /Headline/ })
          .fill('Build robots after school');
        await page
          .getByRole('textbox', { name: /Summary/ })
          .fill('Weekly robotics on Tuesdays for learners in Riverbend.');
        await page
          .getByRole('button', { name: 'Save page', exact: true })
          .click();
        await page.waitForURL(
          (url) => url.searchParams.get('step') === 'review',
        );
        await page
          .getByRole('heading', { name: 'Review', exact: true })
          .waitFor();
        await page.goto(page.url().replace('step=review', 'step=pricing'));
        // The saved answers read back after a reload.
        await page.reload();
        await page
          .getByRole('heading', { name: 'Pricing', exact: true })
          .waitFor();
        assert.equal(
          await page.getByRole('textbox', { name: /Amount/ }).inputValue(),
          '240',
        );
        await page.goto(page.url().replace('step=pricing', 'step=calendar'));
        await page
          .getByRole('heading', { name: 'Calendar', exact: true })
          .waitFor();
        assert.equal(await page.getByLabel(/Start time/).inputValue(), '15:30');
        await page.goto(page.url().replace('step=calendar', 'step=rules'));
        await page
          .getByRole('heading', { name: 'Rules', exact: true })
          .waitFor();
        assert.equal(
          await page
            .getByRole('textbox', { name: /Minimum attendance/ })
            .inputValue(),
          '75',
        );
        assert.equal(
          await condition
            .getByRole('textbox', { name: /Condition/ })
            .inputValue(),
          'Lives in the Riverbend school district.',
        );
        for (const width of [390, 1440]) {
          await inspect(page, 'Program Studio', width);
          await page.screenshot({
            path:
              evidence +
              '/platform-administrator-program-studio-' +
              width +
              '.png',
            fullPage: true,
          });
        }
        // Review: what follows from the answers, then confirmation.
        await page.goto(page.url().replace('step=rules', 'step=review'));
        await page.getByRole('region', { name: 'You must do' }).waitFor();
        await page
          .getByRole('checkbox', {
            name: 'I have reviewed these answers and what follows from them',
          })
          .check();
        await page
          .getByRole('button', { name: 'Confirm review', exact: true })
          .click();
        // Publish: three separate actions, each shown done when taken.
        await page.waitForURL(
          (url) => url.searchParams.get('step') === 'publish',
        );
        await page
          .getByRole('button', { name: 'Publish the program', exact: true })
          .click();
        await page
          .getByRole('button', { name: 'Open registration', exact: true })
          .click();
        await page
          .getByRole('button', { name: 'Close registration', exact: true })
          .waitFor();
        await page
          .getByRole('button', { name: 'Put the page live', exact: true })
          .click();
        await page
          .getByRole('button', { name: 'Take the page down', exact: true })
          .waitFor();
        for (const width of [390, 1440]) {
          await inspect(page, 'Program Studio publish', width);
          await page.screenshot({
            path:
              evidence +
              '/platform-administrator-program-studio-publish-' +
              width +
              '.png',
            fullPage: true,
          });
        }

        // People belongs to the person: their organizations' people inline,
        // an Add menu that names where it adds, and account search once the
        // platform role is accepted.
        const platformRole = '10000008-0000-4000-8000-000000001009';
        const accepted = await opened.client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          { params: { path: { assignmentId: platformRole } } },
        );
        assert.ok(
          [200, 201].includes(accepted.response.status),
          'platform role acceptance: ' + accepted.response.status,
        );
        await page.goto(new URL('/people', webUrl).toString());
        await assertWorkspace(page);
        const peopleRail = page.getByRole('navigation', {
          name: 'People views',
        });
        await peopleRail
          .getByRole('button', { name: /^Becomuna Platform/ })
          .click();
        await page
          .getByRole('main')
          .getByRole('button', { name: /^Alex / })
          .first()
          .waitFor();
        // Add opens one panel at the side of the People page; where the
        // person is saved is chosen last.
        await page.getByRole('button', { name: 'Add a person' }).click();
        const invite = page.getByRole('dialog', { name: 'Add a person' });
        await invite.waitFor();
        assert.equal(new URL(page.url()).pathname, '/people');
        await invite
          .getByRole('combobox', { name: /^Save to/ })
          .selectOption({ label: 'Becomuna Platform' });
        await invite.getByRole('button', { name: 'Send invitation' }).click();
        await invite.getByText('Enter a first name.').waitFor();
        await invite.getByLabel('First name').fill('Browser');
        await invite.getByLabel('Last name').fill('Invitee');
        await invite.getByLabel('Email').fill('browser.invitee@example.org');
        await invite
          .getByRole('combobox', { name: /^Role/ })
          .selectOption('registrar');
        await inspect(page, 'platform-administrator People invite', 390);
        await invite.getByRole('button', { name: 'Send invitation' }).click();
        await invite
          .getByText(
            'browser.invitee@example.org is invited to Becomuna Platform.',
          )
          .waitFor();
        await page.screenshot({
          path: evidence + '/people-add-invite.png',
          fullPage: false,
        });
        await invite.getByRole('button', { name: 'Done' }).click();
        await invite.waitFor({ state: 'hidden' });
        await page.setViewportSize({ width: 1440, height: 900 });
        await peopleRail
          .getByRole('button', { name: 'Everyone', exact: true })
          .click();
        await peopleRail
          .getByRole('button', { name: /^Find an account/ })
          .click();
        const searched = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === '/api/v1/platform/accounts',
        );
        await page.getByLabel('Search', { exact: true }).fill('ada');
        assert.equal((await searched).status(), 200);
        await page
          .getByRole('main')
          .getByRole('button', { name: /^Ada / })
          .first()
          .click();
        await page.getByRole('dialog', { name: 'Account summary' }).waitFor();
        await inspect(page, 'platform-administrator People', 1440);
        await page.screenshot({
          path: evidence + '/people-platform-administrator.png',
          fullPage: true,
        });
        await page.keyboard.press('Escape');
        coverage.push({
          persona: persona.key,
          destination: '/people',
          check: 'people-organizations-invite-and-account-search',
        });
        // My contacts: private contacts the person keeps for themselves.
        await page.getByRole('button', { name: 'Add a person' }).click();
        const contactForm = page.getByRole('dialog', { name: 'Add a person' });
        await contactForm.waitFor();
        await contactForm
          .getByRole('button', { name: 'Save to My contacts' })
          .click();
        await contactForm.getByText('Enter a name.').waitFor();
        await contactForm.getByLabel('First name').fill('Browser');
        await contactForm.getByLabel('Last name').fill('Contact');
        await contactForm
          .getByLabel('Email')
          .fill('browser.contact@example.org');
        await contactForm
          .getByLabel('Organization')
          .fill('Neighborhood library');
        const savedContact = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname.startsWith(
              '/api/v1/me/contacts/',
            ) && response.request().method() === 'PUT',
        );
        await contactForm
          .getByRole('button', { name: 'Save to My contacts' })
          .click();
        assert.equal((await savedContact).status(), 200);
        await contactForm.waitFor({ state: 'hidden' });
        await page
          .getByRole('main')
          .getByRole('button', { name: /^Browser Contact/ })
          .click();
        const editForm = page.getByRole('dialog', { name: 'Edit contact' });
        await editForm.waitFor();
        await inspect(page, 'platform-administrator My contacts', 390);
        await editForm
          .getByRole('button', { name: 'Delete', exact: true })
          .click();
        const deletedContact = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname.startsWith(
              '/api/v1/me/contacts/',
            ) && response.request().method() === 'DELETE',
        );
        await editForm
          .getByRole('button', { name: 'Delete contact', exact: true })
          .click();
        assert.equal((await deletedContact).status(), 200);
        await editForm.waitFor({ state: 'hidden' });
        await page.getByText('No contacts yet', { exact: true }).waitFor();
        coverage.push({
          persona: persona.key,
          destination: '/people',
          check: 'people-my-contacts',
        });
      }
      // Everyone reaches People from Messages, in their menu or not.
      await page.goto(webUrl + '/messages');
      await page
        .getByRole('main')
        .getByRole('button', { name: 'People', exact: true })
        .click();
      await page.waitForURL((url) => url.pathname === '/people');
      await page
        .getByRole('heading', { level: 1, name: 'People', exact: true })
        .waitFor();
      coverage.push({
        persona: persona.key,
        destination: '/people',
        check: 'people-from-messages',
      });
      assert.deepEqual(pageErrors, [], persona.key + ': browser errors');
    } finally {
      await context.close();
      await opened.logout();
    }
  }
  const studyGroupReadback = execFileSync(
    'psql',
    [
      '-d',
      owner.toString(),
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-At',
      '-c',
      // 0056: group discussion persists as canonical thread messages only.
      `SELECT (SELECT count(*) FROM study_groups g
          JOIN study_group_members m ON m.group_id=g.id AND m.state='active'
          JOIN class_enrollments ce ON ce.id=m.class_enrollment_id
          JOIN communication_threads t ON t.study_group_id=g.id AND t.thread_kind='study_group'
          JOIN communication_messages c ON c.thread_id=t.id
          JOIN communication_read_states rs ON rs.message_id=c.id AND rs.person_id=ce.person_id
          WHERE g.class_id='1000000b-0000-4000-8000-000000000007' AND g.title='Browser peer study'
            AND c.body='Browser instructor discussion prompt.')
        || '|' || (SELECT count(*) FROM study_groups g
          JOIN communication_threads t ON t.study_group_id=g.id AND t.thread_kind='study_group'
          JOIN communication_messages c ON c.thread_id=t.id
          JOIN communication_messages parent ON parent.id=c.reply_to_id AND parent.thread_id=c.thread_id
          WHERE g.class_id='1000000b-0000-4000-8000-000000000007' AND g.title='Browser peer study'
            AND c.body='Browser collaboration acceptance.'
            AND parent.body='Browser instructor discussion prompt.')
        || '|' || (SELECT count(*) FROM study_groups g JOIN study_group_members m ON m.group_id=g.id
          JOIN communication_threads t ON t.study_group_id=g.id AND t.thread_kind='study_group'
          JOIN communication_messages c ON c.thread_id=t.id
          WHERE g.class_id='1000000b-0000-4000-8000-000000000007'
            AND g.title='Browser peer study' AND m.state='active'
            AND c.body IN ('Browser instructor discussion prompt.', 'Browser collaboration acceptance.'))
        || '|' || (SELECT count(*) FROM study_groups g JOIN study_group_posts p ON p.group_id=g.id
          WHERE g.class_id='1000000b-0000-4000-8000-000000000007' AND g.title='Browser peer study')`,
    ],
    { encoding: 'utf8' },
  ).trim();
  assert.equal(
    studyGroupReadback,
    '1|1|2|0',
    'Study Groups cross-role browser persistence (read state, threaded reply, canonical messages, no legacy posts)',
  );
  const attendanceReadback = execFileSync(
    'psql',
    [
      '-d',
      owner.toString(),
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-At',
      '-c',
      `SELECT string_agg(a.state || ':' || a.is_current || ':' ||
          coalesce(p.state, 'none'), ',' ORDER BY a.observed_at)
        FROM session_attendance a
        LEFT JOIN session_attendance p ON p.id = a.supersedes_id
        WHERE a.participant_id = '1000000c-0000-4000-8000-000000000004'
          AND a.recorded_by = '10000000-0000-4000-8000-000000001003'`,
    ],
    { encoding: 'utf8' },
  ).trim();
  assert.equal(
    attendanceReadback,
    'late:false:none,present:true:late',
    'Browser attendance correction supersedes the recorded revision',
  );
  // School operations: a family asks and the registrar decides, by name only.
  const schoolContexts = [];
  try {
    const harborOrganization = '10000000-0000-4000-8000-000000000013';
    const openSchoolPage = async (
      personaKey,
      organizationId = harborOrganization,
    ) => {
      const opened = await openSyntheticNativeSession({
        personaKey,
        organizationId,
        baseUrl: apiUrl,
        accessCode,
      });
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      schoolContexts.push(context);
      return signedInPage(context, opened, organizationId);
    };
    const visitSchoolPage = async (page, persona, destination, heading) => {
      await page.goto(webUrl + destination);
      await assertWorkspace(page);
      await page.getByRole('heading', { name: heading, exact: true }).waitFor();
      await inspect(page, `${persona} ${destination}`, 390);
      await page.setViewportSize({ width: 1440, height: 900 });
      coverage.push({ persona, destination });
    };
    const family = await openSchoolPage('guardian');
    const registrarPage = await openSchoolPage('registrar');

    // With two children, an address that names a part of the page but no
    // child asks which child, and keeps the part.
    const openChild = async (retired, section, name) => {
      await family.goto(webUrl + retired);
      await assertWorkspace(family);
      await family.getByText(/^Choose a student to see their /).waitFor();
      await family
        .getByRole('main')
        .getByRole('link', { name: new RegExp(name) })
        .first()
        .click();
      await family.waitForURL(
        (url) =>
          url.pathname === '/family' &&
          url.searchParams.get('section') === section &&
          url.searchParams.has('learnerId'),
      );
      await family
        .getByRole('heading', { name: new RegExp(name) })
        .first()
        .waitFor();
      coverage.push({ persona: 'guardian', destination: retired });
    };
    // The registrar writes to Mila and is told first that guardians can read
    // it. Her guardian then reads it on her page, and cannot reply.
    await registrarPage.goto(webUrl + '/messages');
    await assertWorkspace(registrarPage);
    await registrarPage.getByRole('button', { name: 'New message' }).click();
    await registrarPage.getByLabel(/^To/).fill('Mila');
    await registrarPage
      .getByRole('dialog')
      .getByRole('button', { name: /Mila Harbor/ })
      .click();
    await registrarPage
      .getByText('Guardians can read this conversation.')
      .waitFor();
    await registrarPage
      .getByRole('textbox', { name: /^Subject/ })
      .fill('Browser robotics kit');
    await registrarPage
      .getByRole('textbox', { name: /^Message/ })
      .fill('Your kit is at the office.');
    await inspect(registrarPage, 'registrar message guardians can read', 390);
    await registrarPage.setViewportSize({ width: 1440, height: 900 });
    await registrarPage.screenshot({
      path: evidence + '/guardians-can-read-1440.png',
      fullPage: true,
    });
    await registrarPage.getByRole('button', { name: 'Send to Mila' }).click();
    await registrarPage
      .getByRole('textbox', { name: /^Write a reply/ })
      .waitFor();
    await registrarPage
      .getByText('Guardians can read this conversation.')
      .waitFor();
    await openChild('/family?section=messages', 'messages', 'Mila Harbor');
    await family
      .getByRole('button', { name: 'Read Browser robotics kit' })
      .click();
    await family.getByText('Your kit is at the office.').waitFor();
    assert.equal(
      await family
        .getByRole('button', { name: /^(Post message|Reply)$/ })
        .count(),
      0,
      'a guardian reads and does not write',
    );
    for (const width of [390, 1440]) {
      await inspect(family, 'guardian child messages', width);
      await family.screenshot({
        path: evidence + `/guardian-child-messages-${width}.png`,
        fullPage: true,
      });
    }
    // The same conversation is in Messages, under the child's name: found by
    // search, read and reported, never answered.
    await family.goto(webUrl + '/messages');
    await assertWorkspace(family);
    await family
      .getByRole('list', { name: 'Your children' })
      .getByRole('button', { name: 'Mila Harbor' })
      .click();
    await family
      .getByRole('heading', { name: "Mila's messages with staff" })
      .waitFor();
    await family.getByRole('searchbox').fill('robotics');
    await family.getByRole('button', { name: /Browser robotics kit/ }).click();
    await family.getByText('Your kit is at the office.').waitFor();
    await family.getByText(/You can read it, but not reply/).waitFor();
    assert.equal(
      await family.getByRole('textbox', { name: /^Write a reply/ }).count(),
      0,
      'a guardian does not answer for a child in Messages',
    );
    for (const width of [390, 1440]) {
      await inspect(family, 'guardian messages', width);
      await family.screenshot({
        path: evidence + `/guardian-messages-${width}.png`,
        fullPage: true,
      });
    }
    await family.getByRole('button', { name: 'More actions' }).click();
    await family.getByRole('menuitem', { name: 'Report a message' }).click();
    await family.getByRole('button', { name: 'Report this message' }).click();
    await family
      .getByRole('textbox', { name: /^What is wrong with this message/ })
      .fill('Browser guardian report');
    await family.getByRole('button', { name: 'Send report' }).click();
    await family.getByText(/^Reported\./).waitFor();
    coverage.push({ persona: 'guardian', destination: '/messages?child' });
    await openChild('/family/course-changes', 'course-changes', 'Mila Harbor');
    for (const width of [390, 1440]) {
      await inspect(family, 'guardian child page', width);
      await family.screenshot({
        path: evidence + `/guardian-child-${width}.png`,
        fullPage: true,
      });
    }
    await family.getByRole('button', { name: 'Add a class' }).click();
    const changeDrawer = family.getByRole('dialog', { name: 'Add a class' });
    await changeDrawer
      .getByRole('combobox', { name: /^Class/ })
      .selectOption({ label: 'Family robotics, Browser family program' });
    await inspect(family, 'guardian add a class', 1440);
    await changeDrawer
      .getByRole('button', { name: 'Send course-change request' })
      .click();
    await family.getByText('Course-change request sent.').waitFor();
    await family.keyboard.press('Escape');
    await changeDrawer.waitFor({ state: 'hidden' });
    await family.getByText(/^Add.*, Family robotics$/).waitFor();
    await family
      .getByRole('main')
      .getByText('Waiting for a decision', { exact: true })
      .first()
      .waitFor();
    // Two absence notices, one for a past day and one for later, so
    // the queue has overdue and waiting work of more than one kind.
    execFileSync(
      'psql',
      [
        '-d',
        owner.toString(),
        '-v',
        'ON_ERROR_STOP=1',
        '-X',
        '-q',
        '-c',
        `INSERT INTO attendance_absence_notices(id,enrollment_id,attendance_date,reported_by,reason)
           SELECT gen_random_uuid(),e.id,current_date+gap.days,e.person_id,gap.reason
           FROM (SELECT e.id,e.person_id FROM enrollments e
             JOIN persons p ON p.id=e.person_id
             JOIN deployments d ON d.id=e.deployment_id
             WHERE p.given_name='Mila' AND p.family_name='Harbor' AND e.state='active'
               AND d.operation_id='10000000-0000-4000-8000-000000003001'
             LIMIT 1) e
           CROSS JOIN (VALUES (-2,'Browser past absence'),(3,'Browser later absence')) gap(days,reason);`,
      ],
      { stdio: 'inherit' },
    );
    // The request reaches the registrar's Work queue by name: overdue work
    // first, one kind at a time when chosen, and each item leads to the next.
    await visitSchoolPage(registrarPage, 'registrar', '/work', 'Work queue');
    const courseChange = registrarPage
      .getByRole('main')
      .getByText(/^Add Family robotics/);
    await courseChange.waitFor();
    const queueHeadings = await registrarPage
      .getByRole('main')
      .getByRole('heading', { level: 2 })
      .allTextContents();
    assert.match(queueHeadings[0] ?? '', /^Overdue \(/);
    await registrarPage
      .getByRole('combobox', { name: /^Show/ })
      .selectOption({ label: 'Absence notices (2)' });
    await registrarPage.waitForURL(
      (url) => url.searchParams.get('type') === 'absence-notices',
    );
    await courseChange.waitFor({ state: 'detached' });
    await registrarPage
      .getByRole('button', { name: /^Acknowledge/ })
      .first()
      .click();
    await registrarPage.waitForURL(
      (url) => url.pathname === '/attendance' && url.searchParams.has('notice'),
    );
    const progress = registrarPage.getByRole('region', {
      name: 'Work queue progress',
    });
    await progress.getByText('Work queue: 1 of 2').waitFor();
    await registrarPage.getByText('Browser past absence').waitFor();
    // Mila holds no role in the organization. Enrollment alone affiliates a
    // learner, so the name opens Mila's record and People lists them.
    await registrarPage
      .getByRole('main')
      .getByRole('link', { name: 'Mila Harbor', exact: true })
      .click();
    await registrarPage.waitForURL((url) =>
      /^\/organizations\/[^/]+\/people\/[^/]+$/.test(appPath(url)),
    );
    await registrarPage
      .getByRole('heading', { name: /Mila Harbor/ })
      .first()
      .waitFor();
    await registrarPage
      .getByText('Enrolled', { exact: true })
      .first()
      .waitFor();
    for (const width of [390, 1440]) {
      await inspect(registrarPage, 'registrar enrolled learner', width);
      await registrarPage.screenshot({
        path: evidence + `/enrolled-learner-record-${width}.png`,
        fullPage: true,
      });
    }
    await registrarPage.goBack();
    await registrarPage.getByText('Browser past absence').waitFor();
    assert.equal(
      await registrarPage.getByText('Browser later absence').count(),
      0,
      'only the chosen notice is shown',
    );
    for (const width of [390, 1440]) {
      await inspect(registrarPage, 'registrar one absence notice', width);
      await registrarPage.screenshot({
        path: evidence + `/work-item-notice-${width}.png`,
        fullPage: true,
      });
    }
    await registrarPage
      .getByRole('button', { name: 'Acknowledge notice' })
      .click();
    await registrarPage
      .getByRole('group', { name: 'Selected request' })
      .getByText(/^acknowledged$/i)
      .waitFor();
    await progress.getByRole('button', { name: /^Next item: / }).click();
    await registrarPage.getByText('Browser later absence').waitFor();
    await progress.getByText('Work queue: 2 of 2').waitFor();
    assert.equal(
      await progress.getByRole('button', { name: /^Next/ }).count(),
      0,
    );
    await progress.getByRole('button', { name: 'Back to Work queue' }).click();
    await registrarPage.waitForURL((url) => url.pathname === '/work');
    // Attendance is marked and corrected by choosing, never by typing an ID.
    await registrarPage.goto(webUrl + '/attendance');
    await registrarPage
      .getByRole('combobox', { name: /^Learners to show/ })
      .selectOption({ label: 'Everyone enrolled' });
    await registrarPage
      .getByRole('combobox', { name: /^Mark Mila Harbor/ })
      .first()
      .selectOption('absent');
    await registrarPage
      .getByRole('button', { name: 'Save attendance' })
      .click();
    await registrarPage.getByText('Attendance saved for 1 learner.').waitFor();
    assert.equal(await registrarPage.getByLabel(/ID/).count(), 0);
    const records = registrarPage.getByRole('table', {
      name: /^Official daily attendance/,
    });
    await records
      .getByRole('row', { name: /Mila Harbor/ })
      .first()
      .getByRole('button')
      .click();
    await registrarPage
      .getByRole('menuitem', { name: /^Correct attendance/ })
      .click();
    const correction = registrarPage.getByRole('group', {
      name: 'Attendance correction',
    });
    await correction
      .getByText(/only absent or excused can be chosen/)
      .waitFor();
    for (const width of [390, 1440]) {
      await inspect(registrarPage, 'registrar corrects attendance', width);
      await registrarPage.screenshot({
        path: evidence + `/attendance-correction-${width}.png`,
        fullPage: true,
      });
    }
    await correction
      .getByRole('combobox', { name: /^Correct attendance to/ })
      .selectOption('excused');
    await correction.getByRole('button', { name: 'Save correction' }).click();
    await registrarPage.getByText('Correction saved.').waitFor();
    await registrarPage.goto(webUrl + '/people');
    await registrarPage
      .getByRole('main')
      .getByText('Mila Harbor')
      .first()
      .waitFor();
    await registrarPage.screenshot({
      path: evidence + '/people-enrolled-learners-1440.png',
      fullPage: true,
    });
    await visitSchoolPage(registrarPage, 'registrar', '/work', 'Work queue');
    await courseChange.waitFor();
    await registrarPage.screenshot({
      path: evidence + '/work-queue-registrar-1440.png',
      fullPage: true,
    });
    await registrarPage.getByRole('button', { name: /^Decide/ }).click();
    await registrarPage.waitForURL(
      (url) =>
        url.pathname === '/enrollments' &&
        url.searchParams.get('queue') === 'course-changes' &&
        url.searchParams.has('request'),
    );
    await registrarPage
      .getByRole('link', { name: 'Show all class changes' })
      .waitFor();
    await registrarPage.screenshot({
      path: evidence + '/work-item-class-change-1440.png',
      fullPage: true,
    });
    // The queue's old address opens the same place in Enrollment.
    await visitSchoolPage(
      registrarPage,
      'registrar',
      '/registrar/course-changes',
      'Class changes',
    );
    assert.equal(new URL(registrarPage.url()).pathname, '/enrollments');
    await registrarPage.screenshot({
      path: evidence + '/enrollment-class-changes-1440.png',
      fullPage: true,
    });
    await registrarPage.getByText(/Mila Harbor: Add Family robotics/).waitFor();
    await registrarPage
      .getByRole('tabpanel')
      .getByRole('combobox', { name: /^Decision/ })
      .selectOption('declined');
    await registrarPage
      .getByRole('tabpanel')
      .getByRole('combobox', { name: /^Credit/ })
      .selectOption('noncredit');
    await registrarPage
      .getByRole('button', { name: 'Record decision' })
      .click();
    await registrarPage
      .getByRole('tabpanel')
      .getByText('Declined', { exact: true })
      .first()
      .waitFor();

    await openChild('/family/health', 'health', 'Mila Harbor');
    await family
      .getByRole('button', { name: 'Update health information' })
      .click();
    const healthDrawer = family.getByRole('dialog', {
      name: 'Update health information',
    });
    await healthDrawer
      .getByRole('textbox', { name: /^Health update/ })
      .fill('Browser peanut allergy');
    await healthDrawer
      .getByRole('button', { name: 'Send health update' })
      .click();
    await family.getByText('Health update sent for review.').waitFor();
    await family.keyboard.press('Escape');
    await healthDrawer.waitFor({ state: 'hidden' });
    await family
      .getByText(/Browser peanut allergy \(Waiting for a decision\)/)
      .waitFor();
    await visitSchoolPage(
      registrarPage,
      'registrar',
      '/registrar/health-review',
      'Health updates',
    );
    await registrarPage
      .getByText(/Mila Harbor: Browser peanut allergy/)
      .waitFor();
    await registrarPage
      .getByRole('tabpanel')
      .getByRole('combobox', { name: /^Decision/ })
      .selectOption('returned');
    await registrarPage
      .getByRole('textbox', { name: /^Note to the family/ })
      .fill('Please add the care plan.');
    await registrarPage
      .getByRole('button', { name: 'Record health review' })
      .click();
    await registrarPage
      .getByRole('tabpanel')
      .getByText('Changes asked for', { exact: true })
      .first()
      .waitFor();
    await family.reload();
    await family.getByText(/School note: Please add the care plan\./).waitFor();

    for (const [destination, heading] of [
      ['/registrar/records-transfer', 'Work queue'],
      ['/registrar/credential-delivery', 'Graduates awaiting a diploma'],
      ['/registrar/diplomas', 'Graduates awaiting a diploma'],
      ['/registrar/inquiries', 'People who asked'],
      ['/site-day', 'Official daily attendance'],
      ['/field-trips', 'Field trips'],
    ])
      await visitSchoolPage(registrarPage, 'registrar', destination, heading);
    // A child's records are together, each read only while it is open.
    await openChild('/family/records-transfer', 'transfer', 'Mila Harbor');
    await family.getByRole('button', { name: 'Transfer records' }).click();
    const transferDrawer = family.getByRole('dialog', {
      name: 'Transfer records',
    });
    await transferDrawer
      .getByRole('textbox', { name: /^Receiving school(?! email)/ })
      .fill('Browser Lakeside School');
    await transferDrawer
      .getByRole('button', { name: 'Request records transfer' })
      .click();
    await family.getByText('Records transfer requested.').waitFor();
    await family.keyboard.press('Escape');
    await transferDrawer.waitFor({ state: 'hidden' });
    await family.getByText(/^To Browser Lakeside School/).waitFor();
    // The transfer reaches the Work queue and is handed off on the student.
    await registrarPage.goto(webUrl + '/work');
    await registrarPage
      .getByRole('button', { name: /^Open request/ })
      .first()
      .click();
    await registrarPage.waitForURL(
      (url) =>
        url.pathname === '/registrar' && url.searchParams.has('learnerId'),
    );
    await registrarPage
      .getByText(/Mila Harbor to Browser Lakeside School/)
      .waitFor();
    for (const heading of ['Diploma', 'Release a record', 'Records transfer'])
      await registrarPage
        .getByRole('heading', { name: heading, exact: true })
        .waitFor();
    await inspect(registrarPage, 'registrar student record requests', 390);
    await registrarPage.setViewportSize({ width: 1440, height: 900 });
    await registrarPage.screenshot({
      path: evidence + '/student-record-requests-1440.png',
      fullPage: true,
    });
    for (const [name, section] of [
      ['Attendance', 'attendance'],
      ['Report cards', 'report-cards'],
      ['Transcripts', 'transcripts'],
      ['Certificates and badges', 'credentials'],
      ['Released to you', 'released'],
    ]) {
      await family
        .getByRole('main')
        .getByRole('button', { name: new RegExp('^' + name) })
        .click();
      await family.waitForURL(
        (url) => url.searchParams.get('section') === section,
      );
      await inspect(family, `guardian child ${section}`, 390);
      await family.setViewportSize({ width: 1440, height: 900 });
      assert.equal(await family.getByText(/could not be loaded/).count(), 0);
    }
    await openChild('/family/field-trips', 'field-trips', 'Mila Harbor');
    await family
      .getByText('Nothing for Mila Harbor is waiting for your answer.')
      .waitFor();
    // The registrar authorizes a trip and invites Mila; her guardian answers
    // on her page, and the request then leaves it.
    const registrarOpened = await openSyntheticNativeSession({
      personaKey: 'registrar',
      organizationId: harborOrganization,
      baseUrl: apiUrl,
      accessCode,
    });
    const tripHeaders = {
      'x-becomuna-organization': harborOrganization,
      'x-becomuna-operation': '10000000-0000-4000-8000-000000003001',
    };
    const trip = await registrarOpened.client.POST('/api/v1/field-trips', {
      headers: tripHeaders,
      body: {
        operationId: tripHeaders['x-becomuna-operation'],
        title: 'Browser tide pools',
        destination: 'Harbor shore',
        startsAt: new Date(Date.now() + 6 * 86_400_000).toISOString(),
        endsAt: new Date(Date.now() + 6 * 86_400_000 + 7_200_000).toISOString(),
        permissionText: 'I allow my child to join the shore walk.',
        permissionVersion: 'field-trip/v1',
        idempotencyKey: randomUUID(),
      },
    });
    assert.ok(trip.data, JSON.stringify(trip.error));
    const tripPath = { path: { tripId: trip.data.tripId } };
    const authorized = await registrarOpened.client.POST(
      '/api/v1/field-trips/{tripId}/authorization',
      { headers: tripHeaders, params: tripPath, body: {} },
    );
    assert.ok(authorized.data, JSON.stringify(authorized.error));
    const candidates = await registrarOpened.client.GET(
      '/api/v1/field-trips/{tripId}/candidates',
      { headers: tripHeaders, params: tripPath },
    );
    const milaCandidate = candidates.data?.items.find(
      (item) => item.givenName === 'Mila',
    );
    assert.ok(milaCandidate, 'Mila can be invited to the trip');
    const invited = await registrarOpened.client.POST(
      '/api/v1/field-trips/{tripId}/participants',
      {
        headers: tripHeaders,
        params: tripPath,
        body: {
          enrollmentId: milaCandidate.enrollmentId,
          idempotencyKey: randomUUID(),
        },
      },
    );
    assert.ok(invited.data, JSON.stringify(invited.error));
    await family.reload();
    await family
      .getByText('I allow my child to join the shore walk.')
      .waitFor();
    await inspect(family, 'guardian field trip permission', 390);
    await family.setViewportSize({ width: 1440, height: 900 });
    await family
      .getByRole('button', { name: 'Give permission for Mila Harbor' })
      .click();
    await family
      .getByText('You gave permission for Browser tide pools.')
      .waitFor();
    await family.reload();
    await family
      .getByText('Nothing for Mila Harbor is waiting for your answer.')
      .waitFor();
    // Ruth's authority does not cover grades, so none are offered until staff
    // extend it.
    await family
      .getByRole('link', { name: 'Messages about Family clay studio' })
      .waitFor();
    assert.equal(
      await family
        .getByRole('link', { name: 'Grades in Family clay studio' })
        .count(),
      0,
    );
    const administratorOpened = await openSyntheticNativeSession({
      personaKey: 'platform-administrator',
      organizationId: harborOrganization,
      baseUrl: apiUrl,
      accessCode,
    });
    const gradesAuthority = randomUUID();
    const gradesGranted = await administratorOpened.client.POST(
      '/api/v1/organizations/{organizationId}/guardian-authorities',
      {
        headers: {
          'x-becomuna-organization': harborOrganization,
          'idempotency-key': gradesAuthority,
        },
        params: { path: { organizationId: harborOrganization } },
        body: {
          authorityId: gradesAuthority,
          guardianId: '10000000-0000-4000-8000-000000001005',
          dependentId: '10000011-0000-4000-8000-000000000020',
          scope: { gradebook: true },
        },
      },
    );
    assert.ok(gradesGranted.data, JSON.stringify(gradesGranted.error));
    await family.reload();
    // Assigned work and released results open from the child's class and lead back to the child.
    await family
      .getByRole('link', { name: 'Grades in Family clay studio' })
      .click();
    await family
      .getByRole('heading', { name: 'Work and results in Family clay studio' })
      .waitFor();
    await family.getByText('No released gradebook items').waitFor();
    await inspect(family, 'guardian child class results', 390);
    await family.setViewportSize({ width: 1440, height: 900 });
    await family.getByRole('link', { name: 'Back to Mila Harbor' }).click();
    await family.waitForURL((url) => url.searchParams.has('learnerId'));

    // Conferences: a teacher offers times, a guardian books, moves and is
    // seen, all by name.
    const teacherPage = await openSchoolPage('teacher');
    await teacherPage.goto(webUrl + '/calendar');
    await assertWorkspace(teacherPage);
    await teacherPage.goto(webUrl + '/conferences');
    await assertWorkspace(teacherPage);
    await teacherPage
      .getByRole('heading', { name: 'Parent-teacher conferences' })
      .waitFor();
    await teacherPage
      .getByRole('button', { name: 'Offer conferences', exact: true })
      .first()
      .click();
    const offerDrawer = teacherPage.getByRole('dialog', {
      name: 'Offer conferences',
    });
    await offerDrawer
      .getByRole('textbox', { name: /^Name/ })
      .fill('Browser winter conferences');
    await offerDrawer
      .getByRole('button', { name: 'Create conferences' })
      .click();
    await teacherPage.getByText(/^Created as a draft/).waitFor();
    await teacherPage.keyboard.press('Escape');
    await offerDrawer.waitFor({ state: 'hidden' });
    await teacherPage
      .getByRole('button', { name: 'Add times to Browser winter conferences' })
      .click();
    const timesDrawer = teacherPage.getByRole('dialog', {
      name: 'Add times to Browser winter conferences',
    });
    const calendarChoice = timesDrawer.getByRole('combobox', {
      name: /^Calendar/,
    });
    await calendarChoice.waitFor();
    if (!(await calendarChoice.inputValue()))
      await calendarChoice.selectOption({ index: 1 });
    const firstDay = new Date(Date.now() + 5 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await timesDrawer
      .getByLabel(/^First appointment starts/)
      .fill(firstDay + 'T09:00');
    await inspect(teacherPage, 'teacher conference times', 1440);
    await timesDrawer
      .getByRole('button', { name: 'Add times', exact: true })
      .click();
    await teacherPage.getByText('Times added.').waitFor();
    await teacherPage.keyboard.press('Escape');
    await timesDrawer.waitFor({ state: 'hidden' });
    await teacherPage.getByText('4 appointments').waitFor();
    await teacherPage
      .getByRole('button', {
        name: 'Open Browser winter conferences to families',
      })
      .click();
    await teacherPage
      .getByRole('dialog')
      .getByRole('button', { name: 'Open to families' })
      .click();
    await teacherPage.getByText('Families can now book.').waitFor();

    await family.getByRole('button', { name: 'Back to My Family' }).click();
    await family
      .getByRole('main')
      .getByRole('link', { name: /Theo Minor/ })
      .first()
      .click();
    await family
      .getByRole('heading', { name: /Theo Minor/ })
      .first()
      .waitFor();
    await family
      .getByRole('link', { name: 'Book or change a conference' })
      .click();
    await family.waitForURL((url) => url.pathname === '/conferences');
    const choices = family.getByRole('button', { name: /^Choose / });
    await choices.first().waitFor();
    assert.equal(await choices.count(), 4);
    for (const width of [390, 1440]) {
      await inspect(family, 'guardian conferences', width);
      await family.screenshot({
        path: evidence + `/guardian-conferences-${width}.png`,
        fullPage: true,
      });
    }
    await choices.first().click();
    const bookDrawer = family.getByRole('dialog', {
      name: 'Book a conference',
    });
    await bookDrawer.getByText('Theo Minor').waitFor();
    await bookDrawer.getByRole('button', { name: 'Confirm booking' }).click();
    await bookDrawer.getByText('Conference booked.').waitFor();
    await bookDrawer.getByRole('button', { name: 'Done' }).click();
    await bookDrawer.waitFor({ state: 'hidden' });
    await family.reload();
    await choices.first().waitFor();
    assert.equal(
      await choices.count(),
      3,
      'a booked time is no longer offered',
    );
    const openConference = async (page) => {
      // The address keeps an open conference, so a reload opens it again.
      if (!new URL(page.url()).searchParams.has('conference'))
        await page
          .getByRole('main')
          .getByRole('button', { name: /Browser winter conferences/ })
          .first()
          .click();
      const drawer = page.getByRole('dialog', {
        name: 'Browser winter conferences',
      });
      await drawer.waitFor();
      return drawer;
    };
    let conferenceDrawer = await openConference(family);
    await conferenceDrawer
      .getByRole('button', { name: 'Change the time' })
      .click();
    const newTime = conferenceDrawer.getByRole('combobox', {
      name: /^New time/,
    });
    await newTime.selectOption({ index: 1 });
    await conferenceDrawer
      .getByRole('button', { name: 'Move conference' })
      .click();
    await conferenceDrawer.waitFor({ state: 'hidden' });

    await teacherPage.reload();
    const staffDrawer = await openConference(teacherPage);
    await staffDrawer.getByText('Theo Minor').first().waitFor();
    await inspect(teacherPage, 'teacher conference', 390);
    await teacherPage.setViewportSize({ width: 1440, height: 900 });
    await staffDrawer
      .getByRole('textbox', { name: /^Preparation note/ })
      .fill('Browser: bring the clay portfolio.');
    await staffDrawer
      .getByRole('combobox', { name: /^Who can read the preparation/ })
      .selectOption('authorized_participants');
    await staffDrawer.getByRole('button', { name: 'Save preparation' }).click();
    await staffDrawer.getByText('Preparation saved.').waitFor();
    await family.reload();
    conferenceDrawer = await openConference(family);
    await conferenceDrawer
      .getByText('Browser: bring the clay portfolio.')
      .waitFor();
    assert.equal(
      await conferenceDrawer
        .getByRole('button', { name: 'Record outcome' })
        .count(),
      0,
      'a guardian is not offered staff commands',
    );
    await conferenceDrawer
      .getByRole('button', { name: 'Cancel conference' })
      .click();
    await family
      .getByRole('dialog', { name: 'Cancel this conference?' })
      .getByRole('button', { name: 'Cancel conference' })
      .click();
    await conferenceDrawer.getByText('Cancelled').first().waitFor();
    // The guardian books again and the teacher records what happened.
    await family.keyboard.press('Escape');
    await conferenceDrawer.waitFor({ state: 'hidden' });
    await choices.first().click();
    await bookDrawer.getByRole('button', { name: 'Confirm booking' }).click();
    await bookDrawer.getByText('Conference booked.').waitFor();
    // The teacher still has the cancelled booking open; its address keeps it.
    await teacherPage.reload();
    await staffDrawer.getByText('Cancelled').first().waitFor();
    await teacherPage.keyboard.press('Escape');
    await staffDrawer.waitFor({ state: 'hidden' });
    const outcomeDrawer = await openConference(teacherPage);
    await outcomeDrawer
      .getByRole('combobox', { name: /^Outcome/ })
      .selectOption('held');
    await outcomeDrawer
      .getByRole('textbox', { name: /^Outcome note/ })
      .fill('Browser: agreed a reading plan.');
    await outcomeDrawer.getByRole('button', { name: 'Record outcome' }).click();
    await outcomeDrawer.getByText('Completed').first().waitFor();
    await outcomeDrawer
      .getByRole('region', { name: 'Notes' })
      .getByText('Browser: agreed a reading plan.')
      .waitFor();
    coverage.push(
      { persona: 'teacher', destination: '/conferences' },
      { persona: 'guardian', destination: '/conferences' },
    );
    visited.add('/conferences');
    // One Work queue: submitted work, missing attendance and announcements for
    // the teacher; each item opens where the work is done.
    const practiceClass = '1000000b-0000-4000-8000-000000000007';
    const schoolSession = (personaKey) =>
      openSyntheticNativeSession({
        personaKey,
        organizationId: harborOrganization,
        baseUrl: apiUrl,
        accessCode,
      });
    const teacherApi = await schoolSession('teacher');
    const learnerApi = await schoolSession('learner-harbor');
    const accepted = (result) => {
      assert.ok(result.data, JSON.stringify(result.error));
      return result.data;
    };
    // A calendar or notice opens the one conference it is about.
    const held = accepted(
      await teacherApi.client.GET('/api/v1/conference-bookings', {
        headers: teacherApi.headers,
      }),
    ).items.find(
      (item) =>
        item.title === 'Browser winter conferences' &&
        item.state === 'completed',
    );
    assert.ok(held?.startsAt, 'the held conference is read back');
    for (const address of [
      `?conference=${held.id}`,
      `?at=${encodeURIComponent(held.startsAt)}&series=${held.seriesId}`,
    ]) {
      await teacherPage.goto(webUrl + '/conferences' + address);
      const linked = teacherPage.getByRole('dialog', {
        name: 'Browser winter conferences',
      });
      await linked.getByText('Completed').first().waitFor();
      await teacherPage.keyboard.press('Escape');
      await linked.waitFor({ state: 'hidden' });
      assert.equal(new URL(teacherPage.url()).search, '');
    }
    await teacherPage.goto(webUrl + `/conferences?conference=${randomUUID()}`);
    await teacherPage
      .getByText(/That conference is not in your list/)
      .waitFor();
    const drafted = accepted(
      await teacherApi.client.POST('/api/v1/classes/{classId}/assignments', {
        headers: teacherApi.headers,
        params: { path: { classId: practiceClass } },
        body: {
          title: 'Browser reflection',
          instructions: 'Write one paragraph.',
          idempotencyKey: randomUUID(),
        },
      }),
    );
    accepted(
      await teacherApi.client.POST(
        '/api/v1/assignments/{assignmentId}/publish',
        {
          headers: teacherApi.headers,
          params: { path: { assignmentId: drafted.assignmentId } },
          body: {
            revisionId: drafted.revisionId,
            maxPoints: '10',
            idempotencyKey: randomUUID(),
          },
        },
      ),
    );
    accepted(
      await learnerApi.client.POST(
        '/api/v1/assignments/{assignmentId}/submissions',
        {
          headers: learnerApi.headers,
          params: { path: { assignmentId: drafted.assignmentId } },
          body: {
            response: { text: 'Browser reflection response' },
            idempotencyKey: randomUUID(),
          },
        },
      ),
    );
    execFileSync(
      'psql',
      [
        '-d',
        owner.toString(),
        '-v',
        'ON_ERROR_STOP=1',
        '-X',
        '-q',
        '-c',
        `INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
           VALUES('1000000c-0000-4000-8000-000000000011','1000000a-0000-4000-8000-000000003001',
             'Browser unrecorded session','instruction',now()-interval '3 hours',now()-interval '2 hours','scheduled');
         INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state,actual_start)
           VALUES('1000000c-0000-4000-8000-000000000012','${practiceClass}','online_live',
             '1000000c-0000-4000-8000-000000000011','in_progress',now()-interval '3 hours');
         INSERT INTO session_staff(id,session_id,person_id,role)
           VALUES('1000000c-0000-4000-8000-000000000013','1000000c-0000-4000-8000-000000000012',
             '10000000-0000-4000-8000-000000001003','facilitator');
         INSERT INTO session_participants(id,session_id,class_enrollment_id)
           VALUES('1000000c-0000-4000-8000-000000000014','1000000c-0000-4000-8000-000000000012',
             '1000000b-0000-4000-8000-00000000000a');
         -- Grading needs its own class-scoped grant under the same consent.
         INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
           SELECT gen_random_uuid(),'10000000-0000-4000-8000-000000001001','10000000-0000-4000-8000-000000001003',
             '1000000b-0000-4000-8000-000000000008','10000006-0000-4000-8000-000000001003',p.id,
             '10000000-0000-4000-8000-000000001001','instruction','consent','1000000b-0000-4000-8000-00000000000f',
             now()-interval '1 hour',now()+interval '30 days'
           FROM permissions p WHERE p.code='write_gradebook';`,
      ],
      { stdio: 'inherit' },
    );
    const staffMain = teacherPage.getByRole('main');
    await teacherPage.keyboard.press('Escape');
    await teacherPage.goto(webUrl + '/');
    await assertWorkspace(teacherPage);
    await staffMain.getByText(/^Browser reflection: /).waitFor();
    await staffMain.getByRole('link', { name: 'Open Work queue' }).click();
    await teacherPage.waitForURL((url) => url.pathname === '/work');
    await staffMain
      .getByRole('heading', { name: 'Work queue', exact: true })
      .waitFor();
    await staffMain.getByText('Submission to grade', { exact: true }).waitFor();
    const unrecorded = staffMain.getByRole('heading', {
      level: 3,
      name: 'Browser unrecorded session',
    });
    await unrecorded.waitFor();
    await staffMain.getByText('Learners not recorded: 1 of 1').waitFor();
    for (const width of [390, 1440]) {
      await inspect(teacherPage, 'teacher work queue', width);
      await teacherPage.screenshot({
        path: evidence + `/work-queue-teacher-${width}.png`,
        fullPage: true,
      });
    }
    await staffMain.getByRole('button', { name: /^Grade/ }).click();
    await teacherPage.waitForURL(
      (url) =>
        url.pathname.startsWith('/teaching/classes/') &&
        url.searchParams.has('submission'),
    );
    await staffMain.getByLabel('Points', { exact: true }).fill('9');
    await staffMain.getByRole('button', { name: 'Save grade draft' }).click();
    await staffMain.getByText('Current points 9').waitFor();
    await staffMain.getByText('Grade saved, ready for release.').waitFor();
    // The retired gradebook address opens the queue, now holding the release.
    await teacherPage.goto(webUrl + '/teaching/gradebook');
    await teacherPage.waitForURL((url) => url.pathname === '/work');
    await staffMain.getByText('Grade to release', { exact: true }).waitFor();
    await staffMain.getByRole('button', { name: /^Release grade/ }).click();
    await staffMain.getByRole('button', { name: 'Release revision' }).click();
    await teacherPage
      .getByRole('dialog')
      .getByRole('button', { name: /^(Confirm|Continue|Release)/ })
      .click();
    await staffMain.getByText(/^The grade for .+ is released\.$/).waitFor();
    await teacherPage.goto(webUrl + '/work');
    await unrecorded.waitFor();
    assert.equal(
      await staffMain.getByText(/^Browser reflection: /).count(),
      0,
      'released work leaves the queue',
    );
    // Announcements are a tab of the class for its teacher and its learners.
    await teacherPage.goto(
      webUrl + `/teaching/classes/${practiceClass}?view=announcements`,
    );
    await staffMain
      .getByRole('textbox', { name: /^Title/ })
      .fill('Browser class news');
    await staffMain
      .getByRole('textbox', { name: /^Message/ })
      .fill('Bring your clay on Friday.');
    await staffMain.getByRole('button', { name: 'Post announcement' }).click();
    await staffMain.getByText('Announcement saved.').waitFor();
    await inspect(teacherPage, 'teacher announcements tab', 1440);
    const learnerPage = await openSchoolPage('learner-harbor');
    await learnerPage.goto(webUrl + `/learning/classes/${practiceClass}`);
    await assertWorkspace(learnerPage);
    await learnerPage
      .getByRole('tab', { name: 'Announcements', exact: true })
      .click();
    await learnerPage.getByText('Bring your clay on Friday.').waitFor();
    assert.equal(
      await learnerPage.getByRole('button', { name: 'Withdraw' }).count(),
      0,
      'a learner is not offered staff commands',
    );
    for (const width of [390, 1440]) {
      await inspect(learnerPage, 'learner announcements tab', width);
      await learnerPage.screenshot({
        path: evidence + `/class-announcements-tab-${width}.png`,
        fullPage: true,
      });
    }
    // A learner's safety report asks two questions and names its readers.
    await learnerPage.goto(webUrl + '/learning/support');
    await learnerPage
      .getByRole('heading', { name: 'Tell us about something unsafe' })
      .waitFor();
    await learnerPage
      .getByText(/Only the safeguarding team can open/)
      .waitFor();
    const classChoice = learnerPage.getByRole('combobox', {
      name: /^Which class are you in/,
    });
    if (await classChoice.count()) await classChoice.selectOption({ index: 1 });
    await learnerPage.getByRole('button', { name: 'Send report' }).click();
    await learnerPage.getByText('Tell us what happened.').waitFor();
    await learnerPage
      .getByRole('textbox', { name: /^What happened/ })
      .fill('Browser safety report');
    await learnerPage.getByRole('radio', { name: 'No', exact: true }).check();
    await learnerPage.getByText(/^Get help now\./).waitFor();
    for (const width of [390, 1440]) {
      await inspect(learnerPage, 'learner safety report', width);
      await learnerPage.screenshot({
        path: evidence + `/learner-safety-report-${width}.png`,
        fullPage: true,
      });
    }
    // Without a safeguarding team the server refuses, and the learner is told
    // plainly that nothing was sent.
    await learnerPage.getByRole('button', { name: 'Send report' }).click();
    await learnerPage.getByText(/^Your report was not sent\./).waitFor();
    execFileSync(
      'psql',
      [
        '-d',
        owner.toString(),
        '-v',
        'ON_ERROR_STOP=1',
        '-X',
        '-q',
        '-c',
        `INSERT INTO capabilities(id,code,name)
           SELECT gen_random_uuid(),'safeguarding_intake','Safeguarding intake'
           WHERE NOT EXISTS(SELECT 1 FROM capabilities WHERE code='safeguarding_intake');
         INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled)
           SELECT gen_random_uuid(),'10000000-0000-4000-8000-000000003001',id,code,true
           FROM capabilities WHERE code='safeguarding_intake';`,
      ],
      { stdio: 'inherit' },
    );
    await learnerPage.getByRole('button', { name: 'Send report' }).click();
    await learnerPage.getByText(/^We got your report\./).waitFor();
    // The registrar may review reports here, so they are told, without a word
    // of what the report says.
    await registrarPage.goto(webUrl + '/notifications');
    await registrarPage
      .getByRole('main')
      .getByText('New safety report to review')
      .first()
      .waitFor();
    assert.equal(
      await registrarPage.getByText('Browser safety report').count(),
      0,
      'the notice carries nothing from the report',
    );
    for (const width of [390, 1440]) {
      await inspect(registrarPage, 'registrar safety report notice', width);
      await registrarPage.screenshot({
        path: evidence + `/safety-report-notice-${width}.png`,
        fullPage: true,
      });
    }
    // The phone bar holds the most used places, and the rest is under More.
    await learnerPage.setViewportSize({ width: 390, height: 844 });
    const phoneBar = learnerPage.getByRole('navigation', {
      name: 'Mobile primary destinations',
    });
    assert.deepEqual(await phoneBar.getByRole('link').allTextContents(), [
      'Home',
      'My Learning',
      'Assignments',
      'Messages',
    ]);
    await phoneBar.getByRole('link', { name: 'Messages' }).click();
    await learnerPage.waitForURL((url) => url.pathname === '/messages');
    await learnerPage.screenshot({ path: evidence + '/phone-bar-390.png' });
    // Everyone reaches People from Messages, in their menu or not.
    await learnerPage
      .getByRole('main')
      .getByRole('button', { name: 'People', exact: true })
      .click();
    await learnerPage.waitForURL(
      (url) => url.pathname === '/people' && !url.searchParams.has('message'),
    );
    await learnerPage
      .getByRole('heading', { name: 'People' })
      .first()
      .waitFor();
    // New message: find someone by name in Messages, then talk both ways.
    await learnerPage.setViewportSize({ width: 1440, height: 900 });
    await learnerPage.goto(webUrl + '/messages');
    await learnerPage.getByRole('button', { name: 'New message' }).click();
    await learnerPage.getByLabel(/^To/).fill('Grace');
    await learnerPage
      .getByRole('dialog')
      .getByRole('button', { name: /Grace Teacher/ })
      .click();
    await learnerPage.getByText('Private to you and Grace Teacher').waitFor();
    await learnerPage
      .getByRole('textbox', { name: /^Subject/ })
      .fill('Browser clay question');
    await learnerPage
      .getByRole('textbox', { name: /^Message/ })
      .fill('Which clay should I bring?');
    for (const width of [390, 1440]) {
      await inspect(learnerPage, 'learner new message', width);
      await learnerPage.screenshot({
        path: evidence + `/new-message-${width}.png`,
        fullPage: true,
      });
    }
    await learnerPage.getByRole('button', { name: 'Send to Grace' }).click();
    // A person's message opens in Sent, with the conversation beside the list.
    await learnerPage.waitForURL(
      (url) => url.searchParams.get('box') === 'sent',
    );
    await learnerPage.getByText('Which clay should I bring?').first().waitFor();
    await teacherPage.goto(webUrl + '/messages');
    const conversation = (page) =>
      page
        .getByRole('main')
        .getByRole('button', { name: /Browser clay question/ })
        .first();
    const moreActions = async (page, name) => {
      await page
        .getByRole('main')
        .getByRole('button', { name: 'More actions', exact: true })
        .click();
      return page.getByRole('menuitem', { name });
    };
    await conversation(teacherPage).click();
    await staffMain
      .locator('p', { hasText: 'Which clay should I bring?' })
      .last()
      .waitFor();
    // Opening it reads it, and a flag keeps it under Follow up.
    await staffMain
      .getByRole('button', { name: 'Follow up', exact: true })
      .last()
      .click();
    await staffMain
      .getByRole('button', { name: /^Follow up/ })
      .first()
      .click();
    await conversation(teacherPage).click();
    // A name opens the person, who leads to the class they share.
    await staffMain.getByRole('textbox', { name: /^Write a reply/ }).waitFor();
    await staffMain
      .getByRole('button', { name: /Ada Learner/ })
      .last()
      .click();
    const about = teacherPage.getByRole('dialog', { name: 'Ada Learner' });
    await about.getByText('Classes you share').waitFor();
    await inspect(teacherPage, 'person details', 1440);
    await teacherPage.screenshot({
      path: evidence + '/message-person-1440.png',
      fullPage: true,
    });
    await teacherPage.keyboard.press('Escape');
    await about.waitFor({ state: 'hidden' });
    await staffMain
      .getByRole('textbox', { name: /^Write a reply/ })
      .fill('Red clay.');
    await staffMain.getByRole('button', { name: 'Send to Ada' }).click();
    // The posted message, not the text still in the message box: blocking
    // before it is sent would refuse it.
    await staffMain.locator('p', { hasText: /^Red clay\.$/ }).waitFor();
    // Staff may block a learner; the learner still reads, without a reason.
    await (await moreActions(teacherPage, /^Block /)).click();
    await staffMain.getByText(/^You blocked /).waitFor();
    await inspect(teacherPage, 'teacher blocked a conversation', 1440);
    await learnerPage.goto(webUrl + '/messages');
    await conversation(learnerPage).click();
    await learnerPage.locator('p', { hasText: /^Red clay\.$/ }).waitFor();
    await learnerPage
      .getByText('You can read this conversation, but new messages')
      .waitFor();
    assert.equal(
      await learnerPage.getByRole('button', { name: /^Send to / }).count(),
      0,
      'a blocked person cannot reply',
    );
    const reportItem = await moreActions(learnerPage, 'Report a message');
    await reportItem.waitFor();
    assert.equal(
      await learnerPage.getByRole('menuitem', { name: /^Block / }).count(),
      0,
      'staff cannot be blocked',
    );
    await reportItem.click();
    await learnerPage
      .getByRole('button', { name: /^Report/ })
      .last()
      .click();
    await learnerPage
      .getByRole('textbox', { name: /^What is wrong/ })
      .fill('Browser report');
    await learnerPage.getByRole('button', { name: 'Send report' }).click();
    await learnerPage.getByText(/^Reported\./).waitFor();
    await inspect(learnerPage, 'learner reported a message', 390);
    await (await moreActions(teacherPage, /^Unblock /)).click();
    await staffMain.getByRole('textbox', { name: /^Write a reply/ }).waitFor();
    // Safety reporting and alerts: a manager joins the safeguarding team and
    // turns both on after a review, a learner tells the team, and the team
    // answers outside the ordinary conversations.
    const managerPage = await openSchoolPage('platform-administrator');
    const alertSetting = managerPage.getByRole('main');
    const reviewForm = (name) =>
      alertSetting
        .locator('form')
        .filter({ has: managerPage.getByRole('button', { name }) })
        .first();
    const fillReview = async (form) => {
      await form
        .getByRole('textbox', { name: /^Who reviewed it/ })
        .fill('Browser reviewer');
      await form.getByRole('textbox', { name: /^Their role/ }).fill('Counsel');
      await form
        .getByRole('textbox', { name: /^Date reviewed/ })
        .fill('2026-01-15');
    };
    await managerPage.goto(
      webUrl +
        `/organizations/${harborOrganization}/people/10000000-0000-4000-8000-000000001009?section=access`,
    );
    const roleForm = managerPage.locator('form').filter({
      has: managerPage.getByRole('button', { name: 'Assign role' }),
    });
    await addAdultProfile(managerPage);
    await roleForm.getByLabel(/^Role/).selectOption('safeguarding_team');
    await roleForm.getByRole('button', { name: 'Assign role' }).click();
    await managerPage.getByText('Role assigned.').waitFor();
    await managerPage.goto(
      webUrl + `/organizations/${harborOrganization}/settings`,
    );
    // An earlier journey left reporting on, so it goes off and on again.
    await alertSetting
      .getByRole('button', { name: 'Turn safety reporting off' })
      .click();
    const reportingForm = reviewForm('Turn safety reporting on');
    await reportingForm.waitFor();
    await fillReview(reportingForm);
    for (const width of [390, 1440]) {
      await inspect(managerPage, 'safety reporting setting', width);
      await managerPage.screenshot({
        path: evidence + `/safety-reporting-setting-${width}.png`,
        fullPage: true,
      });
    }
    await reportingForm
      .getByRole('button', { name: 'Turn safety reporting on' })
      .click();
    await alertSetting.getByText(/Safety reporting is on\./).waitFor();
    // Official records go on after a review; then a registrar says what
    // students need to graduate.
    // Harbor is a community program, so it is not offered them until it is a
    // school.
    await managerPage.reload();
    await alertSetting
      .getByText(/^Only a program of the type School keeps official records/)
      .waitFor();
    execFileSync('psql', [
      ...['-d', owner.toString(), '-qX', '-v', 'ON_ERROR_STOP=1', '-c'],
      "UPDATE operations SET kind='school' WHERE id='10000000-0000-4000-8000-000000003001'",
    ]);
    await managerPage.reload();
    const recordsForm = reviewForm('Turn official records on');
    await fillReview(recordsForm);
    await inspect(managerPage, 'official records setting', 390);
    await recordsForm
      .getByRole('button', { name: 'Turn official records on' })
      .click();
    await alertSetting
      .getByRole('button', { name: 'Turn official records off' })
      .waitFor();
    await alertSetting.getByText(/reviewed by Browser reviewer/).waitFor();
    await registrarPage.goto(webUrl + '/registrar/school-year');
    const requirements = registrarPage
      .getByRole('main')
      .getByRole('textbox', { name: /^Requirements/ });
    await requirements.fill('English, 4\nTotal credits, 24\nService hours');
    await registrarPage
      .getByRole('button', { name: 'Publish requirements' })
      .click();
    await registrarPage.getByText(/^Version 1, published/).waitFor();
    for (const width of [390, 1440]) {
      await inspect(registrarPage, 'graduation requirements', width);
      await registrarPage.screenshot({
        path: evidence + `/graduation-requirements-${width}.png`,
        fullPage: true,
      });
    }
    await managerPage.reload();
    await fillReview(reviewForm('Turn safety alerts on'));
    await inspect(managerPage, 'safety alert setting', 390);
    await alertSetting
      .getByRole('button', { name: 'Turn safety alerts on' })
      .click();
    await alertSetting.getByText(/^Safety alerts are on\./).waitFor();
    await learnerPage.goto(webUrl + '/messages');
    await learnerPage
      .getByRole('main')
      .getByRole('button', { name: 'Get help', exact: true })
      .click();
    await learnerPage.waitForURL((url) => url.pathname === '/learning/support');
    await learnerPage
      .getByRole('textbox', { name: /^What do you want to tell us/ })
      .fill('Browser safety alert');
    for (const width of [390, 1440]) {
      await inspect(learnerPage, 'learner safety alert', width);
      await learnerPage.screenshot({
        path: evidence + `/safety-alert-learner-${width}.png`,
        fullPage: true,
      });
    }
    await learnerPage
      .getByRole('button', { name: 'Send safety alert' })
      .click();
    await learnerPage
      .locator('p', { hasText: 'Browser safety alert' })
      .first()
      .waitFor();
    // The team sees the alert in its own mailbox, with nobody named.
    await registrarPage.goto(webUrl + '/messages?box=safety');
    const alertTeam = registrarPage.getByRole('main');
    await alertTeam
      .getByRole('button', { name: /Alert from a learner/ })
      .first()
      .click();
    await alertTeam.getByRole('button', { name: 'Open alert' }).waitFor();
    assert.equal(
      await alertTeam.getByText('Browser safety alert').count(),
      0,
      'an alert stays closed until someone opens it',
    );
    for (const width of [390, 1440]) {
      await inspect(registrarPage, 'team safety mailbox', width);
      await registrarPage.screenshot({
        path: evidence + `/safety-mailbox-${width}.png`,
        fullPage: true,
      });
    }
    await alertTeam.getByRole('button', { name: 'Open alert' }).click();
    await alertTeam.getByText('Browser safety alert').first().waitFor();
    await alertTeam.getByRole('button', { name: 'Take this up' }).click();
    await alertTeam.getByRole('textbox', { name: /^Reply to Ada/ }).waitFor();
    // Safeguarding holds the same alert and its conversation.
    await registrarPage.goto(webUrl + '/student-services/safeguarding');
    await alertTeam.getByRole('button', { name: /^Ada / }).first().click();
    await alertTeam.getByText('Browser safety alert').first().waitFor();
    await alertTeam
      .getByRole('textbox', { name: /^Message/ })
      .fill('We are here to help.');
    await alertTeam.getByRole('button', { name: 'Post message' }).click();
    await alertTeam.locator('p', { hasText: 'We are here to help.' }).waitFor();
    for (const width of [390, 1440]) {
      await inspect(registrarPage, 'team safety alert', width);
      await registrarPage.screenshot({
        path: evidence + `/safety-alert-team-${width}.png`,
        fullPage: true,
      });
    }
    await learnerPage.reload();
    await learnerPage.getByRole('button', { name: /^Sent / }).click();
    await learnerPage.getByText('We are here to help.').waitFor();
    await learnerPage.goto(webUrl + '/messages');
    await learnerPage
      .getByRole('button', { name: /Browser clay question/ })
      .first()
      .waitFor();
    assert.equal(
      await learnerPage.getByText('We are here to help.').count(),
      0,
      'a safety alert stays out of the ordinary conversations',
    );
    // A facilitator's People holds the learners in their own sessions.
    execFileSync(
      'psql',
      [
        '-d',
        owner.toString(),
        '-v',
        'ON_ERROR_STOP=1',
        '-X',
        '-q',
        '-c',
        `INSERT INTO session_staff(id,session_id,person_id,role)
           SELECT gen_random_uuid(),'1000000c-0000-4000-8000-000000000012',ra.person_id,'facilitator'
           FROM role_assignments ra JOIN roles r ON r.id=ra.role_id
           WHERE r.code='room_facilitator' LIMIT 1;`,
      ],
      { stdio: 'inherit' },
    );
    const facilitatorPage = await openSchoolPage('facilitator');
    await facilitatorPage.goto(webUrl + '/people');
    await facilitatorPage
      .getByRole('navigation', { name: 'People views' })
      .getByRole('button', { name: /^Browser unrecorded session/ })
      .click();
    await facilitatorPage
      .getByRole('main')
      .getByRole('button', { name: /^Ada / })
      .waitFor();
    await facilitatorPage.screenshot({
      path: evidence + '/people-facilitator-1440.png',
      fullPage: true,
    });
    // The registrar's old directory address opens inside People.
    await registrarPage.goto(
      webUrl + `/organizations/${harborOrganization}/people`,
    );
    await registrarPage.waitForURL((url) => url.pathname === '/people');
    await registrarPage
      .getByRole('button', { name: 'Apply filters' })
      .waitFor();
    await inspect(registrarPage, 'registrar organization people', 390);
    await registrarPage.setViewportSize({ width: 1440, height: 900 });
    await registrarPage.screenshot({
      path: evidence + '/people-organization-1440.png',
      fullPage: true,
    });
    // Class completion: a registrar chooses the policy, the teacher records it
    // from the roster, and only the registrar can undo it.
    const registrarMain = registrarPage.getByRole('main');
    const openCompletion = async () => {
      await registrarPage.goto(webUrl + `/classes/${practiceClass}`);
      await registrarPage
        .getByRole('tab', { name: 'Completion', exact: true })
        .click();
    };
    const openRoster = () =>
      teacherPage.goto(
        webUrl + `/teaching/classes/${practiceClass}?view=roster`,
      );
    await openRoster();
    await staffMain
      .getByText(/^A registrar or administrator needs to choose/)
      .waitFor();
    await openCompletion();
    await registrarMain
      .getByRole('link', {
        name: 'Publish one on a program’s Completion tab',
      })
      .click();
    await registrarPage.waitForURL((url) => url.pathname === '/programs');
    await registrarMain
      .getByRole('link', { name: 'Browser group practice' })
      .first()
      .click();
    await registrarPage.waitForURL((url) =>
      /^\/programs\/[^/]+$/.test(url.pathname),
    );
    // Another offering is added to the program from its Offerings tab.
    await registrarPage
      .getByRole('tab', { name: 'Offerings', exact: true })
      .click();
    await registrarMain
      .getByRole('button', { name: 'Add an offering' })
      .click();
    const offeringDrawer = registrarPage.getByRole('dialog', {
      name: 'Add an offering',
    });
    await offeringDrawer.getByLabel(/^Offering name/).fill('Browser evenings');
    await offeringDrawer
      .getByLabel(/^Description/)
      .fill('The same program in the evening.');
    await offeringDrawer
      .getByRole('button', { name: 'Publish offering' })
      .click();
    await offeringDrawer.getByText('Offering published.').waitFor();
    await registrarPage.keyboard.press('Escape');
    await offeringDrawer.waitFor({ state: 'hidden' });
    await registrarMain
      .getByText('Browser evenings')
      .filter({ visible: true })
      .first()
      .waitFor();
    for (const width of [390, 1440]) {
      await inspect(registrarPage, 'registrar program offerings', width);
      await registrarPage.screenshot({
        path: evidence + `/program-offerings-${width}.png`,
        fullPage: true,
      });
    }
    await registrarPage
      .getByRole('tab', { name: 'Completion', exact: true })
      .click();
    for (const [code, minutes] of [
      ['browser-hours', '60'],
      ['browser-taught', ''],
    ]) {
      await registrarMain
        .getByRole('textbox', { name: /^Policy name/ })
        .fill(code);
      await registrarMain
        .getByLabel(/^Verified learning minutes/)
        .fill(minutes);
      await registrarMain
        .getByRole('button', { name: 'Publish policy' })
        .click();
      await registrarMain.getByText(code).first().waitFor();
    }
    await openCompletion();
    const choosePolicy = async (label, command) => {
      const select = registrarMain.getByRole('combobox', {
        name: /^Completion policy/,
      });
      await select.waitFor();
      const option = select.locator('option').filter({ hasText: label });
      await select.selectOption(await option.getAttribute('value'));
      await registrarMain.getByRole('button', { name: command }).click();
      await registrarMain
        .getByText('The completion policy is saved.')
        .waitFor();
    };
    await choosePolicy('browser-hours', 'Use this policy');
    await registrarMain
      .getByText('Missing: 0 of 60 verified minutes')
      .first()
      .waitFor();
    assert.equal(
      await registrarMain
        .getByRole('button', { name: /^Record completion for / })
        .count(),
      0,
      'completion is not offered while evidence is missing',
    );
    for (const width of [390, 1440]) {
      await inspect(registrarPage, 'registrar class completion', width);
      await registrarPage.screenshot({
        path: evidence + `/class-completion-registrar-${width}.png`,
        fullPage: true,
      });
    }
    await choosePolicy('browser-taught', 'Change policy');
    await openRoster();
    const recordCompletion = staffMain
      .getByRole('button', { name: /^Record completion for / })
      .first();
    await recordCompletion.click();
    await staffMain
      .getByText(/Only a registrar or administrator can undo it\.$/)
      .waitFor();
    for (const width of [390, 1440]) {
      await inspect(teacherPage, 'teacher class completion', width);
      await teacherPage.screenshot({
        path: evidence + `/class-completion-teacher-${width}.png`,
        fullPage: true,
      });
    }
    await staffMain.getByRole('button', { name: 'Confirm completion' }).click();
    await staffMain.getByText(/^Completion recorded for /).waitFor();
    assert.equal(
      await staffMain
        .getByRole('button', { name: /^Undo completion for / })
        .count(),
      0,
      'a teacher is not offered undo',
    );
    await openCompletion();
    await registrarMain
      .getByRole('button', { name: /^Undo completion for / })
      .first()
      .click();
    await registrarMain
      .getByRole('textbox', { name: /^Reason for undoing/ })
      .fill('Recorded for the wrong learner');
    await registrarMain
      .getByRole('button', { name: 'Undo completion', exact: true })
      .click();
    await registrarMain.getByText(/^Completion undone for /).waitFor();
    await registrarMain.getByText(/Recorded for the wrong learner$/).waitFor();
    // A learner has a Work queue of their own, without any staff work.
    await learnerPage.goto(webUrl + '/work');
    await learnerPage
      .getByRole('heading', { name: 'Work queue', exact: true })
      .waitFor();
    await learnerPage
      .getByText('Checking what is waiting.')
      .waitFor({ state: 'detached' });
    assert.equal(
      await learnerPage
        .getByText(/^(Submission to grade|Session without attendance)$/)
        .count(),
      0,
    );
    coverage.push(
      { persona: 'teacher', destination: '/work' },
      { persona: 'learner-harbor', destination: '/work' },
    );
    visited.add('/work');
    process.stdout.write('School operations browser journeys passed.\n');

    // Marketplace: buying and selling are two sections of one menu item, and
    // the old purchasing and sales addresses open the section that has them.
    execFileSync(
      'psql',
      [
        '-d',
        owner.toString(),
        '-v',
        'ON_ERROR_STOP=1',
        '-X',
        '-q',
        '-f',
        fileURLToPath(
          new URL('./marketplace-browser-seed.sql', import.meta.url),
        ),
      ],
      { stdio: 'inherit' },
    );
    // The leader of the organization's only site browses, orders and sells.
    const siteLeaderPage = await openSchoolPage('site-leader');
    // Noor is enrolled without a role, and Ruth's guardian role is not at the
    // site. The site's leader can still add Ruth as a guardian, and undo it.
    const leaderMain = siteLeaderPage.getByRole('main');
    await siteLeaderPage.goto(
      webUrl +
        `/organizations/${harborOrganization}/people/10000011-0000-4000-8000-000000000030?section=relationships`,
    );
    await leaderMain
      .getByRole('heading', { name: 'Add a guardian', exact: true })
      .waitFor();
    await leaderMain
      .getByRole('combobox', { name: /^Guardian/ })
      .selectOption({ label: 'Ruth Guardian' });
    await leaderMain.getByRole('checkbox', { name: 'Attendance' }).check();
    for (const width of [390, 1440]) {
      await inspect(siteLeaderPage, 'site leader adds a guardian', width);
      await siteLeaderPage.screenshot({
        path: evidence + `/add-guardian-${width}.png`,
        fullPage: true,
      });
    }
    await leaderMain.getByRole('button', { name: 'Add guardian' }).click();
    await leaderMain.getByText('Guardian added.').waitFor();
    await leaderMain
      .getByRole('button', { name: 'Revoke authority for Ruth Guardian' })
      .click();
    await leaderMain.getByText(/^Revoked /).waitFor();
    // A registrar reads the record but is not offered this.
    await registrarPage.goto(siteLeaderPage.url());
    await registrarPage
      .getByText('An administrator or the site leader can add a guardian.')
      .waitFor();
    await siteLeaderPage.goto(webUrl + '/marketplace');
    await siteLeaderPage
      .getByRole('tab', { name: 'Publisher hub', exact: true })
      .waitFor();
    await inspect(siteLeaderPage, 'marketplace for one site', 390);
    await siteLeaderPage
      .locator('#main-content')
      .getByRole('link', { name: /Northstar geometry/ })
      .first()
      .click();
    await siteLeaderPage
      .getByRole('heading', { name: 'Get this course' })
      .waitFor();
    assert.equal(
      await siteLeaderPage.getByText(/needs finance permission/).count(),
      0,
      'a site leader may order',
    );
    const grantOrganizationRole = (code, permissions) =>
      execFileSync('psql', [
        '-d',
        owner.toString(),
        '-v',
        'ON_ERROR_STOP=1',
        '-X',
        '-q',
        '-c',
        `WITH granted_role AS (
           INSERT INTO roles(id, code, name)
           VALUES (gen_random_uuid(), '${code}', '${code}')
           RETURNING id
         ), wanted AS (
           INSERT INTO permissions(id, code)
           SELECT gen_random_uuid(), unnest(ARRAY['${permissions.join("','")}'])
           ON CONFLICT (code) DO UPDATE SET code = excluded.code
           RETURNING id
         ), granted AS (
           INSERT INTO role_permissions(id, role_id, permission_id)
           SELECT gen_random_uuid(), granted_role.id, wanted.id
           FROM granted_role, wanted
         )
         INSERT INTO role_assignments(id, person_id, role_id, scope_id, valid_from)
         SELECT gen_random_uuid(), '10000000-0000-4000-8000-000000001007',
           granted_role.id, scope.id, now() - interval '1 hour'
         FROM granted_role, entity_refs scope
         WHERE scope.kind = 'organization'
           AND scope.organization_id = '${harborOrganization}'`,
      ]);
    grantOrganizationRole('browser_organization_leader', [
      'manage_organization',
      'write_catalog',
    ]);
    const leaderSession = await openSyntheticNativeSession({
      personaKey: 'site-leader',
      organizationId: harborOrganization,
      baseUrl: apiUrl,
      accessCode,
    });
    const leaderContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    schoolContexts.push(leaderContext);
    const leaderPage = await signedInPage(
      leaderContext,
      {
        credentials: leaderSession.credentials,
        session: { workspace: { organizationId: harborOrganization } },
      },
      harborOrganization,
    );
    const market = leaderPage.getByRole('main');
    const snapshot = async (name) => {
      for (const width of [390, 1440]) {
        await inspect(leaderPage, name, width);
        await leaderPage.screenshot({
          path: `${evidence}/${name}-${width}.png`,
          fullPage: true,
        });
      }
    };
    await leaderPage.goto(webUrl + '/');
    await assertWorkspace(leaderPage);
    await leaderPage
      .getByRole('link', { name: 'Marketplace', exact: true })
      .first()
      .click();
    await market.getByText('Northstar geometry').first().waitFor();
    await market.getByText('No licensed curriculum').waitFor();
    await snapshot('marketplace-browse');
    await market.getByRole('tab', { name: 'Publisher hub' }).click();
    await market.getByText('1 proposed listing to accept').waitFor();
    assert.equal(
      await market.getByRole('tab', { name: 'Sales and payouts' }).count(),
      0,
      'sales need finance authority',
    );
    await snapshot('publisher-overview');
    await market
      .getByRole('link', { name: '1 proposed listing to accept' })
      .click();
    await market
      .getByRole('link', { name: /^Northstar algebra/ })
      .filter({ visible: true })
      .first()
      .click();
    await market
      .getByRole('button', { name: 'Accept listing', exact: true })
      .click();
    await leaderPage
      .getByRole('dialog')
      .getByRole('button', { name: 'Accept listing', exact: true })
      .click();
    await market.getByText(/^Listing accepted\./).waitFor();
    await snapshot('publisher-listing');
    await market.getByRole('link', { name: 'Back to your listings' }).click();
    await market.getByText(/^Proposing a listing sets its price/).waitFor();

    // Finance staff buy, and see sales and payouts, at the same address.
    grantOrganizationRole('browser_finance', ['read_finance', 'write_finance']);
    await leaderPage.goto(
      webUrl + '/marketplace?section=publisher&view=listings',
    );
    // The proposal names its curriculum, offering, price and distributor.
    await market.getByRole('button', { name: 'Propose a listing' }).click();
    const proposal = leaderPage.getByRole('dialog', {
      name: 'Propose a listing',
    });
    await proposal
      .getByRole('combobox', { name: /^Distributor/ })
      .selectOption({ index: 1 });
    await proposal
      .getByRole('combobox', { name: /^Wholesale offering/ })
      .selectOption({ label: 'Harbor marine science license · revision 1' });
    await proposal
      .getByRole('combobox', { name: /^Curriculum/ })
      .selectOption({ label: 'Harbor marine science · version 1' });
    await proposal.getByRole('combobox', { name: /^Wholesale price/ }).click();
    await leaderPage.getByRole('option', { name: 'Free' }).click();
    await leaderPage.screenshot({
      path: `${evidence}/publisher-propose-1440.png`,
    });
    await proposal
      .getByRole('button', { name: 'Propose listing', exact: true })
      .click();
    await proposal.getByText(/^Listing proposed\./).waitFor();
    await leaderPage.keyboard.press('Escape');
    await proposal.waitFor({ state: 'hidden' });
    await market
      .getByRole('link', { name: /^Harbor marine science/ })
      .filter({ visible: true })
      .first()
      .waitFor();
    await snapshot('publisher-listings');
    // The same page sells files to the school's own families.
    await market
      .getByText('Fractions practice pack')
      .filter({ visible: true })
      .first()
      .waitFor();
    await market.getByRole('button', { name: 'Sell a material' }).click();
    const selling = leaderPage.getByRole('dialog', { name: 'Sell a material' });
    await selling
      .getByRole('textbox', { name: /^Name/ })
      .fill('Geometry practice pack');
    for (const width of [390, 1440]) {
      await inspect(leaderPage, 'publisher sell material', width);
      await leaderPage.screenshot({
        path: `${evidence}/publisher-sell-material-${width}.png`,
      });
    }
    await selling.getByRole('textbox', { name: /^Name/ }).fill('');
    await leaderPage.keyboard.press('Escape');
    await selling.waitFor({ state: 'hidden' });
    await leaderPage.goto(
      `${webUrl}/organizations/${harborOrganization}/online-sales`,
    );
    await leaderPage.waitForURL(
      (url) =>
        url.pathname === '/marketplace' &&
        url.searchParams.get('section') === 'publisher' &&
        url.searchParams.get('view') === 'sales',
    );
    for (const name of [
      'Online sales',
      'Curriculum orders',
      'Supplier payables',
      'Disputes',
      'Payouts',
    ])
      await market.getByRole('heading', { name, exact: true }).waitFor();
    await market.getByText('No curriculum orders').waitFor();
    await snapshot('publisher-sales');
    // A guardian finds it in Discover and gets it for a child, then has it
    // under My purchases.
    await family.goto(webUrl + '/discover');
    await assertWorkspace(family);
    const familyMain = family.getByRole('main');
    // The filter is a segmented control: the person clicks the label.
    await familyMain.getByText('Materials', { exact: true }).click();
    await familyMain.getByText('Fractions practice pack').first().waitFor();
    for (const width of [390, 1440]) {
      await inspect(family, 'guardian materials', width);
      await family.screenshot({
        path: `${evidence}/guardian-materials-${width}.png`,
        fullPage: true,
      });
    }
    await familyMain
      .getByRole('link', { name: /View material|Fractions practice pack/ })
      .filter({ visible: true })
      .first()
      .click();
    const pack = family.getByRole('dialog', {
      name: 'Fractions practice pack',
    });
    await pack
      .getByRole('combobox', { name: /^For/ })
      .selectOption({ label: 'Mila Harbor' });
    await family.screenshot({
      path: `${evidence}/guardian-material-1440.png`,
    });
    await pack.getByRole('button', { name: 'Get it free' }).click();
    await pack.getByRole('link', { name: 'your purchases' }).click();
    await familyMain
      .getByRole('button', { name: 'Download Fractions practice pack' })
      .waitFor();
    await familyMain.getByText(/^For Mila Harbor/).waitFor();
    for (const width of [390, 1440]) {
      await inspect(family, 'guardian my materials', width);
      await family.screenshot({
        path: `${evidence}/guardian-my-materials-${width}.png`,
        fullPage: true,
      });
    }
    coverage.push({
      persona: 'guardian',
      destination: '/discover?show=materials',
    });
    // The guardian gets tutoring, the registrar assigns a tutor and a time in
    // the Work queue, and the tutor says it was held.
    await family.goto(webUrl + '/discover');
    await assertWorkspace(family);
    await familyMain.getByText('Tutoring', { exact: true }).click();
    await familyMain.getByText('Fractions tutoring').first().waitFor();
    for (const width of [390, 1440]) {
      await inspect(family, 'guardian tutoring', width);
      await family.screenshot({
        path: `${evidence}/guardian-tutoring-${width}.png`,
        fullPage: true,
      });
    }
    await familyMain
      .getByRole('link', { name: /View tutoring|Fractions tutoring/ })
      .filter({ visible: true })
      .first()
      .click();
    const lessons = family.getByRole('dialog', { name: 'Fractions tutoring' });
    await lessons
      .getByRole('combobox', { name: /^For/ })
      .selectOption({ label: 'Mila Harbor' });
    await family.screenshot({
      path: `${evidence}/guardian-tutoring-drawer-1440.png`,
    });
    await lessons.getByRole('button', { name: 'Get it free' }).click();
    await lessons.getByRole('link', { name: 'your purchases' }).click();
    await familyMain
      .getByText(/2 of 2 sessions left · Your school is finding a tutor/)
      .waitFor();
    // One search finds pages and the records each person may open.
    // The registrar opened this record before, so it is named once, among the
    // recent ones, and not again under People.
    for (const [searcher, name, heading, opens] of [
      [family, 'guardian', 'My Family', /\/family\?learnerId=/],
      [
        registrarPage,
        'registrar',
        'Recently opened',
        /\/organizations\/.+\/people\//,
      ],
    ]) {
      await searcher
        .getByRole('button', { name: 'Search', exact: true })
        .first()
        .click();
      const search = searcher.getByRole('dialog', {
        name: 'Search pages and records',
      });
      await search.getByRole('combobox').fill('mila har');
      const found = search.getByRole('option', { name: /Mila Harbor/ });
      await found.first().waitFor();
      await search.getByText(heading, { exact: true }).first().waitFor();
      await searcher.screenshot({
        path: `${evidence}/${name}-search-1440.png`,
      });
      await found.first().click();
      await searcher.waitForURL(opens);
    }
    await registrarPage.goto(webUrl + '/work?type=tutoring');
    await assertWorkspace(registrarPage);
    await registrarPage
      .getByRole('button', { name: /^Arrange ?: Mila Harbor$/ })
      .click();
    const arranging = registrarPage.getByRole('dialog', {
      name: 'Tutoring for Mila Harbor',
    });
    const tutorChoice = arranging.getByRole('combobox', { name: /^Tutor/ });
    await tutorChoice.waitFor();
    await tutorChoice.selectOption({ index: 1 });
    await arranging
      .getByRole('textbox', { name: /earns per session/ })
      .fill('20');
    await registrarPage.screenshot({
      path: `${evidence}/registrar-tutoring-tutor-1440.png`,
    });
    await arranging.getByRole('button', { name: 'Assign tutor' }).click();
    const tutoringStart = arranging.getByLabel(/^Start of the next session/);
    await tutoringStart.waitFor();
    const sessionDay = new Date(Date.now() + 40 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await tutoringStart.fill(`${sessionDay}T21:00`);
    await arranging.getByRole('button', { name: 'Add session' }).click();
    await arranging.getByText('Planned', { exact: true }).waitFor();
    await arranging.getByText(/1 to plan/).waitFor();
    for (const width of [390, 1440]) {
      await inspect(registrarPage, 'registrar arranging tutoring', width);
      await registrarPage.screenshot({
        path: `${evidence}/registrar-tutoring-${width}.png`,
      });
    }
    await family.goto(webUrl + '/family');
    await assertWorkspace(family);
    const milaTutoring = familyMain.getByText(/2 of 2 sessions left · With/);
    if (!(await milaTutoring.isVisible()))
      await familyMain
        .getByRole('link', { name: /Mila Harbor/ })
        .first()
        .click();
    await milaTutoring.waitFor();
    for (const width of [390, 1440]) {
      await inspect(family, 'guardian child tutoring', width);
      await family.screenshot({
        path: `${evidence}/guardian-child-tutoring-${width}.png`,
        fullPage: true,
      });
    }
    execFileSync(
      'psql',
      [
        '-d',
        owner.toString(),
        '-v',
        'ON_ERROR_STOP=1',
        '-q',
        '-c',
        `UPDATE calendar_events SET starts_at=now()-interval '2 hours',ends_at=now()-interval '75 minutes'
         WHERE kind='tutoring' AND title='Fractions tutoring'`,
      ],
      { stdio: 'inherit' },
    );
    await teacherPage.goto(webUrl + '/work?type=tutoring-sessions');
    await assertWorkspace(teacherPage);
    await teacherPage
      .getByRole('button', { name: /^Mark as held ?: Mila Harbor$/ })
      .click();
    await teacherPage.waitForURL((url) =>
      url.pathname.startsWith('/calendar/appointments/'),
    );
    const markHeld = teacherPage.getByRole('button', {
      name: 'Mark as held',
      exact: true,
    });
    await markHeld.waitFor();
    for (const width of [390, 1440]) {
      await inspect(teacherPage, 'tutor session', width);
      await teacherPage.screenshot({
        path: `${evidence}/tutor-session-${width}.png`,
        fullPage: true,
      });
    }
    await markHeld.click();
    await teacherPage.getByText(/Your school confirms it next/).waitFor();
    await registrarPage.goto(webUrl + '/work?type=tutoring');
    await assertWorkspace(registrarPage);
    await registrarPage
      .getByRole('button', { name: /^Arrange ?: Mila Harbor$/ })
      .click();
    await arranging
      .getByRole('button', { name: /^Confirm it was held/ })
      .click();
    await arranging.getByText('The session is confirmed.').waitFor();
    await leaderPage.goto(
      webUrl + '/marketplace?section=publisher&view=listings',
    );
    await market.getByRole('button', { name: 'Sell tutoring' }).waitFor();
    await market
      .getByText('Fractions tutoring')
      .filter({ visible: true })
      .first()
      .waitFor();
    await snapshot('publisher-listings-tutoring');
    coverage.push({
      persona: 'registrar',
      destination: '/work?type=tutoring',
    });
    // A sponsor's award shows what is left to the learner's guardian.
    execFileSync('psql', [
      '-d',
      owner.toString(),
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-q',
      '-c',
      `WITH program AS (
         INSERT INTO funding_programs(id, sponsor_id, title, eligibility, state)
         VALUES (gen_random_uuid(), '${harborOrganization}', 'Harbor scholarships', '{}', 'active')
         RETURNING id
       ), version AS (
         INSERT INTO funding_program_versions(id, program_id, revision, eligibility_policy, terms, state, published_at)
         SELECT gen_random_uuid(), id, 1, '{}', '{}', 'published', now() FROM program
         RETURNING id, program_id
       ), award AS (
         INSERT INTO funding_awards(id, program_id, recipient_id, amount, currency, terms, valid_from, state, program_version_id)
         SELECT gen_random_uuid(), program_id, '${harborOrganization}', 100, 'USD', '{}', now(), 'active', id FROM version
         RETURNING id
       )
       INSERT INTO learner_benefits(id, person_id, award_id, unit, authorized_quantity, valid_from)
       SELECT gen_random_uuid(), p.id, award.id, 'session', 6, now()
       FROM award, persons p WHERE p.given_name = 'Mila' AND p.family_name = 'Harbor'`,
    ]);
    await family.goto(webUrl + '/me/settings/purchases');
    await familyMain
      .getByText(/^For Mila Harbor · 6 of 6 sessions left/)
      .waitFor();
    for (const width of [390, 1440]) {
      await inspect(family, 'guardian funding', width);
      await family.screenshot({
        path: `${evidence}/guardian-funding-${width}.png`,
        fullPage: true,
      });
    }
    await family.goto(webUrl + '/family');
    await assertWorkspace(family);
    const milaFunding = familyMain.getByText('6 of 6 sessions left', {
      exact: true,
    });
    if (!(await milaFunding.isVisible()))
      await familyMain
        .getByRole('link', { name: /Mila Harbor/ })
        .first()
        .click();
    await milaFunding.waitFor();
    coverage.push({
      persona: 'guardian',
      destination: '/me/settings/purchases',
      check: 'funding',
    });

    // A site leader asks for launch approval, a platform administrator
    // approves it until a day, then withdraws it, and the leader reads why.
    const approvalAddress = `${webUrl}/organizations/${harborOrganization}/sites/10000000-0000-4000-8000-000000002001/settings/approval`;
    await leaderPage.goto(approvalAddress);
    await assertWorkspace(leaderPage);
    await leaderPage.getByRole('button', { name: 'Ask for approval' }).click();
    await leaderPage.getByText('Waiting for review').waitFor();
    const approver = await openSchoolPage(
      'platform-administrator',
      '10000000-0000-4000-8000-000000000001',
    );
    await approver.goto(webUrl + '/platform/launch-approvals');
    await assertWorkspace(approver);
    // An earlier journey renamed the site.
    const approvalSite = execFileSync(
      'psql',
      [
        '-d',
        owner.toString(),
        '-X',
        '-A',
        '-t',
        '-c',
        "SELECT name FROM sites WHERE id = '10000000-0000-4000-8000-000000002001'",
      ],
      { encoding: 'utf8' },
    ).trim();
    const requested = approver.getByRole('group', {
      name: `Selected request: ${approvalSite}`,
    });
    await approver.getByRole('button', { name: approvalSite }).click();
    await requested.getByText(/^Recommended for this site/).waitFor();
    await requested.getByText('Approve', { exact: true }).click();
    await requested
      .getByLabel(/^Last day/)
      .fill(new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10));
    for (const width of [390, 1440]) {
      await inspect(approver, 'launch approval decision', width);
      await approver.screenshot({
        path: `${evidence}/launch-approval-decision-${width}.png`,
        fullPage: true,
      });
    }
    assert.equal(
      await requested.getByText('Documents', { exact: true }).count(),
      1,
      "the site's documents are shown once",
    );
    await requested.getByRole('button', { name: 'Approve site' }).click();
    await approver.getByText('Decision recorded.').waitFor();
    await leaderPage.reload();
    await leaderPage.getByText(/the approval ends soon/).waitFor();
    await approver.getByText('Approved', { exact: true }).first().click();
    await approver.getByRole('button', { name: approvalSite }).click();
    await requested
      .getByRole('textbox', { name: /^Reason/ })
      .fill('The fire inspection failed.');
    await inspect(approver, 'launch approval withdrawal', 1440);
    await approver.screenshot({
      path: `${evidence}/launch-approval-withdrawal-1440.png`,
      fullPage: true,
    });
    await requested.getByRole('button', { name: 'Withdraw approval' }).click();
    await approver.getByText('Approval withdrawn.').waitFor();
    await leaderPage.reload();
    await leaderPage.getByText('The fire inspection failed.').waitFor();
    await leaderPage.getByRole('button', { name: 'Ask again' }).waitFor();
    for (const width of [390, 1440]) {
      await inspect(leaderPage, 'launch approval withdrawn', width);
      await leaderPage.screenshot({
        path: `${evidence}/launch-approval-withdrawn-${width}.png`,
        fullPage: true,
      });
    }
    coverage.push(
      {
        persona: 'platform-administrator',
        destination: '/platform/launch-approvals',
      },
      {
        persona: 'site-leader',
        destination: '/organizations/:organizationId/sites/:siteId/settings',
        check: 'launch-approval',
      },
    );
    process.stdout.write('Launch approval browser journeys passed.\n');
    await leaderPage.goto(
      `${webUrl}/organizations/${harborOrganization}/purchasing`,
    );
    await leaderPage.waitForURL(
      (url) => url.pathname === '/marketplace' && !url.search,
    );
    await market
      .getByRole('link', { name: /Northstar geometry/ })
      .first()
      .click();
    await market
      .getByRole('button', { name: 'Get this course for free' })
      .click();
    await market.getByRole('button', { name: 'Confirm the request' }).click();
    await market.getByText('License requested.').waitFor();
    await leaderPage.goto(webUrl + '/marketplace');
    await market
      .getByRole('list', { name: 'Curriculum purchases' })
      .getByText('Northstar geometry')
      .waitFor();
    await market.getByRole('button', { name: 'Buy program places' }).click();
    await leaderPage
      .getByRole('dialog', { name: 'Buy program places' })
      .getByRole('combobox', { name: /^Program/ })
      .waitFor();
    await leaderPage.keyboard.press('Escape');
    await snapshot('marketplace-purchases');
    // Another organization's old address and a role without the authority
    // open nothing.
    const refusedPages = [
      [
        leaderPage,
        '/organizations/10000000-0000-4000-8000-000000000016/purchasing',
      ],
      [await openSchoolPage('teacher'), '/marketplace?section=publisher'],
    ];
    for (const [page, destination] of refusedPages) {
      await page.goto(webUrl + destination);
      await page
        .getByRole('heading', { name: 'Workspace unavailable', exact: true })
        .waitFor();
    }
    coverage.push(
      { persona: 'site-leader', destination: '/marketplace' },
      { persona: 'teacher', destination: '/marketplace', check: 'refused' },
    );
    visited.add('/marketplace');
    process.stdout.write('Marketplace browser journeys passed.\n');

    // The organization record holds its partners, communications, finance and
    // settings; the old pages open the section that has them.
    execFileSync('psql', [
      '-d',
      owner.toString(),
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-q',
      '-c',
      `WITH kind AS (
         INSERT INTO relationship_types(id, code, source_kind, target_kind)
         VALUES (gen_random_uuid(), 'affiliated_with', 'organization', 'organization')
         ON CONFLICT (code, source_kind, target_kind)
           DO UPDATE SET code = excluded.code
         RETURNING id
       )
       INSERT INTO relationships(id, source_id, target_id, type_id, state, proposed_by, valid_from)
       SELECT gen_random_uuid(), source.id, target.id, kind.id, 'proposed',
         '10000000-0000-4000-8000-000000001007', now()
       FROM kind, entity_refs source, entity_refs target
       WHERE source.kind = 'organization'
         AND source.organization_id = '10000000-0000-4000-8000-000000000018'
         AND target.kind = 'organization'
         AND target.organization_id = '${harborOrganization}'`,
    ]);
    const organizationUrl = `${webUrl}/organizations/${harborOrganization}`;
    await leaderPage.goto(organizationUrl);
    await market.getByText('Needs attention:').waitFor();
    assert.equal(
      await leaderPage
        .getByRole('link', { name: 'Site settings', exact: true })
        .first()
        .getAttribute('aria-current'),
      'page',
      'the organization record belongs to Site settings',
    );
    await snapshot('organization-overview');
    await market
      .getByRole('link', { name: '1 relationship to accept' })
      .click();
    await market
      .getByRole('heading', { name: 'Partners and networks', exact: true })
      .waitFor();
    await snapshot('organization-partners');
    await market
      .getByRole('button', { name: /^Accept/ })
      .filter({ visible: true })
      .first()
      .click();
    await leaderPage
      .getByRole('dialog')
      .getByRole('button', { name: 'Accept relationship', exact: true })
      .click();
    await market.getByText('Relationship accepted.').waitFor();
    for (const [old, section, view, heading] of [
      ['relationships', 'partners', null, 'Partners and networks'],
      ['campaigns', 'communications', 'campaigns', 'Campaigns'],
      ['surveys', 'communications', 'surveys', 'Responses'],
      ['alerts', 'communications', 'alerts', 'Urgent alerts'],
      ['billing', 'finance', null, 'Invoices'],
      ['funding', 'finance', 'funding', 'Funding'],
      ['settings', 'settings', null, 'Contact and time zone'],
      ['classification', 'settings', 'classification', 'Classification'],
      ['go-links', 'settings', 'go-links', 'Go Links'],
    ]) {
      await leaderPage.goto(`${organizationUrl}/${old}`);
      await leaderPage.waitForURL(
        (url) =>
          /^\/organizations\/[^/]+$/.test(url.pathname) &&
          url.searchParams.get('section') === section &&
          url.searchParams.get('view') === view,
      );
      await market
        .getByRole('heading', { name: heading, exact: true })
        .first()
        .waitFor();
      await snapshot(`organization-${old}`);
    }
    // An alert reaches a site without a typed ID.
    await leaderPage.goto(`${organizationUrl}/alerts`);
    await market
      .getByRole('button', { name: 'New urgent alert', exact: true })
      .click();
    const alertForm = leaderPage.getByRole('dialog', {
      name: 'New urgent alert',
    });
    await alertForm
      .getByRole('combobox', { name: /^Who receives it/ })
      .selectOption({ label: 'Whole organization' });
    await alertForm
      .getByRole('textbox', { name: /^Title/ })
      .fill('Harbor Hall closes at noon');
    await alertForm
      .getByRole('textbox', { name: /^Message/ })
      .fill('Please collect learners by noon.');
    await alertForm
      .getByRole('button', { name: 'Send alert', exact: true })
      .click();
    await alertForm.getByText('Alert sent.').waitFor();
    await leaderPage.keyboard.press('Escape');
    await market
      .getByRole('link', { name: 'Harbor Hall closes at noon' })
      .filter({ visible: true })
      .first()
      .waitFor();
    // A survey goes from its first question to collecting answers, each step
    // carrying the record the last one made.
    await market.getByRole('tab', { name: 'Surveys', exact: true }).click();
    await market
      .getByRole('button', { name: 'New survey', exact: true })
      .click();
    const surveyForm = leaderPage.getByRole('dialog', { name: 'New survey' });
    await surveyForm
      .getByRole('textbox', { name: /^Title/ })
      .fill('Family feedback');
    await surveyForm
      .getByRole('button', { name: 'Create survey', exact: true })
      .click();
    await surveyForm.getByText(/^Survey created\./).waitFor();
    await leaderPage.keyboard.press('Escape');
    for (const question of ['What went well?', 'What should change?']) {
      await market
        .getByRole('textbox', { name: /^Question/ })
        .first()
        .fill(question);
      await market
        .getByRole('button', { name: 'Add question', exact: true })
        .click();
      await market
        .getByRole('list', { name: 'Questions' })
        .getByText(question)
        .waitFor();
    }
    await snapshot('organization-survey-draft');
    await market
      .getByRole('checkbox', { name: /^The questions are final/ })
      .check();
    await market
      .getByRole('button', { name: 'Publish survey', exact: true })
      .click();
    await market
      .getByRole('button', { name: 'Set up collecting', exact: true })
      .waitFor();
    // A new tag is offered from the organization's catalog after a reload.
    await leaderPage.goto(`${organizationUrl}/classification`);
    await market.getByRole('button', { name: 'New tag', exact: true }).click();
    const tagForm = leaderPage.getByRole('dialog', { name: 'New tag' });
    await tagForm.getByRole('textbox', { name: /^Name/ }).fill('Pilot sites');
    await tagForm
      .getByRole('button', { name: 'Create tag', exact: true })
      .click();
    await tagForm.getByText('Tag created.').waitFor();
    await leaderPage.reload();
    await market
      .getByRole('button', { name: 'Show one tag', exact: true })
      .click();
    const tagFilter = leaderPage.getByRole('dialog', { name: 'Show one tag' });
    await tagFilter
      .getByRole('combobox', { name: /^Tag/ })
      .selectOption({ label: 'Pilot sites' });
    await tagFilter
      .getByRole('button', { name: 'Show records', exact: true })
      .click();
    await leaderPage.keyboard.press('Escape');
    await market.getByText('No records found').waitFor();
    // A dropped connection while a page opens keeps the saved sign-in.
    const sessionRead = '**/api/v1/auth/sessions/current';
    await leaderPage.route(sessionRead, (route) => route.abort());
    await leaderPage.reload();
    await leaderPage
      .getByRole('heading', { name: 'We could not open your workspace' })
      .waitFor();
    await leaderPage.unroute(sessionRead);
    await leaderPage
      .getByRole('button', { name: 'Try again', exact: true })
      .click();
    await assertWorkspace(leaderPage);
    await programSettingsJourney({
      webUrl,
      evidence,
      deploymentId: '1000000b-0000-4000-8000-000000000005',
      family,
      openChild,
      registrarPage,
      leaderPage,
      inspect,
    });
    process.stdout.write('Program settings browser journeys passed.\n');
    // Someone asked for a reference has no session.
    const visitorContext = await browser.newContext();
    schoolContexts.push(visitorContext);
    await admissionQuestionsJourney({
      webUrl,
      evidence,
      likeDeploymentId: '1000000b-0000-4000-8000-000000000005',
      personId: '10000011-0000-4000-8000-000000000020',
      family,
      registrarPage,
      visitorPage: await visitorContext.newPage(),
      sql: (statement) =>
        execFileSync(
          'psql',
          [
            '-d',
            owner.toString(),
            '-X',
            '-qAt',
            '-v',
            'ON_ERROR_STOP=1',
            '-c',
            statement,
          ],
          { encoding: 'utf8' },
        ).trim(),
      inspect,
    });
    process.stdout.write('Admission questions browser journey passed.\n');
    // A teacher has no authority over the organization, so an old address
    // opens none of its sections.
    const teacherRecord = await openSchoolPage('teacher');
    await teacherRecord.goto(`${organizationUrl}/billing`);
    await teacherRecord.waitForURL(
      (url) => url.searchParams.get('section') === 'finance',
    );
    await teacherRecord
      .getByText(/The resource was not found/)
      .first()
      .waitFor();
    for (const name of ['Communications', 'Finance'])
      assert.equal(
        await teacherRecord.getByRole('tab', { name, exact: true }).count(),
        0,
        `${name} is closed to a teacher`,
      );
    coverage.push(
      { persona: 'site-leader', destination: '/organizations/:organizationId' },
      {
        persona: 'teacher',
        destination: '/organizations/:organizationId',
        check: 'refused',
      },
    );
    visited.add('/organizations/:organizationId');
    process.stdout.write('Organization record browser journeys passed.\n');

    await runGradebookJourney({
      database: owner.toString(),
      webUrl,
      evidence,
      openPage: openSchoolPage,
      assertWorkspace,
      inspect,
      coverage,
      visited,
    });
    await runGraduationJourney({
      database: owner.toString(),
      webUrl,
      evidence,
      openPage: openSchoolPage,
      assertWorkspace,
      inspect,
      coverage,
      visited,
    });
    await runCredentialJourney({
      browser,
      database: owner.toString(),
      webUrl,
      evidence,
      openPage: openSchoolPage,
      assertWorkspace,
      inspect,
      coverage,
      visited,
    });
    await runProgramPathwayJourney({
      database: owner.toString(),
      webUrl,
      evidence,
      openPage: openSchoolPage,
      assertWorkspace,
      inspect,
      coverage,
      visited,
    });
    await runLocationJourney({
      database: owner.toString(),
      webUrl,
      evidence,
      openPage: openSchoolPage,
      assertWorkspace,
      inspect,
      coverage,
      visited,
    });
    await runJoinAndShareJourney({
      database: owner.toString(),
      webUrl,
      evidence,
      openPage: openSchoolPage,
      openSession: schoolSession,
      assertWorkspace,
      inspect,
      coverage,
      visited,
    });
    await runMinorAccountsJourney({
      browser,
      apiUrl,
      webUrl,
      startApi: startEmailApi,
      evidence,
      inspect,
      visited,
    });
    // Assign an existing, operationally placed teacher to the real class
    // previously used for enrollment. Keep the staff mutation last so other
    // school journeys still start with their established assignments.
    const staffingRegistrar = await schoolSession('registrar');
    const staffingPage = await openSchoolPage('registrar');
    const staffId = syntheticNativePersonas.find(
      ({ key }) => key === 'teacher',
    )?.personId;
    const outsideId = syntheticNativePersonas.find(
      ({ key }) => key === 'learner-open-fields',
    )?.personId;
    assert.ok(staffId && outsideId);
    const staffClass = '10000010-0000-4000-8000-000000000008';
    const staffRecordPath = `/organizations/${harborOrganization}/people/${staffId}`;
    const staffRead = () =>
      staffingRegistrar.client.GET(
        '/api/v1/organizations/{organizationId}/people/{personId}',
        {
          headers: staffingRegistrar.headers,
          params: {
            path: { organizationId: harborOrganization, personId: staffId },
          },
        },
      );
    const beforeStaffing = accepted(await staffRead());
    assert.ok(
      !beforeStaffing.classStaff.some((item) => item.classId === staffClass),
    );
    const staffName = `${beforeStaffing.givenName} ${beforeStaffing.familyName}`;
    const outsideRead = staffingPage.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname.endsWith(`/people/${outsideId}`),
    );
    await staffingPage.goto(
      webUrl + `/classes/${staffClass}?staffPersonId=${outsideId}#assign-staff`,
    );
    assert.ok([403, 404].includes((await outsideRead).status()));
    await staffingPage
      .getByText(
        'The selected staff member could not be opened in this workspace. Choose a person by name.',
        { exact: true },
      )
      .waitFor();
    const staffingForm = staffingPage.locator('form').filter({
      has: staffingPage.getByRole('button', {
        name: 'Assign staff',
        exact: true,
      }),
    });
    const staffChoice = staffingForm.getByRole('combobox', {
      name: /^Staff member/,
    });
    assert.equal(await staffChoice.inputValue(), '');

    await staffingPage.goto(webUrl + staffRecordPath + '?section=teaching');
    await assertWorkspace(staffingPage);
    const handoffForm = staffingPage.locator('form').filter({
      has: staffingPage.getByRole('button', {
        name: 'Continue to class staffing',
      }),
    });
    await handoffForm
      .getByRole('combobox', { name: /^Class/ })
      .fill('Young makers lab');
    await staffingPage
      .getByRole('option', { name: /^Young makers lab/ })
      .click();
    const handoffRead = staffingPage.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname.endsWith(`/people/${staffId}`),
    );
    await handoffForm
      .getByRole('button', { name: 'Continue to class staffing' })
      .click();
    await staffingPage.waitForURL(
      (url) =>
        appPath(url) === `/classes/${staffClass}` &&
        recordId(url.searchParams.get('staffPersonId') ?? '') === staffId,
    );
    assert.equal((await handoffRead).status(), 200);
    await staffChoice.waitFor();
    assert.equal(await staffChoice.inputValue(), staffName);
    await staffingPage.reload();
    await staffChoice.waitFor();
    assert.equal(await staffChoice.inputValue(), staffName);
    // The existing program placement began before this real assignment.
    const from = new Date(Date.now() - 60_000).toISOString().slice(0, 16);
    await staffingForm.getByLabel(/^Valid from/).fill(from);
    const assignmentAccepted = staffingPage.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith(
          `/classes/${staffClass}/staff-assignments`,
        ),
    );
    await staffingForm
      .getByRole('button', { name: 'Assign staff', exact: true })
      .click();
    const assignmentResponse = await assignmentAccepted;
    assert.equal(
      assignmentResponse.status(),
      200,
      await assignmentResponse.text(),
    );
    const receipt = await assignmentResponse.json();
    await staffingForm.getByText('Staff assigned.', { exact: true }).waitFor();
    const persisted = accepted(await staffRead());
    assert.ok(
      persisted.classStaff.some(
        (item) =>
          item.assignmentId === receipt.assignmentId &&
          item.classId === staffClass &&
          item.role === 'teacher',
      ),
    );
    await staffingForm
      .getByRole('link', { name: 'View staff member’s teaching record' })
      .click();
    await staffingPage.waitForURL(
      (url) =>
        appPath(url) === staffRecordPath &&
        url.searchParams.get('section') === 'teaching',
    );
    await staffingPage
      .getByRole('link', { name: 'Young makers lab', exact: true })
      .waitFor();
    await staffingPage.reload();
    await staffingPage
      .getByRole('link', { name: 'Young makers lab', exact: true })
      .waitFor();
    // The existing teacher is both a teacher and facilitator of one Class.
    // Header workload must agree with the canonical distinct teaching-load
    // read instead of counting each role assignment as a separate Class.
    assert.ok(
      new Set(persisted.classStaff.map((item) => item.classId)).size <
        persisted.classStaff.length,
    );
    const currentLoad = accepted(
      await staffingRegistrar.client.GET(
        '/api/v1/organizations/{organizationId}/people/{personId}/details',
        {
          headers: staffingRegistrar.headers,
          params: {
            path: { organizationId: harborOrganization, personId: staffId },
          },
        },
      ),
    ).teachingLoad;
    await staffingPage
      .locator('[data-metric-emphasis]')
      .filter({ hasText: 'Current classes taught' })
      .getByText(String(currentLoad.length), { exact: true })
      .waitFor();
    coverage.push({
      persona: 'registrar',
      destination: '/classes/:classId?staffPersonId=...',
      check:
        'person-to-class-staffing-refused-foreign-reload-assign-and-readback',
    });
    process.stdout.write(
      'Teacher 360 class staffing browser journey passed.\n',
    );
  } finally {
    for (const context of schoolContexts) await context.close();
  }
  assert.ok(visited.size > 0, 'No authorized navigation destinations tested.');
  const inaccessible = accessibility.filter(({ impact }) =>
    blockingImpacts.includes(impact),
  );
  assert.equal(
    inaccessible.length,
    0,
    'Accessibility problems:\n' + describeFindings(inaccessible),
  );
  process.stdout.write(
    `Browser regression passed: ${syntheticNativePersonas.length} personas, ${visited.size} distinct destinations, ${coverage.length} persona-route checks.\n`,
  );
} finally {
  writeFileSync(
    evidence + '/coverage.json',
    JSON.stringify(
      {
        expectedPersonas: syntheticNativePersonas.length,
        coverage,
        adaptations,
        accessibility,
      },
      null,
      2,
    ),
  );
  await browser?.close();
  for (const child of children.reverse()) {
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'exit');
      child.kill('SIGTERM');
      await stopped;
    }
  }
}
