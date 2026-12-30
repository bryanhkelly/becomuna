import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const ada = '10000000-0000-4000-8000-000000001001';
const theo = '1000000d-0000-4000-8000-000000000070';

/** A datetime-local value some days from now, in the browser's own zone. */
const localTime = (page, days) =>
  page.evaluate((offset) => {
    const date = new Date(Date.now() + offset * 86_400_000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  }, days);

/**
 * A registrar sets what grades and a class are worth, opens two official
 * records, records an academic standing, confirms what credits cannot show
 * and takes one back, approves a graduation, and issues a transcript and a
 * diploma. The learner reads the same progress, a guardian
 * the school verified reads and downloads it too, and every file is a real PDF. Requirements are already published.
 */
export async function runGraduationJourney({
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
      ['-d', database, '-v', 'ON_ERROR_STOP=1', '-X', ...args],
      { encoding: 'utf8' },
    ).trim();
  psql(
    '-q',
    '-f',
    fileURLToPath(
      new URL(
        '../packages/database/schema/fixtures/graduation_browser.sql',
        import.meta.url,
      ),
    ),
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
  const downloaded = async (page, button, name) => {
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      button.click(),
    ]);
    assert.match(file.suggestedFilename(), name);
    const bytes = readFileSync(await file.path());
    assert.equal(bytes.subarray(0, 5).toString('ascii'), '%PDF-');
  };

  const registrar = await openPage('registrar');
  const office = registrar.getByRole('main');
  const region = (name) => office.getByRole('region', { name, exact: true });
  const choose = async (panel, label, option) => {
    const choice = panel.getByRole('combobox', { name: label });
    await choice.click();
    await registrar
      .getByRole('listbox')
      .getByRole('option')
      .filter({ hasText: option })
      .first()
      .click();
  };

  // What each grade and class is worth comes first.
  await visit(registrar, '/registrar/school-year');
  const points = region('Grade point average');
  await points.getByText(/^Nothing is published yet/).waitFor();
  await points.getByRole('textbox', { name: /^Lowest average/ }).fill('2.5');
  await points.getByRole('button', { name: 'Publish grade points' }).click();
  await points.getByText(/^Version 1, published/).waitFor();
  const credits = region('Class credits');
  await credits.getByText(/classes have no credits set/).waitFor();
  const listed = await credits
    .getByRole('option')
    .filter({ hasText: 'Browser credit Class' })
    .textContent();
  await credits
    .getByRole('combobox', { name: /^Class/ })
    .selectOption({ label: listed ?? '' });
  await credits.getByRole('textbox', { name: /^Credits/ }).fill('3');
  await credits.getByRole('textbox', { name: /^Course code/ }).fill('BIB 101');
  await credits.getByRole('button', { name: 'Save class credits' }).click();
  await credits
    .getByRole('option')
    .filter({ hasText: 'BIB 101, 3 credits' })
    .waitFor({ state: 'attached' });
  await capture(registrar, 'registrar', 'grade-points');

  // Two students get an official record.
  await visit(registrar, '/registrar');
  const create = region('Add a student record');
  for (const [name, number] of [
    ['Ada Learner', 'BR-1001'],
    ['Theo Minor', 'BR-1002'],
  ]) {
    const person = create.getByRole('combobox', { name: /^Person/ });
    await person.click();
    // The directory matches the start of a first or last name.
    await person.fill(name.split(' ')[0] ?? '');
    await registrar
      .getByRole('listbox')
      .getByRole('option')
      .filter({ hasText: name })
      .first()
      .click();
    await create.getByRole('textbox', { name: /^Student number/ }).fill(number);
    await create.getByRole('button', { name: 'Add record' }).click();
    await region('Academic students').getByText(number).first().waitFor();
  }

  // Ada's final grade becomes official and earns English credit.
  const adopt = region('Make a grade official');
  await adopt
    .getByRole('combobox', { name: /^(?:Academic s|S)tudent/ })
    .selectOption({ label: 'Ada Learner, BR-1001' });
  await choose(adopt, /^Released grade/, 'Browser credit Class');
  await adopt
    .getByRole('combobox', { name: /^Term/ })
    .selectOption({ label: 'Browser school year, Browser term' });
  await adopt.getByRole('button', { name: 'Make official' }).click();
  await adopt.getByText('Changes saved.').waitFor();
  const award = region('Award academic credit');
  await choose(award, /^Official grade/, 'Ada Learner');
  await award.getByRole('textbox', { name: /^Credits/ }).fill('4');
  await award.getByRole('textbox', { name: /^Subject/ }).fill('English');
  await award.getByRole('button', { name: 'Award credit' }).click();
  await award.getByText('Changes saved.').waitFor();

  // Her progress counts the credit. Staff confirm the rest, and take one back.
  await visit(registrar, `/registrar?learnerId=${ada}`);
  const standing = region('Grade point average and standing');
  await standing.getByText('4.00', { exact: true }).waitFor();
  await standing.getByText('4 points, 3 credits').waitFor();
  await standing.getByText(/^The average suggests good standing/).waitFor();
  await standing
    .getByRole('combobox', { name: /^Term/ })
    .selectOption({ label: 'Browser school year, Browser term' });
  await standing
    .getByRole('combobox', { name: /^Standing/ })
    .selectOption({ label: 'Academic warning' });
  const record = standing.getByRole('button', { name: 'Record standing' });
  await record.click();
  await standing.getByText(/^Say why/).waitFor();
  await standing
    .getByRole('textbox', { name: /^Reason/ })
    .fill('Two assignments are still missing');
  await record.click();
  await standing
    .getByText('Two assignments are still missing', { exact: true })
    .waitFor();
  await capture(registrar, 'registrar', 'grade-average');
  const progress = region('Graduation progress');
  await progress.getByText('1 of 3 requirements met.').waitFor();
  await progress.getByText('4 of 4 credits').waitFor();
  const confirm = async (panel, requirement, note) => {
    await panel
      .getByRole('combobox', { name: /^Requirement/ })
      .selectOption({ label: requirement });
    await panel
      .getByRole('textbox', { name: /^How the student met it/ })
      .fill(note);
    await panel.getByRole('button', { name: 'Confirm requirement' }).click();
    await panel.getByText(new RegExp(`: ${note}`)).waitFor();
  };
  await confirm(progress, 'Service hours', 'Forty hours at the food bank');
  await progress.getByText('2 of 3 requirements met.').waitFor();
  await progress
    .getByRole('button', { name: 'Take back Service hours' })
    .click();
  await progress.getByText('1 of 3 requirements met.').waitFor();
  await confirm(progress, 'Service hours', 'Fifty hours at the food bank');
  await capture(registrar, 'registrar', 'graduation-progress');
  await confirm(progress, 'Total credits', 'Twenty credits from Oak School');
  await progress.getByText(/^Every requirement is met\./).waitFor();

  // Approval, a diploma and a transcript follow, and both open as files.
  const decide = region('Record graduation decision');
  await decide
    .getByRole('combobox', { name: /^(?:Academic s|S)tudent/ })
    .selectOption({ label: 'Ada Learner, BR-1001' });
  await choose(decide, /^Graduation requirement/, 'Version 1');
  await decide
    .getByRole('combobox', { name: /^Decision/ })
    .selectOption({ label: 'Approved' });
  await decide.getByRole('button', { name: 'Record decision' }).click();
  await decide.getByText('Changes saved.').waitFor();
  await registrar.reload();
  const diploma = region('Diploma');
  await diploma
    .getByRole('combobox', { name: /^Approved graduate/ })
    .selectOption({ index: 1 });
  await diploma.getByRole('button', { name: 'Issue diploma' }).click();
  await downloaded(
    registrar,
    diploma.getByRole('button', { name: 'Download diploma' }),
    /^diploma-.*\.pdf$/,
  );
  const issue = region('Issue academic transcript');
  // The list is in no particular order, and the learner record below is Ada's.
  const transcriptStudent = issue.getByRole('combobox', {
    name: /^(?:Academic s|S)tudent/,
  });
  await transcriptStudent.selectOption({
    label:
      (await transcriptStudent
        .getByRole('option')
        .filter({ hasText: 'BR-1001' })
        .textContent()) ?? '',
  });
  await issue.getByRole('button', { name: 'Issue transcript' }).click();
  const issued = region('Issued transcripts');
  await issued.getByText('View transcript').first().click();
  await downloaded(
    registrar,
    issued.getByRole('button', { name: 'Download transcript' }),
    /^transcript-.*\.pdf$/,
  );
  await capture(registrar, 'registrar', 'graduation-records');

  // Read back the transcript just issued by the actual registrar command.
  // Theo has an official student record but must not see Ada's transcript.
  const learnerRecord = (learnerId) =>
    `/organizations/10000000-0000-4000-8000-000000000013/people/${learnerId}?section=learning`;
  await visit(registrar, learnerRecord(ada));
  const learnerTranscripts = region('Issued academic transcripts');
  await learnerTranscripts
    .getByText('Student number BR-1001', { exact: true })
    .waitFor();
  await learnerTranscripts.getByText('View server-issued snapshot').click();
  await downloaded(
    registrar,
    learnerTranscripts.getByRole('button', { name: 'Download transcript' }),
    /^transcript-.*\.pdf$/,
  );
  await capture(registrar, 'registrar', 'learner-360-transcript');
  await visit(registrar, learnerRecord(theo));
  await learnerTranscripts
    .getByText('No transcript has been returned for this learner.')
    .waitFor();
  assert.equal(
    await learnerTranscripts
      .getByText('Student number BR-1001', { exact: true })
      .count(),
    0,
  );
  await visit(registrar, `/registrar?learnerId=${ada}`);
  const release = region('Release a record');
  await release
    .getByRole('combobox', { name: /^Issued record and recipient/ })
    .selectOption({ index: 1 });
  await release
    .getByLabel(/^Available until/)
    .fill(await localTime(registrar, 7));
  await release.getByRole('button', { name: 'Authorize release' }).click();
  await release
    .getByRole('button', { name: /Revoke/ })
    .first()
    .waitFor();

  // Ada reads the same progress and downloads her own files.
  const learner = await openPage('learner-harbor');
  const own = learner.getByRole('main');
  await visit(learner, '/learning?section=records');
  await own.getByRole('button', { name: /^Graduation and files/ }).click();
  await own.getByText('3 of 3 requirements met.').waitFor();
  await own.getByText(/: Fifty hours at the food bank/).waitFor();
  // She reads her average and standing, but not what the average suggests.
  await own.getByText('4.00', { exact: true }).waitFor();
  await own.getByText('Academic warning').waitFor();
  await own.getByText('Two assignments are still missing').waitFor();
  assert.equal(await own.getByText(/The average suggests/).count(), 0);
  assert.equal(
    await own.getByRole('button', { name: 'Record standing' }).count(),
    0,
  );
  await downloaded(
    learner,
    own.getByRole('button', { name: 'Download transcript' }).first(),
    /^transcript-.*\.pdf$/,
  );
  await downloaded(
    learner,
    own.getByRole('button', { name: 'Download diploma' }),
    /^diploma-.*\.pdf$/,
  );
  await capture(learner, 'learner', 'graduation-learner');
  // The released copy is a file of its own, below what she already holds.
  await downloaded(
    learner,
    own.getByRole('button', { name: 'Download transcript' }).last(),
    /^transcript-.*\.pdf$/,
  );
  assert.equal(
    psql(
      '-At',
      '-c',
      `SELECT count(*) FROM credential_release_access WHERE actor_id='${ada}' AND action='downloaded'`,
    ),
    '1',
    'the school can see that the released copy was downloaded',
  );

  // The guardian the school verified for academic records reads them from their
  // own account: Theo's progress, and Ada's diploma and transcript as files.
  await visit(registrar, `/registrar?learnerId=${theo}`);
  await confirm(progress, 'Service hours', 'Ten weeks of tutoring');
  const guardian = await openPage('guardian');
  await visit(guardian, `/family?learnerId=${theo}&section=graduation`);
  const family = guardian.getByRole('main');
  await family.getByText('1 of 3 requirements met.').waitFor();
  await family.getByText(/: Ten weeks of tutoring/).waitFor();
  assert.equal(
    await family.getByRole('button', { name: /^Take back/ }).count(),
    0,
  );
  await capture(guardian, 'guardian', 'graduation-guardian');
  await visit(guardian, `/family?learnerId=${theo}&section=credentials`);
  await family.getByText('Not open to you yet').waitFor();
  await visit(guardian, `/family?learnerId=${ada}&section=graduation`);
  await downloaded(
    guardian,
    family.getByRole('button', { name: 'Download diploma' }),
    /^diploma-.*\.pdf$/,
  );
  await visit(guardian, `/family?learnerId=${ada}&section=transcripts`);
  await downloaded(
    guardian,
    family.getByRole('button', { name: 'Download transcript' }),
    /^transcript-.*\.pdf$/,
  );

  for (const [persona, destination] of [
    ['registrar', '/registrar'],
    ['registrar', '/registrar/school-year'],
    ['learner-harbor', '/learning?section=records'],
    ['guardian', '/family'],
  ]) {
    coverage.push({ persona, destination, check: 'graduation' });
    visited.add(destination);
  }
  process.stdout.write('Graduation browser journeys passed.\n');
}
