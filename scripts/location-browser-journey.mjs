import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';

const harborSite = '10000000-0000-4000-8000-000000002001';

/**
 * A learner chooses a home church or community in account settings, and the
 * organization's report counts one more member there, by number and not name.
 * Then the organization finds someone whose only class ended last summer.
 */
export async function runLocationJourney({
  database,
  webUrl,
  openPage,
  assertWorkspace,
  inspect,
  visited,
  evidence,
}) {
  // An earlier journey may have renamed the site.
  const siteName = execFileSync(
    'psql',
    [database, '-XAtc', `SELECT name FROM sites WHERE id='${harborSite}'`],
    { encoding: 'utf8' },
  ).trim();
  const visit = async (page, path) => {
    await page.goto(webUrl + path);
    await assertWorkspace(page);
  };
  const capture = async (page, persona, name) => {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await inspect(page, `${persona} ${name}`, width);
      await page.screenshot({
        path: `${evidence}/${name}-${width}.png`,
        fullPage: true,
      });
    }
    visited.add(name);
  };
  const members = async (page) => {
    await visit(page, '/reports/participation-by-location');
    // The report opens on this year; the sample learners joined in 2026.
    for (let year = new Date().getUTCFullYear(); year > 2026; year -= 1)
      await page
        .getByRole('main')
        .getByRole('button', { name: String(year - 1), exact: true })
        .click();
    await page.getByRole('main').getByText('2026', { exact: true }).waitFor();
    const hall = page
      .getByRole('main')
      .getByRole('heading', { name: siteName, exact: true })
      .locator('xpath=following-sibling::p[1]');
    const line = await hall.innerText();
    const count = /Members taking part anywhere: (\d+)/.exec(line)?.[1];
    assert.ok(count, line);
    return Number(count);
  };

  const manager = await openPage('platform-administrator');

  const before = await members(manager);

  const learner = await openPage('learner-harbor');
  await visit(learner, '/me/settings/sites');
  const home = learner.locator('section').filter({
    has: learner.getByRole('heading', { name: 'Home church or community' }),
  });
  await home.getByText('You: None chosen').waitFor();
  const choice = home.getByRole('combobox', { name: /^Church or community/ });
  await choice.click();
  await choice.pressSequentially(siteName);
  await learner
    .getByRole('listbox')
    .getByRole('option', { name: siteName })
    .click();
  await home.getByRole('button', { name: 'Save home' }).click();
  await home.getByText(`You: ${siteName}`).waitFor();
  await capture(learner, 'learner-harbor', 'home-church');

  assert.equal(await members(manager), before + 1);
  assert.equal(
    await manager.getByRole('main').getByText(/Ada/).count(),
    0,
    'the report names nobody',
  );
  await capture(manager, 'platform-administrator', 'participation-by-location');
  await learner
    .getByRole('button', { name: `Remove ${siteName} for yourself` })
    .click();
  await home.getByText('You: None chosen').waitFor();

  execFileSync('psql', [
    ...[database, '-qX', '-v', 'ON_ERROR_STOP=1', '-f'],
    fileURLToPath(
      new URL(
        '../packages/database/schema/fixtures/former_learner_browser.sql',
        import.meta.url,
      ),
    ),
  ]);
  const people = manager.getByRole('main');
  await visit(manager, '/people');
  await people.getByRole('searchbox', { name: 'Search' }).fill('Billy');
  await people.getByText('Billy Summers').first().waitFor();
  await visit(
    manager,
    '/people?view=organization:10000000-0000-4000-8000-000000000013&name=Billy',
  );
  await people.getByRole('button', { name: 'Search former learners' }).click();
  await people.getByText('Billy Summers').first().waitFor();
  await capture(manager, 'platform-administrator', 'former-learner');
  await visit(
    manager,
    '/organizations/10000000-0000-4000-8000-000000000013/people/1000000e-0000-4000-8000-0000000000b1?section=learning',
  );
  const classes = manager.getByRole('list', {
    name: 'Class placements for Billy Summers',
  });
  await classes.getByText('Robotics 1').first().waitFor();
  await classes.getByText(/Jun 15, 2026 to Aug 1, 2026/).waitFor();
  await classes.getByText('Completed').waitFor();
}
