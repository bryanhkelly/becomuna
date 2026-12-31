import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const deploymentId = '10000014-0000-4000-8000-000000000005';

/**
 * A site leader gives a program its required, elective and later classes and
 * the certificate for finishing them. Ada, who enrolled before that, is given
 * the requirements and sees two of four done. Staff see her on track.
 */
export async function runProgramPathwayJourney({
  database,
  webUrl,
  evidence,
  openPage,
  assertWorkspace,
  inspect,
  coverage,
  visited,
}) {
  execFileSync(
    'psql',
    [
      '-d',
      database,
      '-v',
      'ON_ERROR_STOP=1',
      '-X',
      '-q',
      '-f',
      fileURLToPath(
        new URL(
          '../packages/database/schema/fixtures/program_pathway_browser.sql',
          import.meta.url,
        ),
      ),
    ],
    { stdio: 'inherit' },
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

  const leader = await openPage('site-leader');
  await visit(leader, `/deployments/${deploymentId}?view=requirements`);
  const office = leader.getByRole('main');
  const add = office.getByRole('region', {
    name: 'Add a requirement',
    exact: true,
  });
  const section = office.getByRole('region', {
    name: 'Add a section',
    exact: true,
  });
  await section
    .getByRole('textbox', { name: /^Section name/ })
    .fill('Choose one');
  await section
    .getByRole('spinbutton', { name: /^How many to complete/ })
    .fill('1');
  await section.getByRole('button', { name: 'Add section' }).click();
  await office
    .getByRole('heading', { name: 'Choose one', exact: true })
    .waitFor();
  const require = async (title, { after, choice } = {}) => {
    await add.getByRole('textbox', { name: /^Requirement name/ }).fill(title);
    const course = add.getByRole('combobox', { name: /^Course or competency/ });
    await course.click();
    await course.fill(title);
    await leader
      .getByRole('listbox')
      .getByRole('option')
      .filter({ hasText: title })
      .first()
      .click();
    if (choice)
      await add
        .getByRole('combobox', { name: /^Section/ })
        .selectOption({ label: choice });
    if (after)
      await add.getByRole('checkbox', { name: `Comes after ${after}` }).check();
    await add.getByRole('button', { name: 'Add requirement' }).click();
    await office
      .getByRole('region', { name: 'Program requirements', exact: true })
      .getByText(title, { exact: true })
      .first()
      .waitFor();
  };
  await require('Foundations of Leadership');
  await require('Community Engagement');
  await require('Applied Leadership Project', {
    after: 'Community Engagement',
  });
  await require('Organizational Leadership', { choice: 'Choose one' });
  await require('Telling your story', { choice: 'Choose one' });

  const award = office.getByRole('region', {
    name: 'What finishing earns',
    exact: true,
  });
  await award
    .getByRole('textbox', { name: /^Award name/ })
    .fill('Community Leadership Certificate');
  await award
    .getByRole('textbox', { name: /^What it recognizes/ })
    .fill('Finished every part of the evening leadership program.');
  await award.getByRole('button', { name: 'Create award' }).click();
  await award.getByText('Waiting for approval').waitFor();
  await capture(leader, 'site-leader', 'program-pathway-author');

  // Ada finished two classes before the requirements existed. They count.
  const give = office.getByRole('region', {
    name: 'Enrolled learners',
    exact: true,
  });
  await give
    .getByRole('button', { name: 'Give them the requirements' })
    .click();
  await office.getByText('Learners have this').first().waitFor();
  await visit(leader, `/deployments/${deploymentId}?view=learner-progress`);
  await office.getByText(/^2 of 4 requirements completed/).waitFor();
  await office.getByText('On track', { exact: true }).waitFor();
  await capture(leader, 'site-leader', 'program-pathway-progress');
  await office.getByRole('link', { name: 'Ada Learner' }).click();
  await office
    .getByRole('region', { name: 'Program requirements', exact: true })
    .getByText('In progress', { exact: true })
    .waitFor();
  await capture(leader, 'site-leader', 'program-pathway-learner-record');

  // The registrar approves the certificate.
  const registrar = await openPage('registrar');
  const credentials = registrar.getByRole('main');
  await visit(registrar, `/deployments/${deploymentId}/credentials`);
  await credentials
    .getByRole('combobox', { name: /^Draft to publish/ })
    .selectOption({ index: 1 });
  await credentials.getByText('Finishing the program').first().waitFor();
  await credentials
    .getByRole('button', { name: 'Approve and publish' })
    .click();
  await credentials.getByText('Certificate published.').waitFor();

  const learner = await openPage('learner-harbor');
  await visit(learner, '/learning?section=programs');
  const own = learner.getByRole('main').getByRole('region', {
    name: 'Community Leadership Certificate requirements',
    exact: true,
  });
  await own.getByText('2 of 4 requirements completed').waitFor();
  await own
    .getByText('Open for registration', { exact: true })
    .first()
    .waitFor();
  await own.getByText(/Awarded when you finish this program/).waitFor();
  await capture(learner, 'learner', 'program-pathway-learner');
  await own.getByRole('link', { name: 'Applied Leadership Project' }).click();
  await learner
    .getByRole('heading', { name: /Applied Leadership Project/ })
    .first()
    .waitFor();

  coverage.push(
    { persona: 'site-leader', destination: '/deployments/:deploymentId' },
    { persona: 'learner-harbor', destination: '/learning?section=programs' },
  );
  visited.add('/deployments/:deploymentId');
  process.stdout.write('Program pathway browser journey passed.\n');
}
