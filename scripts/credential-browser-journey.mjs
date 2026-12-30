import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const ada = '10000000-0000-4000-8000-000000001001';
const classId = '1000000f-0000-4000-8000-000000000001';
const title = 'Foundations of listening';

/**
 * A teacher writes an award that says what it shows and how long it lasts, the
 * registrar approves and issues it, and Ada holds a certificate anyone can
 * check. She decides that it names her, or her guardian does while she is a
 * minor. Once the registrar withdraws
 * it, the same link says so and drops the name.
 */
export async function runCredentialJourney({
  browser,
  database,
  webUrl,
  evidence,
  openPage,
  assertWorkspace,
  inspect,
  coverage,
  visited,
}) {
  const psql = (...args) =>
    execFileSync(
      'psql',
      ['-d', database, '-v', 'ON_ERROR_STOP=1', '-X', '-q', ...args],
      { stdio: 'inherit' },
    );
  psql(
    '-f',
    fileURLToPath(
      new URL(
        '../packages/database/schema/fixtures/credential_browser.sql',
        import.meta.url,
      ),
    ),
  );
  const bornOn = (day) =>
    psql(
      '-c',
      `UPDATE person_operation_profiles SET birth_date='${day}' WHERE person_id='${ada}'`,
    );
  const visit = async (page, destination) => {
    await page.goto(webUrl + destination);
    await assertWorkspace(page);
  };
  const capture = async (page, persona, name) => {
    for (const width of [390, 1440]) {
      await inspect(page, `${persona} ${name}`, width);
      await page.screenshot({
        path: `${evidence}/${name}-${width}.png`,
        fullPage: true,
      });
    }
  };
  const administration = `/classes/${classId}/credentials`;

  const teacher = await openPage('teacher');
  await visit(teacher, administration);
  const draft = teacher.getByRole('form', { name: 'Create credential draft' });
  await draft.getByLabel(/^Credential title/).fill(title);
  await draft
    .getByLabel(/^Credential type/)
    .selectOption({ label: 'Certificate of completion' });
  await draft
    .getByLabel(/^What it shows/)
    .fill('Listens with attention and without judgement.');
  await draft
    .getByLabel(/^How it is earned/)
    .fill('Finished every session and a practice conversation.');
  await draft.getByLabel(/^Skills/).fill('Listening, Conversation');
  await draft
    .getByLabel(/^When awards end/)
    .selectOption({ label: 'Some months after issue' });
  await draft.getByRole('button', { name: 'Create draft' }).click();
  await draft.getByText('Enter 1 to 120 whole months.').first().waitFor();
  await draft.getByLabel(/^Months it lasts/).fill('24');
  await draft.getByLabel(/^Signed by/).fill('Miriam Cole');
  await draft.getByLabel(/^Signatory's title/).fill('Director of learning');
  await capture(teacher, 'teacher', 'credential-draft');
  await draft.getByRole('button', { name: 'Create draft' }).click();
  await teacher.getByText(/^Draft created\./).waitFor();

  // The approver reads what the award will say, then publishes and issues it.
  const registrar = await openPage('registrar');
  await visit(registrar, administration);
  const office = registrar.getByRole('main');
  const responsibility = office.getByLabel('Credential responsibility');
  await office
    .getByText(/Signed by Miriam Cole, Director of learning · Lasts 24 months/)
    .waitFor();
  await office
    .getByRole('combobox', { name: /^Draft to publish/ })
    .selectOption({ index: 1 });
  await office.getByRole('button', { name: 'Approve and publish' }).click();
  await office.getByText('Credential version published.').waitFor();
  await responsibility.selectOption({ label: 'Issue and replace awards' });
  const issue = office.getByRole('form', { name: 'Issue credential' });
  const choices = issue.getByRole('combobox');
  await choices.nth(0).selectOption({ index: 1 });
  await choices.nth(1).selectOption({ index: 1 });
  await issue.getByRole('button', { name: 'Issue credential' }).click();
  await office.getByRole('cell', { name: 'Issued', exact: true }).waitFor();

  // Ada holds it, and her name is off its public page until she says so.
  const learner = await openPage('learner-harbor');
  await visit(learner, '/learning/credentials');
  const wallet = learner.getByRole('main');
  await wallet.getByText('Skills: Listening, Conversation').waitFor();
  const choice = wallet.getByRole('checkbox', {
    name: `Show my name on the public page for ${title}`,
  });
  assert.equal(await choice.isChecked(), false);
  const linkedIn = new URL(
    await wallet
      .getByRole('link', { name: `Add to LinkedIn for ${title}` })
      .getAttribute('href'),
  );
  assert.equal(linkedIn.searchParams.get('name'), title);
  const address = await wallet
    .getByRole('link', { name: `Open public page for ${title}` })
    .getAttribute('href');
  assert.equal(linkedIn.searchParams.get('certUrl'), address);
  assert.match(address, new RegExp(`^${webUrl}/verify/[\\w-]+$`));
  // The suite has no file storage, so only the offer of a file is checked.
  await wallet
    .getByRole('button', { name: 'Download certificate (PDF)' })
    .waitFor();
  await capture(learner, 'learner', 'credential-wallet');

  // Anyone with the link can check it, signed out.
  const anyone = await browser.newContext();
  try {
    const visitor = await anyone.newPage();
    const check = async () => {
      await visitor.goto(address);
      await visitor.getByRole('heading', { name: title }).waitFor();
      return visitor.getByRole('main');
    };
    const anonymous = await check();
    await anonymous.getByText(/^Valid\./).waitFor();
    await anonymous.getByText('Miriam Cole, Director of learning').waitFor();
    await anonymous
      .getByText(/^This page does not name the person\./)
      .waitFor();
    assert.equal(await anonymous.getByText('Ada Learner').count(), 0);
    assert.equal(
      await visitor.locator('meta[name="robots"]').getAttribute('content'),
      'noindex',
    );
    await capture(visitor, 'anyone', 'credential-check');
    await visitor.goto(`${webUrl}/verify/not-a-code`);
    await visitor.getByText('No certificate or badge has this code').waitFor();

    await choice.click();
    await wallet.getByText('The public page now shows the name.').waitFor();
    assert.equal(await choice.isChecked(), true);
    await (await check()).getByText('Ada Learner').waitFor();

    // Were Ada a minor, her own choice would not count and her guardian's would.
    bornOn('2014-01-01');
    await (
      await check()
    )
      .getByText(/^This page does not name the person\./)
      .waitFor();
    await visit(learner, '/learning/credentials');
    await wallet.getByText(/A parent or guardian the school has/).waitFor();
    assert.equal(await wallet.getByRole('checkbox').count(), 0);
    const guardian = await openPage('guardian');
    await visit(guardian, `/family?learnerId=${ada}&section=credentials`);
    const family = guardian.getByRole('main');
    await family
      .getByRole('button', { name: /^Show name on the public page/ })
      .click();
    await family.getByText('The public page now shows the name.').waitFor();
    await family
      .getByRole('button', { name: /^Hide name on the public page/ })
      .waitFor();
    await capture(guardian, 'guardian', 'credential-guardian');
    await (await check()).getByText('Ada Learner').waitFor();

    bornOn('2000-01-01');

    await visit(registrar, administration);
    await responsibility.selectOption({ label: 'Revoke awards' });
    const revoke = office.getByRole('form', { name: 'Revoke award' });
    await revoke
      .getByRole('combobox', { name: /^Award to revoke/ })
      .selectOption({ index: 1 });
    await revoke
      .getByLabel(/^Revocation reason/)
      .fill('Private: recorded for the wrong class');
    await revoke.getByRole('button', { name: 'Revoke award' }).click();
    await office.getByText('Revoked', { exact: true }).waitFor();
    const withdrawn = await check();
    await withdrawn.getByText(/^Not valid\./).waitFor();
    assert.equal(await withdrawn.getByText('Ada Learner').count(), 0);
    assert.equal(await withdrawn.getByText(/wrong class/).count(), 0);
  } finally {
    await anyone.close();
  }

  for (const [persona, destination] of [
    ['teacher', '/classes/:classId/credentials'],
    ['registrar', '/classes/:classId/credentials'],
    ['learner-harbor', '/learning/credentials'],
    ['guardian', '/family'],
    ['anyone', '/verify/:code'],
  ]) {
    coverage.push({ persona, destination, check: 'credentials' });
    visited.add(destination);
  }
  process.stdout.write('Credential browser journeys passed.\n');
}
