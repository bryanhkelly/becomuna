import assert from 'node:assert/strict';

/**
 * A registrar chooses what a program asks its applicants. A guardian answers,
 * signs and names a pastor. The pastor writes from the emailed link with no
 * account, and only the registrar reads it.
 */
export async function admissionQuestionsJourney({
  webUrl,
  evidence,
  likeDeploymentId,
  personId,
  family,
  registrarPage,
  visitorPage,
  sql,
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
  // Applications are for credit programs; this one runs beside the others.
  const deploymentId = sql(
    `WITH version AS (
       INSERT INTO offering_versions(id, offering_id, program_version_id, revision, configuration, state, published_at)
       SELECT gen_random_uuid(), v.offering_id, v.program_version_id, 900, '{"creditEligible":true}', 'published', now()
       FROM offering_versions v JOIN deployments d ON d.offering_version_id = v.id
       WHERE d.id = '${likeDeploymentId}' RETURNING id)
     INSERT INTO deployments(id, operation_id, offering_version_id, name, state, starts_at, ends_at)
     SELECT gen_random_uuid(), d.operation_id, version.id, 'Browser degree program', 'active', d.starts_at, d.ends_at
     FROM deployments d, version WHERE d.id = '${likeDeploymentId}' RETURNING id`,
  );
  const registrar = registrarPage.getByRole('main');
  await registrarPage.goto(`${webUrl}/deployments/${deploymentId}`);
  await registrar
    .getByRole('tab', { name: 'Application', exact: true })
    .click();
  const add = async (question, kind, choices) => {
    await registrar
      .getByRole('textbox', { name: /^New question/ })
      .fill(question);
    await registrar
      .getByRole('combobox', { name: /^How it is answered/ })
      .selectOption({ label: kind });
    if (choices)
      await registrar.getByRole('textbox', { name: /^Choices/ }).fill(choices);
    await registrar.getByRole('button', { name: 'Add question' }).click();
    await registrar
      .getByRole('button', { name: `Change: ${question}`, exact: true })
      .waitFor();
  };
  await add('Which church do you attend?', 'Short answer');
  await registrar
    .getByRole('textbox', { name: /^New question/ })
    .fill('Degree sought');
  await registrar
    .getByRole('combobox', { name: /^How it is answered/ })
    .selectOption({ label: 'One of several choices' });
  await registrar.getByRole('button', { name: 'Add question' }).click();
  await registrar.getByText('List 2 to 30 choices.').waitFor();
  await add('Degree sought', 'One of several choices', 'Associate\nBachelor');
  await registrar
    .getByRole('button', { name: 'Move up: Degree sought', exact: true })
    .click();
  await registrarPage
    .getByRole('button', { name: 'Move up', exact: true })
    .last()
    .click();
  await registrar
    .getByRole('button', {
      name: 'Move up: Which church do you attend?',
      exact: true,
    })
    .waitFor();
  await registrar
    .getByRole('combobox', { name: /^References each applicant needs/ })
    .selectOption('1');
  await registrar
    .getByRole('textbox', { name: /^What the person should write about/ })
    .fill('Browser: how do they serve in your church?');
  await registrar.getByRole('button', { name: 'Save references' }).click();
  await registrar.getByText('References saved.').waitFor();
  await capture(registrarPage, 'program-application-questions');

  const applicationId = sql(
    `INSERT INTO applications(id, deployment_id, person_id, state)
     VALUES (gen_random_uuid(), '${deploymentId}', '${personId}', 'draft')
     RETURNING id`,
  );
  const applicant = family.getByRole('main');
  await family.goto(`${webUrl}/discover/${deploymentId}?personId=${personId}`);
  await applicant
    .getByRole('combobox', { name: /^Degree sought/ })
    .selectOption('Bachelor');
  for (const [name, value] of [
    [/^Home address/, '1 Beale Street'],
    [/^Phone number/, '555 0100'],
    [/^Emergency contact(?!’)/, 'Kin Harbor'],
    [/^Emergency contact’s phone/, '555 0101'],
    [/^Your full name, as your signature/, 'Ruth Harbor'],
  ])
    await applicant.getByRole('textbox', { name }).fill(value);
  const save = applicant.getByRole('button', { name: 'Save details' });
  await save.click();
  await applicant.getByText('Fill this in before you sign.').waitFor();
  await applicant
    .getByRole('textbox', { name: /^Which church do you attend/ })
    .fill('Hope Church');
  await save.click();
  await applicant.getByText(/^Signed by Ruth Harbor/).waitFor();
  // The saved answers stay in the form, so saving again cannot clear them.
  await applicant.getByText('You have unsaved changes.').waitFor({
    state: 'hidden',
  });
  assert.equal(
    await applicant
      .getByRole('textbox', { name: /^Which church do you attend/ })
      .inputValue(),
    'Hope Church',
  );
  assert.equal(
    await applicant
      .getByRole('combobox', { name: /^Degree sought/ })
      .inputValue(),
    'Bachelor',
  );
  await applicant
    .getByRole('textbox', { name: /^Their name/ })
    .fill('Lee Grant');
  await applicant
    .getByRole('textbox', { name: /^Their email/ })
    .fill('browser-pastor@example.test');
  await applicant.getByRole('button', { name: 'Ask for a reference' }).click();
  await applicant.getByText('Email waiting to send').waitFor();
  await capture(family, 'applicant-questions-and-references');

  const token = sql(
    `SELECT access_token FROM application_references WHERE application_id='${applicationId}'`,
  );
  const visitor = visitorPage.getByRole('main');
  await visitorPage.goto(`${webUrl}/application-references/${token}`);
  await visitor
    .getByText('Browser: how do they serve in your church?')
    .waitFor();
  await capture(visitorPage, 'reference-form');
  for (const [name, value] of [
    [/^Your role and church/, 'Pastor, Hope Church'],
    [/^How long and how/, 'Nine years, as her pastor'],
    [/^Your reference/, 'Browser: she sings in our choir.'],
  ])
    await visitor.getByRole('textbox', { name }).fill(value);
  await visitor
    .getByRole('combobox', { name: /^Do you recommend them/ })
    .selectOption({ label: 'Yes, strongly' });
  await visitor.getByRole('button', { name: 'Send reference' }).click();
  await visitor.getByText(/^Thank you\./).waitFor();
  assert.equal(await visitor.getByText('choir').count(), 0);
  await capture(visitorPage, 'reference-sent');

  await family.reload();
  await applicant.getByText('Received', { exact: true }).waitFor();
  assert.equal(
    await applicant.getByText('choir').count(),
    0,
    'the applicant does not read the reference',
  );
  await registrarPage.goto(
    `${webUrl}/enrollments?application=${applicationId}`,
  );
  const review = registrarPage.getByRole('dialog');
  await review.getByText('Browser: she sings in our choir.').waitFor();
  await review
    .getByText('Browser: she sings in our choir.')
    .scrollIntoViewIfNeeded();
  await registrarPage.screenshot({
    path: `${evidence}/registrar-reads-reference.png`,
  });
}
