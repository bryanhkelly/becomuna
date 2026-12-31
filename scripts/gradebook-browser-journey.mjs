import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const classId = '1000000e-0000-4000-8000-000000000001';
const institutionClassId = '1000000e-0000-4000-8000-000000000002';
const theo = '1000000d-0000-4000-8000-000000000070';

/** A datetime-local value some days from now, in the browser's own zone. */
const localTime = (page, days) =>
  page.evaluate((offset) => {
    const date = new Date(Date.now() + offset * 86_400_000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  }, days);

/**
 * A teacher sets how missing work is recorded and counted on one screen,
 * grades offline work and an assessment, and finalizes the class result. The
 * learner's guardian reads it, and the registrar publishes a policy the
 * teacher then cannot change.
 */
export async function runGradebookJourney({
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
        '../packages/database/schema/fixtures/gradebook_browser.sql',
        import.meta.url,
      ),
    ),
  );
  const saved = () =>
    psql(
      '-At',
      '-c',
      `SELECT concat_ws(':', r.active, r.after_hours, v.rules->>'missing',
          v.rules->>'missingPercent', v.rules->>'missingGraceDays', v.rules->>'undated')
         FROM class_grading_policies b
         JOIN grading_policy_versions v ON v.id = b.policy_version_id
         LEFT JOIN class_missing_work_rules r ON r.class_id = b.class_id
        WHERE b.class_id = '${classId}'`,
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
  const confirm = (page) =>
    page
      .getByRole('dialog')
      .or(page.getByRole('alertdialog'))
      .getByRole('button', { name: /^(?!Cancel|Close)/ })
      .first()
      .click();
  const teaching = `/teaching/classes/${classId}`;
  const teacher = await openPage('teacher');
  const main = teacher.getByRole('main');

  // The outstanding work list leads to the one place missing work is set up.
  await visit(teacher, `${teaching}?view=grades`);
  await main.getByText('Browser essay · Theo Minor').waitFor();
  await main
    .getByRole('link', {
      name: 'Choose when work becomes missing and how it counts',
    })
    .click();
  await teacher.waitForURL(
    (url) => url.searchParams.get('view') === 'period-grades',
  );
  await main
    .getByText(/^Save the class result above to choose how missing work counts/)
    .waitFor();
  const counts = main.getByRole('combobox', { name: /^Missing work/ });
  assert.equal(await counts.count(), 0, 'counting needs a class result first');
  await main
    .getByLabel(/^Count work due from/)
    .fill(await localTime(teacher, -30));
  await main
    .getByLabel(/^Count work due before/)
    .fill(await localTime(teacher, 0));
  await main.getByLabel(/^Work without a due date/).selectOption('exclude');
  await main.getByRole('button', { name: 'Save class result' }).click();
  await main.getByText('Class result saved.').waitFor();
  await counts.waitFor();

  // One number says when work is missing, and one save sets both effects.
  const days = main.getByLabel(/^Days after the due time/);
  const record = main.getByLabel(/^Record missing assignments automatically/);
  const save = main.getByRole('button', { name: 'Save missing work settings' });
  await counts.selectOption('percent');
  await main.getByLabel(/^Percentage for missing work/).fill('50');
  await days.fill('15');
  await record.check();
  await save.click();
  await main
    .getByText(/^Work can be recorded automatically up to 14 days/)
    .first()
    .waitFor();
  await days.fill('2');
  await save.click();
  await main.getByText('Missing work settings saved.').waitFor();
  assert.equal(saved(), 't:48:percent:50:2:exclude');
  await teacher.reload();
  await main.getByText(/^Recorded automatically since /).waitFor();
  assert.equal(await counts.inputValue(), 'percent');
  assert.equal(await days.inputValue(), '2');
  assert.equal(await record.isChecked(), true);
  // Saving the class result again keeps what this screen set.
  await main.getByRole('button', { name: 'Save class result' }).click();
  await main.getByText('Class result saved.').waitFor();
  assert.equal(saved(), 't:48:percent:50:2:exclude');
  await capture(teacher, 'teacher', 'gradebook-missing-work');

  // Offline work is scored, and an assessment nobody can score is excused.
  await visit(teacher, `${teaching}?view=grades`);
  await main.getByLabel(/^Name of the work/).fill('Browser papr test');
  await main.getByLabel(/^Points possible/).fill('50');
  await main.getByLabel(/^Due or held/).fill(await localTime(teacher, -1));
  await main.getByRole('button', { name: 'Add work' }).click();
  await main.getByText('Work added.').waitFor();
  // Its name was typed wrong, and is put right where its results are.
  await main.getByRole('button', { name: /^Change this work/ }).click();
  await main
    .getByLabel(/^Title/)
    .filter({ visible: true })
    .fill('Browser paper test');
  await main.getByRole('button', { name: 'Save changes' }).click();
  await main
    .getByRole('button', { name: 'Open results for Browser paper test' })
    .first()
    .waitFor();
  const openResult = async (work) => {
    await main
      .getByRole('button', { name: `Open results for ${work}` })
      .first()
      .click();
    await main
      .getByRole('button', { name: 'Record result for Theo Minor' })
      .first()
      .click();
  };
  const recordResult = main.getByRole('button', {
    name: 'Record result',
    exact: true,
  });
  await openResult('Browser paper test');
  await main.getByLabel(/^Points out of 50/).waitFor();
  // Its criteria must add up to its points, and then take the points box's place.
  const setRubric = async (criteria) => {
    for (const [index, name, points, description] of criteria) {
      await main.getByRole('button', { name: 'Add criterion' }).click();
      await main.getByLabel(new RegExp(`^Criterion ${index} name`)).fill(name);
      await main
        .getByLabel(new RegExp(`^Criterion ${index} points`))
        .fill(points);
      await main
        .getByLabel(new RegExp(`^Criterion ${index} description`))
        .fill(description);
    }
    await main.getByRole('button', { name: 'Save rubric' }).click();
  };
  await setRubric([
    [1, 'Knowledge', '30', 'Full points for every fact, half for most'],
    [2, 'Working', '15', 'Each step is shown'],
  ]);
  await main
    .getByText(/The criteria add up to 45 points, and this work is worth 50/)
    .first()
    .waitFor();
  await main.getByLabel(/^Criterion 2 points/).fill('20');
  await main.getByRole('button', { name: 'Save rubric' }).click();
  await main.getByText('Rubric saved.').waitFor();
  await main.getByLabel(/^Knowledge \(0–30\)/).fill('25');
  await main.getByLabel(/^Working \(0–20\)/).fill('21');
  await main.getByText('Enter 0 to 20 points.').first().waitFor();
  await main.getByLabel(/^Working \(0–20\)/).fill('15');
  await main.getByLabel('Comment on Working').fill('Show the last step');
  await capture(teacher, 'teacher', 'gradebook-rubric');
  await recordResult.click();
  await main.getByText('Result recorded.').waitFor();
  await openResult('Browser quiz');
  await main.getByText(/^Scores come from the assessment\./).waitFor();
  const outcome = main.getByRole('combobox', { name: /^Result/ });
  assert.equal(
    await outcome.locator('option[value="scored"]').count(),
    0,
    'an assessment is scored only from its result',
  );
  await outcome.selectOption('excused');
  await recordResult.click();
  await main.getByText('Give a reason.').first().waitFor();
  await main.getByRole('textbox', { name: /^Reason/ }).fill('Absent that week');
  await recordResult.click();
  await main.getByText('Result recorded.').waitFor();
  // 40 of 50, and half of the essay's 10 points because it is missing.
  await main
    .getByRole('row', { name: /Theo Minor.*Pass \(75%\)/ })
    .first()
    .waitFor();
  await capture(teacher, 'teacher', 'gradebook-results');

  // Removed work stops counting, and comes back with its results.
  await main
    .getByRole('button', { name: 'Open results for Browser paper test' })
    .first()
    .click();
  await main
    .getByRole('button', { name: 'Remove from the class: Browser paper test' })
    .click();
  await confirm(teacher);
  await main
    .getByRole('row', { name: /Theo Minor.*Not yet \(50%\)/ })
    .first()
    .waitFor();
  await capture(teacher, 'teacher', 'gradebook-removed-work');
  await main
    .getByRole('button', { name: 'Put back Browser paper test' })
    .click();
  await main
    .getByRole('row', { name: /Theo Minor.*Pass \(75%\)/ })
    .first()
    .waitFor();

  // The teacher weights the work, and what has no category is named.
  // By keyboard: the link moves while the table above it refreshes. The refresh
  // can also take the focus between the two halves of a key press.
  const setUp = main.getByRole('link', {
    name: 'Set up categories, weights and final grades',
  });
  for (let attempt = 1; ; attempt += 1) {
    await setUp.press('Enter');
    try {
      await teacher.waitForURL(/view=period-grades/, { timeout: 5_000 });
      break;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
  await main
    .getByRole('combobox', { name: /^How the grade adds up/ })
    .selectOption('weighted_categories');
  for (const [index, name, weight] of [
    [1, 'Homework', '20'],
    [2, 'Tests', '70'],
  ]) {
    await main.getByRole('button', { name: 'Add category' }).click();
    await main.getByLabel(new RegExp(`^Category ${index} name`)).fill(name);
    await main.getByLabel(new RegExp(`^Category ${index} weight`)).fill(weight);
  }
  await main
    .getByRole('combobox', { name: 'Assignments' })
    .selectOption({ label: 'Homework' });
  await main.getByRole('button', { name: 'Save class result' }).click();
  await main
    .getByText(/Weights add up to 90%/)
    .first()
    .waitFor();
  assert.equal(saved(), 't:48:percent:50:2:exclude');
  await main.getByLabel(/^Category 2 weight/).fill('80');
  await main.getByRole('button', { name: 'Save class result' }).click();
  await main.getByText('Class result saved.').waitFor();
  assert.equal(saved(), 't:48:percent:50:2:exclude');
  await capture(teacher, 'teacher', 'gradebook-categories');

  await main.getByRole('link', { name: 'Open the gradebook' }).click();
  await main
    .getByText(/^Not in the grade, because .*Browser quiz, Browser paper test/)
    .waitFor();
  await main
    .getByRole('combobox', { name: 'Category of Browser paper test' })
    .selectOption({ label: 'Tests' });
  // 20% of half the essay, and 80% of 40 out of 50.
  await main
    .getByRole('row', { name: /Theo Minor.*Pass \(74%\)/ })
    .first()
    .waitFor();
  // As extra credit the missing essay stops counting against Theo.
  const extra = main.getByRole('checkbox', {
    name: 'Extra credit: Browser essay',
  });
  await extra.check();
  await main
    .getByRole('row', { name: /Theo Minor.*Pass \(80%\).*0 missing/ })
    .first()
    .waitFor();
  await extra.uncheck();
  await main
    .getByRole('row', { name: /Theo Minor.*Pass \(74%\).*1 missing/ })
    .first()
    .waitFor();
  await main.getByLabel('Show work in').selectOption({ label: 'Tests' });
  const scores = main.getByRole('table', { name: 'Class scores' });
  await scores
    .getByRole('columnheader', { name: /Browser essay/ })
    .waitFor({ state: 'hidden' });
  await scores
    .getByRole('columnheader', { name: /Browser paper test/ })
    .waitFor();
  await capture(teacher, 'teacher', 'gradebook-weighted-scores');

  // The scores go out to a spreadsheet, and only what changed comes back.
  await main.getByRole('button', { name: /^Use a spreadsheet/ }).click();
  const [file] = await Promise.all([
    teacher.waitForEvent('download'),
    main.getByRole('button', { name: 'Download scores' }).click(),
  ]);
  assert.match(file.suggestedFilename(), /^scores-.*\.csv$/);
  const lines = readFileSync(await file.path(), 'utf8').split('\r\n');
  assert.match(lines[0], /Browser paper test \(out of 50\) \[/);
  assert.doesNotMatch(lines[0], /Browser essay/);
  const paper = lines[0].split(',').findIndex((cell) => /paper/.test(cell));
  const sheet = lines.map((line) => {
    const cells = line.split(',');
    if (cells[1] === 'Ada') cells[paper] = '45.50';
    return cells.join(',');
  });
  const choose = (text) =>
    main.getByLabel(/^Changed scores/).setInputFiles({
      name: 'scores.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(text),
    });
  await choose('Name\nAda');
  await main
    .getByText(/^This file has no Learner ID column/)
    .first()
    .waitFor();
  await choose(sheet.join('\r\n'));
  await main.getByText(/^1 changed score is in the table/).waitFor();
  await capture(teacher, 'teacher', 'gradebook-spreadsheet');
  await main.getByRole('button', { name: 'Save scores' }).click();
  await main.getByText('Scores saved.').waitFor();
  assert.equal(
    psql(
      '-At',
      '-c',
      `SELECT trim_scale(r.points) FROM evaluation_revisions r
         JOIN evaluations e ON e.id = r.evaluation_id
         JOIN gradebook_items i ON i.id = e.item_id
         JOIN class_enrollments c ON c.id = e.class_enrollment_id
         JOIN persons p ON p.id = c.person_id
        WHERE i.title = 'Browser paper test' AND p.given_name = 'Ada'`,
    ),
    '45.5',
  );

  await visit(teacher, `${teaching}?view=period-grades`);
  const finalize = async () => {
    const select = main.getByLabel('Grade to finalize');
    await select
      .locator('option', { hasText: 'Class result' })
      .first()
      .waitFor({ state: 'attached' });
    await select.selectOption({ index: 1 });
    await main
      .getByRole('row', { name: /Theo Minor/ })
      .getByRole('button', { name: 'Select' })
      .click();
    await main.getByRole('button', { name: 'Finalize selected (1)' }).click();
    await main.getByText('1 grade finalized.').waitFor();
  };
  await finalize();
  // The gradebook follows without a reload.
  await main.getByRole('link', { name: 'Open the gradebook' }).click();
  await main
    .getByRole('row', { name: /Theo Minor.*Pass \(74%\).*waiting.*Pass$/ })
    .first()
    .waitFor();
  await visit(teacher, `${teaching}?view=period-grades`);
  await main
    .getByText(/how missing work counts can no longer change/)
    .waitFor();
  assert.equal(await counts.count(), 0);
  await record.uncheck();
  await save.click();
  await main.getByText('Missing work settings saved.').waitFor();
  assert.equal(saved(), 'f:48:percent:50:2:exclude');

  // Theo's guardian reads the same grade.
  const guardian = await openPage('guardian');
  await visit(guardian, `/family/classes/${classId}/grades?learnerId=${theo}`);
  await guardian.getByText('Current grade').first().waitFor();
  await guardian.getByText('Pass (74%)').first().waitFor();
  const standing = guardian
    .getByRole('main')
    .locator('dl')
    .filter({ hasText: 'Current grade' })
    .first();
  assert.match(
    (await standing.innerText()).replace(/\s+/g, ' '),
    /45 of 60 .*Graded 1 Missing 1 Excused 1/i,
  );
  const breakdown = guardian.getByRole('table', { name: 'Grade categories' });
  await breakdown.getByRole('row', { name: /Tests.*80%.*80%/ }).waitFor();
  const rubric = guardian.getByRole('table', {
    name: 'Rubric for Browser paper test',
  });
  await rubric
    .getByRole('row', { name: /Working.*15 \/ 20.*Show the last step/ })
    .waitFor();
  // The excused item says so, in place of a score.
  await guardian
    .getByRole('main')
    .locator('dd')
    .getByText('Excused', { exact: true })
    .first()
    .waitFor();
  assert.equal(await guardian.getByText('Ada Learner').count(), 0);
  await capture(guardian, 'guardian', 'gradebook-guardian');

  // Published work can still be put right; its past due date stays as it was.
  await visit(teacher, `${teaching}?view=assignments`);
  await main.getByRole('button', { name: 'Change Browser essay' }).click();
  await main.getByText('Every learner you grade has this assignment').waitFor();
  await main
    .getByLabel(/^Instructions/)
    .first()
    .fill('Write one clear page.');
  await capture(teacher, 'teacher', 'gradebook-change-assignment');
  await main.getByRole('button', { name: 'Save changes' }).click();
  await main.getByText('Revision 2').waitFor();

  // A learner reads the rubric before handing work in, and their teacher
  // scores what they sent on it.
  await visit(teacher, `${teaching}?view=grades`);
  await main
    .getByRole('button', { name: 'Open results for Browser essay' })
    .click();
  await setRubric([
    [1, 'Ideas', '6', 'One clear main point'],
    [2, 'Style', '4', 'Easy to read'],
  ]);
  await main.getByText('Rubric saved.').waitFor();
  const late = main
    .getByRole('listitem')
    .filter({ hasText: 'Browser essay · Ada Learner' });
  await late.getByRole('button', { name: /^Accept late work/ }).click();
  await late.getByLabel(/^Note to the learner/).fill('Send it this week.');
  await late.getByLabel(/^Submit by/).fill(await localTime(teacher, 3));
  await late
    .getByRole('button', { name: 'Accept late work', exact: true })
    .last()
    .click();
  await late.waitFor({ state: 'hidden' }).catch(async (cause) => {
    throw new Error(`Late work stayed listed: ${await late.innerText()}`, {
      cause,
    });
  });
  const learner = await openPage('learner-harbor');
  const desk = learner.getByRole('main');
  await visit(learner, `/learning/classes/${classId}?view=assignments`);
  const essayRubric = desk.getByRole('table', {
    name: 'Rubric for Browser essay',
  });
  await essayRubric
    .getByRole('row', { name: /Ideas.*One clear main point.*6/ })
    .waitFor();
  await desk.getByText('Write one clear page.').waitFor();
  await desk.getByLabel(/^Submission response/).fill('My essay.');
  await desk.getByRole('button', { name: 'Submit assignment' }).click();
  // Handing it in closes the reopening and its form, but not the confirmation.
  await desk.getByText('My essay.', { exact: true }).waitFor();
  await desk
    .getByRole('button', { name: 'Submit assignment' })
    .waitFor({ state: 'hidden' });
  await desk.getByText('Assignment submitted.').waitFor();
  assert.equal(
    await desk.getByText('This assignment is past its due time').count(),
    0,
  );
  await capture(learner, 'learner', 'gradebook-learner-rubric');
  await visit(teacher, `${teaching}?view=assignments`);
  await main.getByLabel(/^Ideas \(0–6\)/).fill('5');
  await main.getByLabel(/^Style \(0–4\)/).fill('3.5');
  const feedback = main.getByLabel(/^Feedback/).first();
  await feedback.fill('Clear and lively.');
  await main.getByRole('button', { name: 'Keep to use again' }).click();
  await main
    .getByRole('combobox', { name: 'Saved comments' })
    .first()
    .selectOption({ label: 'Clear and lively.' });
  await main.getByRole('button', { name: 'Save grade draft' }).click();
  await main.getByText('Grade saved, ready for release.').waitFor();
  assert.equal(await main.getByLabel(/^Style \(0–4\)/).inputValue(), '3.5');
  // A comment on words of the answer waits for the grade.
  await main.getByRole('button', { name: 'Comment on this work' }).click();
  const answer = main.locator('textarea[readonly]');
  await answer.evaluate((field) => {
    field.focus();
    field.setSelectionRange(3, 8);
  });
  await answer.press('Shift');
  await main.locator('blockquote', { hasText: 'essay' }).waitFor();
  await main
    .locator('form', { has: teacher.locator('textarea[readonly]') })
    .locator('textarea:not([readonly])')
    .fill('Name your subject here.');
  await main
    .locator('form', { has: teacher.locator('textarea[readonly]') })
    .getByRole('button')
    .last()
    .click();
  await main
    .getByRole('button', { name: /^Remove “Name your subject here/ })
    .waitFor();
  await capture(teacher, 'teacher', 'gradebook-rubric-review');
  await main.getByRole('button', { name: 'Release revision' }).click();
  await confirm(teacher);
  await main.getByText(/^The grade for Ada .* is released\./).waitFor();
  await visit(learner, `/learning/classes/${classId}?view=assignments`);
  await desk.getByText(/^On “essay”/).waitFor();
  await desk.getByText('Name your subject here.').waitFor();
  await capture(learner, 'learner', 'gradebook-learner-comments');
  await visit(learner, `/learning/classes/${classId}?view=grades`);
  await essayRubric.getByRole('row', { name: /Style.*3\.5 \/ 4/ }).waitFor();

  // The registrar's own rules reach the policy list and close the teacher's.
  const registrar = await openPage('registrar');
  const office = registrar.getByRole('main');
  await visit(registrar, '/registrar');
  const classChoice = office.locator('#report-card-class');
  await classChoice.click();
  await classChoice.fill('Browser institution');
  await registrar
    .getByRole('option')
    .filter({ hasText: 'Browser institution Class' })
    .first()
    .click();
  await office
    .getByLabel(/^Institutional policy name/)
    .fill('Browser fall policy');
  await office
    .getByLabel(/^Effective from/)
    .fill(await localTime(registrar, -30));
  await office
    .getByLabel(/^Effective until/)
    .fill(await localTime(registrar, 30));
  await office.getByLabel(/^Approved grade thresholds/).fill('A: 90\nB: 0');
  await office
    .getByLabel(/^Rules for categories, missing and waiting work/)
    .selectOption('own');
  await office
    .getByRole('combobox', { name: /^Missing work/ })
    .selectOption('zero');
  await office.getByLabel(/^Days after the due time/).fill('3');
  await office
    .getByRole('button', { name: 'Publish Class grading policy' })
    .click();
  await office.getByText('Institutional grading policy published.').waitFor();
  await office
    .getByText(/^Missing: Counts as zero after 3 days/)
    .first()
    .waitFor();
  await capture(registrar, 'registrar', 'gradebook-registrar-policy');
  await visit(
    teacher,
    `/teaching/classes/${institutionClassId}?view=period-grades`,
  );
  await main
    .getByText('Your institution sets how missing work counts in this class.')
    .waitFor();
  assert.equal(await counts.count(), 0);
  await record.waitFor();

  for (const [persona, destination] of [
    ['teacher', '/teaching/classes/:classId?view=grades'],
    ['teacher', '/teaching/classes/:classId?view=period-grades'],
    ['guardian', '/family/classes/:classId/grades'],
    ['registrar', '/registrar'],
  ]) {
    coverage.push({ persona, destination, check: 'gradebook' });
    visited.add(destination);
  }
  process.stdout.write('Gradebook browser journeys passed.\n');
}
