import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type {
  EmailMessage,
  EmailProvider,
} from '../../src/modules/communications/email-provider.js';
import { runDispatchPass } from '../../src/modules/communications/dispatch-pass.js';
import {
  accountMailbox,
  approveLaunch,
  contextHeaders,
  createAccount,
  foundSite,
  giveOrganizationRole,
  openClass,
  platformOperator,
  publishAdultProgram,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';
import {
  ageProgramInvitationEmail,
  sendingDatabase,
} from './support/notification-email.js';

const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();
const on = (days: number) => inDays(days).slice(0, 10);

void test(
  'an organization chooses how people get into a program, and invites people who then join',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const database = 'becomuna_test_registration_policies';
    const api = await startDisposableApi({ database, app: mailbox.options });
    const mail: EmailMessage[] = [];
    let sent = 0;
    const provider: EmailProvider = {
      name: 'controlled',
      send(input) {
        sent += 1;
        if (input.text.includes('/program-invitations/')) mail.push(input);
        return Promise.resolve({
          state: 'accepted',
          provider: 'controlled',
          reference: `controlled-invitation-${sent}`,
        });
      },
    };
    const sender = sendingDatabase(api.database);
    const send = () =>
      runDispatchPass(sender, {
        provider,
        origin: 'https://app.example.test',
        notifications: {
          sender: 'notify@example.test',
          origin: 'https://app.example.test',
        },
        limit: 100,
      });
    try {
      const { client } = api;
      const account = (name: string) =>
        createAccount(api, mailbox, {
          email: `${name.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName: name,
          familyName: 'Rivera',
        });
      type Person = Awaited<ReturnType<typeof account>>;
      const as = (session: { credential?: string | null } | null) =>
        api.credentials.replace(session?.credential ?? '');
      const ok = <T>(
        step: string,
        result: { response: Response; data?: T; error?: unknown },
      ): T => {
        assert.equal(
          result.response.status,
          200,
          `${step}: ${JSON.stringify(result.error)}`,
        );
        return result.data as T;
      };
      const refused = (
        step: string,
        result: { response: Response; error?: unknown },
        status: number,
        words = /./,
      ) => {
        assert.equal(
          result.response.status,
          status,
          `${step}: ${JSON.stringify(result.error)}`,
        );
        assert.match(JSON.stringify(result.error), words, step);
      };

      const ana = await account('Ana');
      const ben = await account('Ben');
      const founder = await foundSite(api, mailbox, {
        email: 'founder@example.test',
        siteName: 'Harbor Learning',
      });
      const { organizationId, operationId, siteId } = founder;
      const registrar = await account('Rosa');
      await approveLaunch(api, founder, await platformOperator(api));
      for (const { credential, personId } of [founder, registrar])
        await giveOrganizationRole(api, {
          organizationId,
          roleCode: 'registrar',
          administrator: founder,
          person: { credential: credential ?? '', personId },
        });
      as(founder);
      const program = await publishAdultProgram(api, {
        organizationId,
        siteId,
        title: 'Leadership Institute',
        key: 'policy',
        admission: 'direct',
      });
      const deploymentId = ok(
        'deployment by invitation',
        await client.POST('/api/v1/deployments', {
          headers: contextHeaders(organizationId),
          body: {
            operationId,
            offeringVersionId: program.offeringVersionId,
            name: 'Leadership Institute',
            startsAt: inDays(-1),
            endsAt: inDays(60),
            registrationPolicy: 'invitation',
            idempotencyKey: 'policy-deployment',
          },
        }),
      ).deploymentId;
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Leadership one',
        key: 'policy',
      });
      const path = { params: { path: { deploymentId } } };
      const readPolicy = () =>
        client.GET(
          '/api/v1/deployments/{deploymentId}/registration-policy',
          path,
        );
      const choose = (
        policy: 'open' | 'admission' | 'approval' | 'invitation',
        expectedRevision: number,
        reason?: string,
      ) =>
        client.PUT('/api/v1/deployments/{deploymentId}/registration-policy', {
          ...path,
          body: { policy, expectedRevision, ...(reason ? { reason } : {}) },
        });
      const access = (person: Person) =>
        client.GET('/api/v1/deployments/{deploymentId}/access', {
          params: {
            path: { deploymentId },
            query: { personId: person.personId },
          },
        });
      const enroll = (person: Person, key: string, placementReason?: string) =>
        client.POST('/api/v1/class-enrollments', {
          body: {
            classId,
            personId: person.personId,
            creditMode: 'noncredit',
            ...(placementReason ? { placementReason } : {}),
            idempotencyKey: `policy-${key}`,
          },
        });
      const publicOffering = async () => {
        as(null);
        return ok(
          'public page',
          await client.GET('/api/v1/public/programs/{programId}', {
            params: { path: { programId: program.programId } },
          }),
        ).offerings[0];
      };
      const listed = async () => {
        as(null);
        return ok(
          'public programs',
          await client.GET('/api/v1/public/programs', {
            params: { query: { search: 'Leadership Institute' } },
          }),
        ).items.length;
      };

      // -- The rule, chosen when the program was offered -----------------------
      as(registrar);
      const policy = ok('the rule', await readPolicy());
      assert.deepEqual(
        [policy.policy, policy.chosenHere, policy.revision],
        ['invitation', true, 1],
      );
      assert.ok(policy.history[0]?.chosenBy);
      as(ana);
      refused('a learner reads the rule', await readPolicy(), 404);
      refused('a learner chooses the rule', await choose('open', 1), 404);
      as(null);
      refused('signed out', await choose('open', 1), 401);
      const offering = await publicOffering();
      assert.deepEqual(
        [
          offering?.registrationPolicy,
          offering?.nextStep,
          offering?.registrationOpen,
        ],
        ['invitation', 'needs_invitation', false],
      );
      assert.equal(await listed(), 0, 'by invitation is not listed');

      // -- Nobody walks in -----------------------------------------------------
      as(ana);
      assert.equal(ok('access', await access(ana)).step, 'needs_invitation');
      refused('somebody else', await access(ben), 404);
      refused('registering', await enroll(ana, 'ana'), 422, /by invitation/);
      refused(
        'a reason of their own',
        await enroll(ana, 'ana', 'I would like to'),
        422,
        /by invitation/,
      );

      // -- Inviting ------------------------------------------------------------
      const invite = (people: { name: string; email: string }[], key: string) =>
        client.POST('/api/v1/deployments/{deploymentId}/invitations', {
          ...path,
          body: {
            people,
            message: 'We would love to have you.',
            expiresOn: on(14),
            idempotencyKey: `policy-${key}`,
          },
        });
      const list = (query: {
        status?: 'sent' | 'accepted' | 'joined' | 'withdrawn';
        limit?: number;
        cursor?: string;
      }) =>
        client.GET('/api/v1/deployments/{deploymentId}/invitations', {
          params: { path: { deploymentId }, query },
        });
      const summary = () =>
        client.GET(
          '/api/v1/deployments/{deploymentId}/invitations/summary',
          path,
        );
      const people = [
        { name: 'Ana Rivera', email: 'Ana@example.test' },
        { name: 'No Address', email: 'nowhere' },
        { name: 'Ben Rivera', email: 'ben@example.test' },
      ];
      refused('a learner invites', await invite(people, 'list'), 404);
      refused('a learner reads the list', await list({}), 403);
      refused('a learner reads the numbers', await summary(), 403);
      as(registrar);
      const results = ok('a list', await invite(people, 'list')).results;
      assert.deepEqual(
        results.map((row) => row.outcome),
        ['invited', 'not_valid', 'invited'],
      );
      assert.deepEqual(
        ok('the same list again', await invite(people, 'list')).results,
        results,
      );
      assert.deepEqual(
        ok('with another key', await invite(people, 'again')).results.map(
          (row) => row.outcome,
        ),
        ['already_invited', 'not_valid', 'already_invited'],
      );
      assert.equal(ok('the numbers', await summary()).sent, 2);
      const page = ok('one page', await list({ limit: 1 }));
      assert.equal(page.items.length, 1);
      assert.ok(page.nextCursor);
      const rest = ok(
        'the next page',
        await list({ limit: 1, cursor: page.nextCursor }),
      );
      assert.equal(rest.items.length, 1);
      assert.equal(rest.nextCursor, null);
      const invitations = [...page.items, ...rest.items];
      const of = (email: string) => {
        const found = invitations.find((row) => row.email === email);
        assert.ok(found, email);
        return found;
      };

      // -- The email and its page ----------------------------------------------
      assert.equal((await send()).guestInvitations?.accepted, 2);
      const letter = mail.find((message) => message.to === 'ana@example.test');
      assert.equal(letter?.subject, 'You are invited to Leadership Institute');
      assert.match(letter.text, /We would love to have you\./);
      const token = /program-invitations\/([0-9a-f-]{36})/.exec(
        letter.text,
      )?.[1];
      assert.ok(token);
      assert.equal(token, of('ana@example.test').linkToken);
      const open = (value: string) =>
        client.GET('/api/v1/public/program-invitations/{token}', {
          params: { path: { token: value } },
        });
      as(null);
      const shown = ok('the link', await open(token));
      assert.deepEqual(
        [shown.programName, shown.name, shown.status, shown.message],
        [
          'Leadership Institute',
          'Ana Rivera',
          'sent',
          'We would love to have you.',
        ],
      );
      const unknownInvitation = await open(randomUUID());
      assert.equal(unknownInvitation.response.status, 404);
      const invitationView = await open(token);
      assert.equal(invitationView.response.status, 200);

      // -- Accepting ----------------------------------------------------------
      const accept = (person: Person) =>
        client.POST('/api/v1/program-invitations/accept', {
          body: { token, personId: person.personId },
        });
      refused('signed out', await accept(ana), 401);
      as(ben);
      refused('a link passed on', await accept(ben), 422, /another email/);
      as(ana);
      const invited = ok('invited', await access(ana));
      assert.deepEqual(
        [invited.step, invited.invitationToken],
        ['accept_invitation', token],
      );
      refused('for somebody else', await accept(ben), 404);
      ok('accepted', await accept(ana));
      ok('accepted again', await accept(ana));
      assert.equal(ok('may register', await access(ana)).step, 'register');
      assert.equal(ok('joined', await enroll(ana, 'ana')).state, 'active');

      // -- Resending, withdrawing, declining -----------------------------------
      const ref = (email: string) => ({
        params: { path: { invitationId: of(email).invitationId } },
      });
      const resend = (email: string) =>
        client.POST('/api/v1/program-invitations/{invitationId}/resend', {
          ...ref(email),
          body: { expiresOn: on(30) },
        });
      const withdraw = (email: string) =>
        client.POST(
          '/api/v1/program-invitations/{invitationId}/withdraw',
          ref(email),
        );
      refused(
        'a learner sends it again',
        await resend('ben@example.test'),
        404,
      );
      refused(
        'a learner takes it back',
        await withdraw('ben@example.test'),
        404,
      );
      as(registrar);
      refused('just sent', await resend('ben@example.test'), 422, /just sent/);
      ageProgramInvitationEmail(api.database);
      ok('sent again', await resend('ben@example.test'));
      await send();
      assert.match(mail.at(-1)?.subject ?? '', /^Reminder: you are invited/);
      refused(
        'someone who joined',
        await withdraw('ana@example.test'),
        422,
        /already joined/,
      );
      const decline = (value: string) =>
        client.POST('/api/v1/public/program-invitations/{token}/decline', {
          params: { path: { token: value } },
        });
      const benToken = of('ben@example.test').linkToken ?? '';
      as(null);
      const unknownDecline = await decline(randomUUID());
      assert.equal(unknownDecline.response.status, 404);
      const declinedInvitation = await decline(benToken);
      assert.equal(declinedInvitation.response.status, 200);
      assert.equal(declinedInvitation.data?.status, 'declined');
      as(registrar);
      refused('taking back a no', await withdraw('ben@example.test'), 422);
      ok('invited anew', await invite([people[2]!], 'ben-again'));
      const anew = ok('the open ones', await list({ status: 'sent' })).items[0];
      assert.equal(anew?.email, 'ben@example.test');
      ok(
        'taken back',
        await client.POST(
          '/api/v1/program-invitations/{invitationId}/withdraw',
          { params: { path: { invitationId: anew.invitationId } } },
        ),
      );
      const numbers = ok('the numbers', await summary());
      assert.deepEqual(
        [numbers.joined, numbers.declined, numbers.withdrawn, numbers.sent],
        [1, 1, 1, 0],
      );
      const joined = ok('who joined', await list({ status: 'joined' })).items;
      assert.equal(joined[0]?.acceptedBy, 'Ana Rivera');

      // -- Staff place someone past the rule, on the record ---------------------
      refused(
        'without a reason',
        await enroll(ben, 'ben'),
        422,
        /with your reason/,
      );
      ok(
        'with a reason',
        await enroll(ben, 'ben', 'The director asked for it'),
      );
      const record = ok('the record', await readPolicy());
      assert.deepEqual(
        record.placements.map((row) => [row.name, row.policy, row.reason]),
        [['Ben Rivera', 'invitation', 'The director asked for it']],
      );

      // -- Another rule, with its history --------------------------------------
      refused('an old page', await choose('open', 0), 409);
      assert.equal(
        ok('open', await choose('open', 1, 'Places are left')).revision,
        2,
      );
      assert.equal(await listed(), 1, 'an open program is listed');
      assert.equal((await publicOffering())?.nextStep, 'register');
      as(registrar);
      refused(
        'inviting to an open program',
        await invite(people, 'open'),
        422,
        /Invitation only/,
      );
      ok('approval', await choose('approval', 2));
      const cleo = await account('Cleo');
      as(cleo);
      assert.equal(ok('asking', await access(cleo)).step, 'ask_for_place');
      refused('walking in', await enroll(cleo, 'cleo'), 422, /approves each/);
    } finally {
      await sender.close();
      await api.close();
    }
  },
);
