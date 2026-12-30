import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { URL } from 'node:url';

const classPath = '/register/1000000b-0000-4000-8000-000000000007';

function yearsAgo(years) {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date;
}

/**
 * A child under 13 asks a parent and a teenager signs up naming the same
 * parent. The parent creates an account, approves both, gives the child a
 * username and password, and approves the program the teenager asks to join.
 */
export async function runMinorAccountsJourney({
  browser,
  apiUrl,
  webUrl,
  startApi,
  inspect,
  visited,
  evidence,
}) {
  const outbox = `${evidence}/minor-accounts-outbox.jsonl`;
  rmSync(outbox, { force: true });
  const emailApiUrl = await startApi({
    BECOMUNA_SYNTHETIC_OUTBOX: outbox,
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 'synthetic',
    AUTH_EMAIL_FROM: 'access@example.test',
    AUTH_EMAIL_CODE_SECRET: 'browser-regression-email-codes-0123456789',
  });
  /** The newest message to an address whose text matches. */
  const received = async (to, pattern) => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const messages = existsSync(outbox)
        ? readFileSync(outbox, 'utf8').trim().split('\n').map(JSON.parse)
        : [];
      const match = messages
        .filter((message) => [message.to].flat().includes(to))
        .map((message) => pattern.exec(message.text))
        .findLast(Boolean);
      if (match) return match;
      await delay(100);
    }
    throw new Error(`No email to ${to} matched ${String(pattern)}.`);
  };

  const contexts = [];
  const open = async (path) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    contexts.push(context);

    // The same API and database, with an email provider.
    await context.route(`${apiUrl}/**`, async (route) => {
      const url = route.request().url().replace(apiUrl, emailApiUrl);
      await route.fulfill({ response: await route.fetch({ url }) });
    });
    const page = await context.newPage();
    await page.goto(webUrl + path);
    return page;
  };
  const capture = async (page, name) => {
    for (const width of [390, 1440]) {
      await inspect(page, name, width);
      await page.screenshot({
        path: `${evidence}/${name.replaceAll(' ', '-')}-${width}.png`,
        fullPage: true,
      });
    }
    visited.add(name);
  };
  const press = (page, name) =>
    page.getByRole('button', { name, exact: true }).click();
  const giveBirthday = async (page, date) => {
    await page.getByLabel(/^Birth date/).fill(date.toISOString().slice(0, 10));
    await press(page, 'Continue');
  };
  const password = 'Browser-Access-2026!';
  const confirmEmail = async (page, email) => {
    const [code] = await received(email, /\b[0-9]{8}\b/);
    await page.getByLabel(/code/i).first().fill(code);
    await page.getByLabel(/^Choose a password/).fill(password);
    await page.getByLabel(/^Confirm password/).fill(password);
    await press(page, 'Create account');
  };

  try {
    const child = await open('/start');
    await capture(child, 'sign-up birthday');
    // Nothing on the first step says what a birthday changes.
    assert.doesNotMatch(
      await child.getByRole('main').innerText(),
      /\b1[238]\b|parent|years old/i,
    );
    await giveBirthday(child, yearsAgo(9));
    await child.getByLabel(/^First name/).fill('Mila');
    await child.getByLabel(/guardian's email/).fill('rosa.parent@example.test');
    await capture(child, 'ask a parent');
    await press(child, 'Ask my parent');
    await child.getByText(/^We asked them/).waitFor();
    // Coming back does not offer a different birthday.
    await child.reload();
    await child.getByLabel(/guardian's email/).waitFor();
    await received('rosa.parent@example.test', /Mila/);

    const teen = await open('/start');
    await giveBirthday(teen, yearsAgo(15));
    await teen.getByLabel(/^First name/).fill('Teo');
    await teen.getByLabel(/^Last name/).fill('Ortiz');
    await teen.getByLabel(/^Email/).fill('teo.teen@example.test');
    await teen.getByLabel(/guardian's email/).fill('rosa.typo@example.test');
    await capture(teen, 'teen sign-up');
    await press(teen, 'Email me a code');
    await confirmEmail(teen, 'teo.teen@example.test');
    await teen.getByRole('button', { name: /Account menu for / }).waitFor();

    // The teenager opens a class and asks before registering.
    const register = teen.getByRole('button', {
      name: 'Register now',
      exact: true,
    });
    await teen.goto(webUrl + classPath);
    await press(teen, 'Ask my parent or guardian');
    await teen.getByText(/^Your request is waiting/).waitFor();
    assert.equal(
      await register.isEnabled({ timeout: 1000 }).catch(() => false),
      false,
    );
    // Someone at the address the teenager mistyped says they are the parent.
    const request = (page, name) =>
      page.locator('section').filter({
        has: page.getByRole('heading', { name: new RegExp(`^${name} named`) }),
      });
    const stranger = await open('/start/family');
    await giveBirthday(stranger, yearsAgo(40));
    await stranger.getByLabel(/^First name/).fill('Sam');
    await stranger.getByLabel(/^Last name/).fill('Stranger');
    await stranger.getByLabel(/^Email/).fill('rosa.typo@example.test');
    await press(stranger, 'Email me a code');
    await confirmEmail(stranger, 'rosa.typo@example.test');
    await request(stranger, 'Teo')
      .getByLabel(/relationship/)
      .selectOption('parent');
    await press(request(stranger, 'Teo'), 'Approve Teo');
    await request(stranger, 'Teo').waitFor({ state: 'detached' });

    // The teenager sees who it is in their settings and removes them.
    await teen.goto(webUrl + '/me/settings/profile');
    await teen
      .getByRole('button', { name: 'Remove Sam Stranger', exact: true })
      .waitFor();
    await capture(teen, 'teen wrong parent');
    await press(teen, 'Remove Sam Stranger');
    await press(teen.getByRole('dialog'), 'Remove');
    await teen.getByText(/^Nobody at rosa\.typo@example\.test/).waitFor();

    // Back at the class, the teenager asks the real parent.
    await teen.goto(webUrl + classPath);
    await teen.getByLabel(/^Correct email/).fill('rosa.parent@example.test');
    await capture(teen, 'teen program approval');
    await press(teen, 'Send to this email');
    await teen.getByText(/^We emailed rosa\.parent@example\.test/).waitFor();
    await received('rosa.parent@example.test', /Teo/);

    const parent = await open('/start/family');
    await giveBirthday(parent, yearsAgo(40));
    await parent.getByLabel(/^First name/).fill('Rosa');
    await parent.getByLabel(/^Last name/).fill('Ortiz');
    await parent.getByLabel(/^Email/).fill('rosa.parent@example.test');
    await press(parent, 'Email me a code');
    await confirmEmail(parent, 'rosa.parent@example.test');
    await request(parent, 'Mila').waitFor();
    await capture(parent, 'parent account requests');
    await request(parent, 'Mila')
      .getByLabel(/last name/)
      .fill('Ortiz');
    await request(parent, 'Mila')
      .getByLabel(/relationship/)
      .selectOption('parent');
    await press(request(parent, 'Mila'), 'Approve Mila');
    await request(parent, 'Mila').waitFor({ state: 'detached' });
    await parent.goto(webUrl + '/family');
    await request(parent, 'Teo')
      .getByLabel(/relationship/)
      .selectOption('parent');
    await press(request(parent, 'Teo'), 'Approve Teo');
    await request(parent, 'Teo').waitFor({ state: 'detached' });

    const signIn = parent.locator('section').filter({
      has: parent.getByRole('heading', { name: 'Mila’s sign-in' }),
    });
    await signIn.getByLabel(/^Username/).fill('mila.stars');
    await signIn.getByLabel(/^Password/).fill(password);
    await press(signIn, 'Set up sign-in');
    await signIn.getByText(/They sign in as mila\.stars/).waitFor();
    await parent.getByRole('button', { name: /^Approve .+ for Teo$/ }).click();
    await parent.getByText('Approved', { exact: true }).waitFor();
    await capture(parent, 'parent child sign-ins');

    // The child signs in with the username, and the teenager applies.
    await child.goto(webUrl + '/');
    await child.getByLabel(/^Email or username/).fill('mila.stars');
    await child.getByLabel(/^Password/).fill(password);
    await press(child, 'Sign in');
    await child.getByRole('button', { name: /Account menu for / }).waitFor();
    await capture(child, 'child home');
    await teen.reload();
    await teen.getByText(/approved this program/).waitFor();
    const enrolled = teen.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/v1/class-enrollments',
    );
    await register.click();
    assert.equal((await enrolled).status(), 200);
    await teen.getByText(/^Active enrollment confirmed/).waitFor();
  } catch (error) {
    for (const [index, context] of contexts.entries())
      for (const page of context.pages())
        await page.screenshot({
          path: `${evidence}/minor-accounts-failed-${index}.png`,
          fullPage: true,
        });
    throw error;
  } finally {
    for (const context of contexts) {
      await context.unrouteAll({ behavior: 'ignoreErrors' });
      await context.close();
    }
  }
}
