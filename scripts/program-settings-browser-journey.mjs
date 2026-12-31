import assert from 'node:assert/strict';

/**
 * A guardian asks a school to correct a record and the registrar answers. A
 * leader sets a program's sites and seats by grade, and invites families from
 * a pasted list.
 */
export async function programSettingsJourney({
  webUrl,
  evidence,
  deploymentId,
  family,
  openChild,
  registrarPage,
  leaderPage,
  inspect,
}) {
  const capture = async (page, name) => {
    for (const width of [390, 1440]) {
      await inspect(page, name, width);
      await page.screenshot({
        path: `${evidence}/${name}-${width}.png`,
        fullPage: true,
      });
    }
  };

  await openChild('/family?section=corrections', 'corrections', 'Mila Harbor');
  const familyMain = family.getByRole('main');
  await familyMain
    .getByRole('combobox', { name: /^What is wrong/ })
    .selectOption({ label: 'Name' });
  await familyMain
    .getByRole('textbox', { name: /^What should it say/ })
    .fill('Browser: it is spelled Harbour.');
  await familyMain
    .getByRole('button', { name: 'Ask for a correction' })
    .click();
  await familyMain.getByText('Browser: it is spelled Harbour.').waitFor();
  await capture(family, 'guardian-record-correction');

  await registrarPage.goto(webUrl + '/registrar');
  const registrarMain = registrarPage.getByRole('main');
  await registrarMain.getByText('Browser: it is spelled Harbour.').waitFor();
  await registrarMain
    .getByRole('button', { name: /^Answer .* about Name$/ })
    .click();
  await registrarMain
    .getByRole('combobox', { name: /^Answer about Name/ })
    .selectOption({ label: 'It stays as it is' });
  await registrarMain
    .getByRole('textbox', { name: /^What to tell them/ })
    .fill('Browser: the birth certificate says Harbor.');
  await capture(registrarPage, 'registrar-record-correction');
  await registrarMain.getByRole('button', { name: 'Send answer' }).click();
  await registrarMain
    .getByText('Browser: the birth certificate says Harbor.')
    .first()
    .waitFor();

  const leaderMain = leaderPage.getByRole('main');
  await leaderPage.goto(`${webUrl}/deployments/${deploymentId}`);
  await leaderMain.getByRole('tab', { name: 'Sites', exact: true }).click();
  await leaderMain.getByRole('checkbox').first().waitFor();
  assert.ok(
    (await leaderMain.getByRole('checkbox', { checked: true }).count()) > 0,
    'the program shows where it runs',
  );
  await capture(leaderPage, 'program-sites');
  await leaderMain.getByRole('button', { name: 'Save sites' }).click();
  await leaderMain.getByText('Sites saved.').waitFor();
  // The leader of the program's only site also manages its seats.
  await leaderMain.getByRole('tab', { name: 'Seats by grade' }).click();
  await leaderMain
    .getByRole('textbox', { name: /^Grades and seats/ })
    .waitFor();

  await registrarPage.goto(`${webUrl}/deployments/${deploymentId}`);
  await registrarMain.getByRole('tab', { name: 'Seats by grade' }).click();
  await registrarMain
    .getByRole('textbox', { name: /^Grades and seats/ })
    .fill('Grade 4, 20\nGrade 5, 18');
  await registrarMain.getByRole('button', { name: /^Save/ }).click();
  await registrarMain.getByText('0 of 20 seats offered or accepted').waitFor();
  await capture(registrarPage, 'program-seats-by-grade');

  await leaderPage.goto(webUrl + '/people');
  await leaderPage
    .getByRole('button', { name: 'Invite families', exact: true })
    .click();
  const drawer = leaderPage.getByRole('dialog', { name: 'Invite families' });
  const list = drawer.getByRole('textbox', { name: /^Parents and guardians/ });
  await list.fill('Grace, browser-grace@example.test');
  await drawer
    .getByRole('button', { name: 'Invite families', exact: true })
    .click();
  await drawer.getByText(/as first name, last name, email/).waitFor();
  await list.fill(
    'Grace\tBrowser\tbrowser-grace@example.test\nAlan\tBrowser\tbrowser-alan@example.test',
  );
  await drawer
    .getByRole('button', { name: 'Invite families', exact: true })
    .click();
  await drawer.getByRole('button', { name: 'Copy all messages' }).waitFor();
  assert.equal(
    await drawer
      .getByRole('button', { name: 'Copy message', exact: true })
      .count(),
    2,
    'each family has its own message',
  );
  await leaderPage.screenshot({ path: `${evidence}/invite-families.png` });
  await drawer.getByRole('button', { name: 'Done', exact: true }).click();
  await drawer.waitFor({ state: 'hidden' });
}
