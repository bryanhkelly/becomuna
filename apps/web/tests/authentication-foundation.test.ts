import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const app = readFileSync(new URL('src/app.tsx', root), 'utf8');
const routes = readFileSync(new URL('src/workspace-routes.tsx', root), 'utf8');
const session = readFileSync(new URL('src/lib/session.tsx', root), 'utf8');
const pages = readdirSync(new URL('src/pages', root), { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.tsx'))
  .map((entry) => ({
    name: entry.name,
    source: readFileSync(new URL(`src/pages/${entry.name}`, root), 'utf8'),
  }));

void test('the app shell uses the common authentication component', () => {
  assert.match(app, /useAuthentication, useSession/);
  assert.ok(app.includes('signIn(email, accessCode)'));
  assert.ok(
    app.includes('acceptInvitation(email, invitationCode, accessCode)'),
  );
  assert.ok(app.includes('operations.length'));
  assert.ok(app.includes('selectOperation(id)'));
  assert.doesNotMatch(app, /lib\/oidc|beginOidcSignIn|oidcAvailable/);
});

void test('the downstream authentication contract hides provider credentials', () => {
  const standardContract = session.slice(
    session.indexOf('interface AuthenticationValue'),
    session.indexOf('interface ExternalAuthenticationValue'),
  );
  assert.match(standardContract, /signIn:/);
  assert.match(standardContract, /acceptInvitation:/);
  assert.doesNotMatch(
    standardContract,
    /idToken|providerCredential|completeExternalSignIn|native\/sessions/,
  );
  assert.match(app, /path="\/auth\/callback" element={<AuthCallbackPage \/>}/);
  assert.doesNotMatch(app, /beginOidcSignIn|finishOidcSignIn|lib\/oidc/);
});

void test('application pages do not acquire external identity credentials', () => {
  for (const page of pages.filter(
    (entry) => entry.name !== 'auth-callback-page.tsx',
  )) {
    assert.doesNotMatch(
      page.source,
      /lib\/oidc|beginOidcSignIn|finishOidcSignIn|providerCredential|idToken/,
      `${page.name} acquired provider credentials outside APP-00`,
    );
  }
});

void test('a signed-in actor can accept a pre-issued role without an institutional workspace', () => {
  const page = routes.slice(
    routes.indexOf('function RoleInvitationPage()'),
    routes.indexOf('export function RoleWorkspaceRoute('),
  );
  assert.match(page, /isPersonalContext\(session\)/);
  assert.ok(
    page.includes('/api/v1/role-assignments/{assignmentId}/acceptance'),
  );
  assert.ok(page.includes('await reload()'));
  assert.ok(routes.includes("path: '/me/role-invitation'"));
  assert.doesNotMatch(page, /roleCode|platform_operator|identity-bindings/);
});

void test('personal profile and settings are reachable from the account shell', () => {
  assert.match(app, /<ProductAccountMenu/);
  assert.match(app, /profile: '\/me\/professional-profile'/);
  assert.match(app, /settings: '\/me\/settings'/);
  assert.ok(routes.includes("path: '/me/settings'"));
  const settings = pages.find(
    (page) => page.name === 'account-settings-page.tsx',
  );
  assert.ok(settings);
  assert.match(settings.source, /isPersonalContext\(session\)/);
  const choices = readFileSync(
    new URL('src/components/account-channel-choices.tsx', root),
    'utf8',
  );
  assert.ok(choices.includes("client.GET('/api/v1/me/channel-choices'"));
  const preferences = readFileSync(
    new URL('src/components/notification-preferences.tsx', root),
    'utf8',
  );
  assert.ok(preferences.includes("client.GET('/api/v1/me/channel-choices'"));
  assert.ok(preferences.includes("client.PUT('/api/v1/me/channel-choices'"));
  assert.ok(preferences.includes('existing?.id ?? idempotencyKey'));
  assert.ok(preferences.includes('refresh: [saved.refetch]'));
  assert.doesNotMatch(preferences + choices, /crypto\.randomUUID/);
});
