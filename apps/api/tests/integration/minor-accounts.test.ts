import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  createAccount,
  offerProgram,
  openClass,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const HARBOR = 'f1000000-0000-4000-8000-000000000006';
const HARBOR_ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';
const PARENT = 'rosa@example.test';

function yearsAgo(years: number) {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date.toISOString().slice(0, 10);
}

void test(
  'a parent opens a child account and approves the programs a teenager joins',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_minor_accounts',
      app: mailbox.options,
    });
    try {
      const { client, signIn } = api;
      const read = api.database.read;
      const as = (session: { credential?: string | null }) =>
        api.credentials.replace(session.credential ?? '');
      const status = async (sent: Promise<{ response: Response }>) =>
        (await sent).response.status;
      const signUp = (birthDate: string, guardianEmail?: string) =>
        client.POST('/api/v1/account-signups', {
          body: {
            email: 'teo@example.test',
            givenName: 'Teo',
            familyName: 'Ortiz',
            purpose: 'personal',
            birthDate,
            ...(guardianEmail ? { guardianEmail } : {}),
          },
        });
      const ask = (birthDate: string, givenName = 'Mia') =>
        client.POST('/api/v1/child-account-requests', {
          body: { givenName, birthDate, guardianEmail: PARENT },
        });

      await signIn('staff-a');
      const { deploymentId } = await offerProgram(api, {
        operationId: HARBOR,
        title: 'Robotics',
        key: 'robotics',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Robotics on Mondays',
        key: 'robotics-class',
      });

      // Nobody under 13 signs up, a teenager names a parent who is not
      // themself, and an adult names nobody.
      api.credentials.replace('');
      assert.equal(await status(signUp(yearsAgo(9), PARENT)), 422);
      assert.equal(await status(signUp(yearsAgo(15))), 422);
      assert.equal(await status(signUp(yearsAgo(15), 'Teo@example.test')), 422);
      assert.equal(await status(signUp(yearsAgo(30), PARENT)), 422);

      // A child gives a first name, a birth date and a parent's email. Asking
      // twice answers the same and emails once.
      assert.equal(await status(ask(yearsAgo(14))), 422);
      assert.equal(await status(ask(yearsAgo(9))), 202);
      assert.equal(await status(ask(yearsAgo(9))), 202);
      assert.equal(await status(ask(yearsAgo(8), 'Nia')), 202);
      await mailbox.codeFor('');
      const asked = mailbox.sent.filter((message) => message.to === PARENT);
      assert.deepEqual(
        asked.map((message) => message.subject),
        [
          'Mia needs your approval on Becomuna',
          'Nia needs your approval on Becomuna',
        ],
      );
      assert.equal(
        read("SELECT count(*) FROM persons WHERE given_name='Mia'"),
        '0',
      );

      const teen = await createAccount(api, mailbox, {
        email: 'teo@example.test',
        purpose: 'personal',
        givenName: 'Teo',
        familyName: 'Ortiz',
        birthDate: yearsAgo(15),
        guardianEmail: 'rosq@example.test',
      });
      await mailbox.codeFor('');
      assert.match(mailbox.sent.at(-1)?.text ?? '', /cannot join a program/);

      // The teenager corrects the mistyped address. The new one gets one email,
      // and only a parent who is not the teenager can be named.
      const parentRequest = async () =>
        (await client.GET('/api/v1/me/parent-request')).data?.request;
      const correct = (guardianEmail: string) =>
        client.PUT('/api/v1/me/parent-request', { body: { guardianEmail } });
      const toParent = () =>
        mailbox.sent.filter(
          (message) => message.to === PARENT && /Teo/.test(message.subject),
        ).length;
      as(teen);
      assert.deepEqual(await parentRequest(), {
        guardianEmail: 'rosq@example.test',
        declined: false,
      });
      assert.equal(await status(correct('Teo@example.test')), 422);
      assert.equal(await status(correct('Rosa@example.test')), 200);
      await mailbox.codeFor('');
      assert.equal(toParent(), 1);
      assert.equal((await parentRequest())?.guardianEmail, PARENT);

      // The teenager cannot apply, become an adult, or decide for themself.
      const apply = (key: string) =>
        client.POST('/api/v1/applications', {
          body: { deploymentId, personId: teen.personId, idempotencyKey: key },
        });
      const approvals = async () =>
        (await client.GET('/api/v1/me/program-approvals')).data;
      const requestProgram = (id = deploymentId) =>
        client.PUT('/api/v1/me/program-approvals/programs/{deploymentId}', {
          params: { path: { deploymentId: id } },
        });
      const decideProgram = (
        approvalId: string,
        decision: 'approved' | 'declined',
      ) =>
        client.PUT('/api/v1/me/program-approvals/{approvalId}/decision', {
          params: { path: { approvalId } },
          body: { decision },
        });
      as(teen);
      const refused = await apply('teo-early');
      assert.equal(refused.response.status, 422);
      assert.match(
        JSON.stringify(refused.error),
        /parent or guardian must approve this program/,
      );
      assert.equal(
        await status(
          client.PUT('/api/v1/me/birth-date', {
            body: { birthDate: '1990-01-01' },
          }),
        ),
        409,
      );
      assert.equal((await requestProgram()).data?.state, 'waiting');
      const own = await approvals();
      assert.equal(own?.needsApproval, true);
      assert.equal(own?.guardianLinked, false);
      // A class names its program only to a minor who may see it.
      const ofClass = async () =>
        (
          await client.GET('/api/v1/me/program-approvals', {
            params: { query: { classId } },
          })
        ).data?.classDeploymentId;
      assert.equal(await ofClass(), deploymentId);
      const approvalId = own?.items[0]?.approvalId ?? '';
      assert.equal(await status(decideProgram(approvalId, 'approved')), 404);

      const requests = async () =>
        (await client.GET('/api/v1/me/guardian-requests')).data?.items ?? [];
      const decide = (
        requestId: string,
        body: {
          decision: 'approved' | 'declined';
          relationship?: 'parent';
          familyName?: string;
        },
      ) =>
        client.PUT('/api/v1/me/guardian-requests/{requestId}/decision', {
          params: { path: { requestId } },
          body,
        });
      const childRequest = read(
        "SELECT id FROM guardian_requests WHERE given_name='Mia'",
      );
      // Someone else sees and decides nothing.
      const stranger = await createAccount(api, mailbox, {
        email: 'stranger@example.test',
        purpose: 'personal',
        givenName: 'Sam',
        familyName: 'Stranger',
      });
      as(stranger);
      assert.deepEqual(await requests(), []);
      assert.equal(await parentRequest(), null);
      assert.equal(await status(correct('someone@example.test')), 422);
      assert.equal(
        await status(
          decide(childRequest, {
            decision: 'approved',
            relationship: 'parent',
            familyName: 'Ortiz',
          }),
        ),
        404,
      );
      assert.equal((await approvals())?.needsApproval, false);
      assert.equal(await ofClass(), null);
      assert.equal(await status(requestProgram()), 422);

      const guardians = async () =>
        (await client.GET('/api/v1/me/guardians')).data?.items ?? [];
      const remove = (authorityId: string) =>
        client.POST('/api/v1/guardian-authorities/{authorityId}/revocation', {
          params: { path: { authorityId } },
        });

      // The teenager asks someone who declines, then asks them again.
      as(teen);
      assert.equal(await status(correct('stranger@example.test')), 200);
      as(stranger);
      const misdirected = (await requests())[0];
      assert.equal(misdirected?.givenName, 'Teo');
      assert.equal(
        await status(decide(misdirected.requestId, { decision: 'declined' })),
        200,
      );
      as(teen);
      assert.equal((await parentRequest())?.declined, true);

      // Asked again, the stranger approves and so becomes the parent. The
      // teenager sees who it is and removes them; what they approved waits for
      // a real parent, and their old answer gives nothing back.
      assert.deepEqual(await guardians(), []);
      assert.equal(await status(correct('stranger@example.test')), 200);
      as(stranger);
      const mistaken = (await requests())[0]?.requestId ?? '';
      const claim = () =>
        decide(mistaken, { decision: 'approved', relationship: 'parent' });
      assert.equal(await status(claim()), 200);
      assert.equal(await status(decideProgram(approvalId, 'approved')), 200);
      as(teen);
      const wrong = (await guardians())[0];
      assert.equal(wrong?.familyName, 'Stranger');
      assert.equal(wrong.confirmed, false);
      assert.equal(wrong.removable, true);
      assert.equal(await parentRequest(), null);
      await signIn('outsider');
      assert.equal(await status(remove(wrong.authorityId)), 404);
      // The school has nothing to do with them until they apply.
      await signIn('staff-a');
      assert.equal(await status(remove(wrong.authorityId)), 404);
      as(teen);
      const removed = await remove(wrong.authorityId);
      assert.equal(removed.response.status, 200);
      assert.deepEqual((await remove(wrong.authorityId)).data, removed.data);
      assert.deepEqual(await guardians(), []);
      assert.equal((await approvals())?.guardianLinked, false);
      assert.equal((await approvals())?.items[0]?.state, 'waiting');
      assert.equal(await status(apply('teo-stranger')), 422);
      assert.deepEqual(await parentRequest(), {
        guardianEmail: 'stranger@example.test',
        declined: true,
      });
      as(stranger);
      assert.equal(await status(claim()), 200);
      assert.equal(await status(decideProgram(approvalId, 'approved')), 404);
      assert.deepEqual((await approvals())?.items, []);
      // The teenager asks the parent again. Repeating it emails nobody.
      as(teen);
      assert.equal(await status(correct(PARENT)), 200);
      assert.equal(await status(correct(PARENT)), 200);
      await mailbox.codeFor('');
      assert.equal(toParent(), 2);
      assert.equal((await parentRequest())?.declined, false);
      as(stranger);
      assert.deepEqual(await requests(), []);

      // The parent signs up with that address and finds all three.
      const parent = await createAccount(api, mailbox, {
        email: PARENT,
        purpose: 'family',
        givenName: 'Rosa',
        familyName: 'Ortiz',
      });
      as(parent);
      const waiting = await requests();
      assert.deepEqual(
        waiting.map((item) => [item.givenName, item.hasAccount]).sort(),
        [
          ['Mia', false],
          ['Nia', false],
          ['Teo', true],
        ],
      );
      const idOf = (name: string) =>
        waiting.find((item) => item.givenName === name)?.requestId ?? '';
      // Not the teenager's parent until they say so.
      assert.equal(await status(decideProgram(approvalId, 'approved')), 404);
      assert.equal(
        (await decide(idOf('Nia'), { decision: 'declined' })).data?.decision,
        'declined',
      );
      assert.equal(
        read("SELECT count(*) FROM guardian_requests WHERE given_name='Nia'"),
        '0',
      );
      const approved = await decide(idOf('Mia'), {
        decision: 'approved',
        relationship: 'parent',
        familyName: 'Ortiz',
      });
      assert.equal(approved.response.status, 200);
      const childId = approved.data?.personId ?? '';
      assert.equal(
        (
          await decide(idOf('Teo'), {
            decision: 'approved',
            relationship: 'parent',
          })
        ).data?.personId,
        teen.personId,
      );

      // The child signs in with the username and password the parent chose.
      const setSignIn = (
        personId: string,
        username: string,
        accessCode = 'Mia-Access-2026!',
      ) =>
        client.PUT('/api/v1/me/child-sign-ins/{personId}', {
          params: { path: { personId } },
          body: { username, accessCode },
        });
      const closeSignIn = (personId: string) =>
        client.DELETE('/api/v1/me/child-sign-ins/{personId}', {
          params: { path: { personId } },
        });
      const enter = (email: string, accessCode: string) =>
        client.POST('/api/v1/auth/sessions', { body: { email, accessCode } });
      assert.equal(await status(setSignIn(childId, 'mia@example.test')), 400);
      assert.equal(
        (await setSignIn(childId, 'Mia.Ortiz')).data?.username,
        'mia.ortiz',
      );
      assert.equal(await status(setSignIn(teen.personId, 'teo.o')), 409);
      as(stranger);
      assert.equal(await status(setSignIn(childId, 'mia.ortiz')), 404);
      assert.equal(await status(closeSignIn(childId)), 404);
      api.credentials.replace('');
      const child = await enter('MIA.Ortiz', 'Mia-Access-2026!');
      assert.equal(child.response.status, 201, JSON.stringify(child.error));
      assert.equal(child.data?.personId, childId);
      assert.ok(child.data);

      // A child approves nothing, and cannot take their sign-in elsewhere.
      as(child.data);
      assert.equal((await approvals())?.needsApproval, true);
      assert.equal(await status(decideProgram(approvalId, 'approved')), 404);
      // Nor do they remove the parent who holds their sign-in.
      const keeper = (await guardians())[0];
      assert.equal(keeper?.givenName, 'Rosa');
      assert.equal(keeper.removable, false);
      assert.equal(await status(remove(keeper.authorityId)), 404);

      // A new password ends the child's session; turning it off blocks entry.
      as(parent);
      assert.deepEqual(
        (await client.GET('/api/v1/me/child-sign-ins')).data?.items.map(
          (item) => [
            item.givenName,
            item.username,
            item.managesOwn,
            item.active,
          ],
        ),
        [
          ['Mia', 'mia.ortiz', false, true],
          ['Teo', null, true, true],
        ],
      );
      assert.equal(
        await status(setSignIn(childId, 'mia.ortiz', 'Mia-Second-2026!')),
        200,
      );
      as(child.data);
      assert.equal(
        await status(client.GET('/api/v1/me/program-approvals')),
        401,
      );
      as(parent);
      assert.equal((await closeSignIn(childId)).data?.closed, true);
      api.credentials.replace('');
      assert.equal(await status(enter('mia.ortiz', 'Mia-Second-2026!')), 401);

      // The parent declines the program, the teenager asks again, and after
      // the parent approves the teenager applies.
      as(parent);
      assert.equal((await approvals())?.items[0]?.own, false);
      assert.equal(await status(decideProgram(approvalId, 'declined')), 200);
      as(teen);
      assert.equal(await status(apply('teo-declined')), 422);
      assert.equal((await requestProgram()).data?.state, 'waiting');
      as(parent);
      assert.equal(await status(decideProgram(approvalId, 'approved')), 200);
      as(teen);
      assert.equal((await approvals())?.guardianLinked, true);
      // Once a parent has agreed, the teenager cannot name another.
      assert.equal(await parentRequest(), null);
      assert.equal(await status(correct('other@example.test')), 422);
      const applied = await apply('teo-approved');
      assert.equal(applied.response.status, 200, JSON.stringify(applied.error));
      // The school receives the birth date the teenager gave.
      assert.equal(
        read(
          `SELECT birth_date FROM person_operation_profiles WHERE person_id='${teen.personId}'`,
        ),
        yearsAgo(15),
      );

      // Now that the teenager applied, the school can end the link too. The
      // teenager asks the same parent again, who is then listed once.
      const queue = async () =>
        (
          await client.GET(
            '/api/v1/organizations/{organizationId}/guardian-declarations',
            { params: { path: { organizationId: HARBOR_ORGANIZATION } } },
          )
        ).data?.items ?? [];
      await signIn('staff-a');
      const declared = (await queue())[0];
      assert.equal(declared?.learnerId, teen.personId);
      assert.equal(await status(remove(declared.authorityId)), 200);
      assert.deepEqual(await queue(), []);
      as(teen);
      assert.deepEqual(await guardians(), []);
      assert.equal(await status(correct(PARENT)), 200);
      as(parent);
      const again = (await requests())[0]?.requestId ?? '';
      assert.equal(
        await status(
          decide(again, { decision: 'approved', relationship: 'parent' }),
        ),
        200,
      );
      assert.equal(
        (await client.GET('/api/v1/me/child-sign-ins')).data?.items.length,
        2,
      );

      // Once the school confirms them, only the school removes them.
      await signIn('staff-a');
      const confirmedId = randomUUID();
      const declarationId = (await queue())[0]?.declarationId ?? '';
      assert.equal(
        await status(
          client.POST(
            '/api/v1/organizations/{organizationId}/guardian-declarations/{declarationId}/confirmation',
            {
              params: {
                path: { organizationId: HARBOR_ORGANIZATION, declarationId },
              },
              body: { authorityId: confirmedId, scope: { enrollment: true } },
            },
          ),
        ),
        200,
      );
      as(teen);
      assert.deepEqual(
        (await guardians()).map((item) => [item.confirmed, item.removable]),
        [[true, false]],
      );
      assert.equal(await status(remove(confirmedId)), 404);

      // The school removes the parent who holds a child's sign-in: the
      // password that parent chose stops working.
      as(parent);
      assert.equal(
        await status(setSignIn(childId, 'mia.ortiz', 'Mia-Third-2026!')),
        200,
      );
      assert.equal(
        await status(
          client.POST('/api/v1/applications', {
            body: {
              deploymentId,
              personId: childId,
              idempotencyKey: 'mia-robotics',
            },
          }),
        ),
        200,
      );
      await signIn('staff-a');
      const childLink = (await queue())[0];
      assert.equal(childLink?.learnerId, childId);
      assert.equal(await status(remove(childLink.authorityId)), 200);
      api.credentials.replace('');
      assert.equal(await status(enter('mia.ortiz', 'Mia-Third-2026!')), 401);

      // Signed out, every read and command is refused, and the app role reads
      // neither table.
      api.credentials.replace('');
      for (const sent of [
        client.GET('/api/v1/me/guardian-requests'),
        client.GET('/api/v1/me/parent-request'),
        client.GET('/api/v1/me/guardians'),
        remove(confirmedId),
        correct('other@example.test'),
        client.GET('/api/v1/me/child-sign-ins'),
        client.GET('/api/v1/me/program-approvals'),
        requestProgram(),
      ])
        assert.equal(await status(sent), 401);
      for (const table of ['guardian_requests', 'program_approvals'])
        assert.throws(() =>
          read(
            `BEGIN; SET LOCAL ROLE becomuna_app; SELECT count(*) FROM ${table}; COMMIT;`,
          ),
        );
    } finally {
      await api.close();
    }
  },
);
