import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const harborSite = '10000000-0000-4000-8000-000000002001';

/**
 * A learner chooses a home church or community in account settings, and the
 * organization's report counts one more member there, by number and not name.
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
}
