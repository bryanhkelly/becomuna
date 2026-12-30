import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const ada = '10000000-0000-4000-8000-000000001001';
const theo = '1000000d-0000-4000-8000-000000000070';
const teacherId = '10000000-0000-4000-8000-000000001003';
const classId = '10000013-0000-4000-8000-000000000001';
const sessionId = '10000013-0000-4000-8000-000000000007';
const runId = '10000013-0000-4000-8000-00000000000b';
const classTitle = 'Browser live algebra';

/**
 * A learner shares her record with a class teacher until a time and takes it
 * back; a second share runs out by itself. A guardian does the same for a
 * child, and is refused where the relationship does not cover instruction. The
 * teacher sees until when each record is shared with her. The learner then
 * joins the running online class, which nobody else can.
 */
export async function runJoinAndShareJourney({
  database,
  webUrl,
  evidence,
  openPage,
  openSession,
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
  const count = (statement) => psql('-qAt', '-c', statement);
  psql(
    '-q',
    '-f',
    fileURLToPath(
      new URL(
        '../packages/database/schema/fixtures/join_and_share_browser.sql',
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
  const teacher = await openSession('teacher');
  const headers = {
    'x-becomuna-organization': '10000000-0000-4000-8000-000000000013',
  };

  /** Who the teacher can read in this class; sharing is the only way in. */
  const readable = async () => {
    const roster = await teacher.client.GET(
      '/api/v1/classes/{classId}/roster',
      { headers, params: { path: { classId } } },
    );
    assert.ok(roster.data, JSON.stringify(roster.error));
    return roster.data.items.map((item) => item.personId);
  };
  const takeBackName = new RegExp(`^Take back access from .*${classTitle}$`);
  const share = async (page) => {
    const main = page.getByRole('main');
    const choice = main.getByRole('combobox', { name: /^Teacher/ });
    const option = choice.getByRole('option').filter({ hasText: classTitle });
    await choice.selectOption({ label: (await option.textContent()) ?? '' });
    await main.getByLabel(/^Share until/).fill(
      await page.evaluate(() => {
        const at = new Date(Date.now() + 7 * 86_400_000);
        at.setMinutes(at.getMinutes() - at.getTimezoneOffset());
        return at.toISOString().slice(0, 16);
      }),
    );
    await main.getByRole('button', { name: 'Share record' }).click();
    await main.getByRole('button', { name: takeBackName }).waitFor();
  };
  const takeBack = async (page) => {
    const main = page.getByRole('main');
    await main.getByRole('button', { name: takeBackName }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Take back', exact: true })
      .click();
    await main.getByText('Taken back', { exact: true }).first().waitFor();
    assert.equal(
      await main.getByRole('button', { name: takeBackName }).count(),
      0,
    );
  };

  // The learner shares, the teacher can read her, and taking it back ends it.
  assert.deepEqual(await readable(), []);
  const learner = await openPage('learner-harbor');
  const own = learner.getByRole('main');
  const openSharing = async () => {
    await visit(learner, '/learning?section=records');
    await own.getByRole('button', { name: /^Sharing with teachers/ }).click();
  };
  await openSharing();
  await share(learner);
  assert.deepEqual(await readable(), [ada]);
  // The teacher's roster says until when; without a share it lists nobody.
  const staff = await openPage('teacher');
  const roster = staff.getByRole('main');
  const rosterPath = `/teaching/classes/${classId}?view=roster`;
  await visit(staff, rosterPath);
  await roster.getByText(/^Shared with you until /).waitFor();
  assert.equal(await roster.getByText(/^Shared with you until /).count(), 1);
  await capture(staff, 'teacher', 'record-sharing-teacher');
  await capture(learner, 'learner', 'record-sharing-learner');
  await takeBack(learner);
  assert.deepEqual(await readable(), []);
  await visit(staff, rosterPath);
  await roster.getByText('No one is on this roster yet').waitFor();

  // A share that has run out gives nothing and has nothing to take back.
  await share(learner);
  assert.deepEqual(await readable(), [ada]);
  psql(
    '-q',
    '-c',
    `UPDATE individual_access_grants g
        SET valid_from=now()-interval '2 hours',valid_to=now()-interval '1 hour'
       FROM entity_refs r
      WHERE r.id=g.scope_id AND r.class_id='${classId}'
        AND g.subject_id='${ada}' AND g.revoked_at IS NULL`,
  );
  assert.deepEqual(await readable(), []);
  await openSharing();
  await own.getByText('Ended', { exact: true }).waitFor();
  assert.equal(
    await own.getByRole('button', { name: takeBackName }).count(),
    0,
  );

  // The teacher cannot list or make shares of a learner's record.
  const listed = await teacher.client.GET(
    '/api/v1/learners/{learnerId}/record-shares',
    { headers, params: { path: { learnerId: ada } } },
  );
  assert.equal(listed.response.status, 404);

  // A guardian whose relationship covers instruction does the same for a child.
  const guardian = await openPage('guardian');
  const family = guardian.getByRole('main');
  await visit(guardian, `/family?learnerId=${theo}&section=sharing`);
  await share(guardian);
  assert.deepEqual(await readable(), [theo]);
  await capture(guardian, 'guardian', 'record-sharing-guardian');
  await takeBack(guardian);
  assert.deepEqual(await readable(), []);
  // For Ada, Ruth may read academic records only.
  await visit(guardian, `/family?learnerId=${ada}&section=sharing`);
  await family.getByText(/does not cover instruction/).waitFor();
  assert.equal(
    await family.getByRole('button', { name: 'Share record' }).count(),
    0,
  );
  assert.equal(
    count(
      `SELECT count(*) FROM individual_access_grants g JOIN entity_refs r ON r.id=g.scope_id
        WHERE r.class_id='${classId}' AND g.grantee_id='${teacherId}'
          AND g.revoked_at IS NULL AND g.valid_to>now()`,
    ),
    '0',
    'no share is left in force',
  );

  // Before the teacher starts, the class explains itself instead of offering Join class.
  const classPath = `/learning/classes/${classId}`;
  const join = own.getByRole('button', { name: 'Join class', exact: true });
  await visit(learner, classPath);
  await own
    .getByRole('region', { name: 'Online class' })
    .getByText(/nothing online you can join yet/)
    .waitFor();
  assert.equal(await join.count(), 0);
  const calendarPath = `/calendar/learning/${sessionId}`;
  await visit(learner, calendarPath);
  await learner.getByText(/nothing online you can join yet/).waitFor();
  assert.equal(
    await learner.getByRole('button', { name: 'Join class' }).count(),
    0,
  );

  // With a room and no live class, the class and the calendar lead to the room.
  const room = await teacher.client.POST(
    '/api/v1/class-sessions/{occurrenceId}/native-media',
    { headers, params: { path: { occurrenceId: sessionId } } },
  );
  assert.ok(room.response.ok, JSON.stringify(room.error));
  const roomOpens = () =>
    own.getByRole('button', { name: 'Join meeting', exact: true }).waitFor();
  await visit(learner, classPath);
  await join.waitFor();
  await capture(learner, 'learner', 'online-class-learner');
  await join.click();
  await roomOpens();
  await visit(learner, calendarPath);
  await learner
    .getByRole('button', { name: 'Join class', exact: true })
    .click();
  await roomOpens();

  // Once the teacher starts it, Join class leads to the live class instead,
  // with the room beside it. It needs no pairing code or classroom device.
  psql(
    '-q',
    '-c',
    `INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at)
     VALUES('${runId}','${sessionId}','online_live','${teacherId}','running',now())`,
  );
  const connectPath = `/learning/classroom-connect?run=${runId}`;
  // The app writes ids in its addresses in their short form.
  const shortRunId = Buffer.from(runId.replaceAll('-', ''), 'hex').toString(
    'base64url',
  );
  const enter = own.getByRole('link', { name: 'Join class', exact: true });
  const atClassroom = () =>
    learner.waitForURL(
      (url) =>
        url.pathname === '/learning/classroom-connect' &&
        [runId, shortRunId].includes(url.searchParams.get('run')),
    );
  const connections = (condition = '') =>
    count(
      `SELECT count(*) FROM session_device_connections
        WHERE run_id='${runId}' AND disconnected_at IS NULL ${condition}`,
    );
  await visit(learner, calendarPath);
  await learner
    .getByRole('button', { name: 'Join class', exact: true })
    .click();
  await atClassroom();
  await visit(learner, classPath);
  await enter.waitFor();
  await own.getByRole('button', { name: 'Open video', exact: true }).waitFor();
  await capture(learner, 'learner', 'online-class-live');
  await enter.click();
  await atClassroom();
  await join.click();
  await own.getByText('Recent device contact confirmed.').waitFor();
  assert.equal(connections('AND last_contact_at IS NOT NULL'), '1');
  await learner.reload();
  await own.getByText('Recent device contact confirmed.').waitFor();
  await capture(learner, 'learner', 'online-class-connected');
  await own
    .getByRole('button', { name: 'Leave classroom', exact: true })
    .click();
  await join.waitFor();
  assert.equal(connections(), '0');

  // A guardian has no learning workspace, so the address opens nothing.
  await visit(guardian, connectPath);
  await family.getByText('Workspace unavailable').waitFor();
  assert.equal(
    await family.getByRole('button', { name: 'Join class' }).count(),
    0,
  );

  for (const [persona, destination] of [
    ['learner-harbor', '/learning?section=records'],
    ['guardian', '/family'],
    ['teacher', '/teaching/classes/:classId?view=roster'],
    ['learner-harbor', '/learning/classes/:classId'],
    ['learner-harbor', '/calendar'],
    ['learner-harbor', '/learning/classroom-connect'],
  ]) {
    coverage.push({ persona, destination, check: 'join-and-share' });
    visited.add(destination);
  }
  process.stdout.write('Join and share browser journeys passed.\n');
}
