import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { EmailProvider } from '../../src/modules/communications/email-provider.js';
import { runDispatchPass } from '../../src/modules/communications/dispatch-pass.js';
import {
  accountMailbox,
  approveLaunch,
  contextHeaders,
  createAccount,
  foundSite,
  giveOrganizationRole,
  platformOperator,
  publishAdultProgram,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';
import { sendingDatabase } from './support/notification-email.js';

const appOrigin = 'https://app.example.test';
const inHours = (hours: number) =>
  new Date(Date.now() + hours * 3_600_000).toISOString();
const dayOf = (hours: number) => inHours(hours).slice(0, 10);

void test(
  'a stranger finds a program, asks about it and comes to an event, and staff see where they came from and follow up',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_program_interest',
      publicAppOrigin: appOrigin,
      app: mailbox.options,
    });
    const sender = sendingDatabase(api.database);
    try {
      const { client } = api;
      const as = (session?: { credential?: string | null }) =>
        api.credentials.replace(session?.credential ?? '');
      const ok = <T>(
        step: string,
        result: { response: Response; data?: T; error?: unknown },
        status = 200,
      ): T => {
        assert.equal(
          result.response.status,
          status,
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
        assert.equal(result.response.status, status, step);
        assert.match(JSON.stringify(result.error), words, step);
      };
      const account = (name: string) =>
        createAccount(api, mailbox, {
          email: `${name.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName: name,
          familyName: 'Rivera',
        });

      const ana = await account('Ana');
      const founder = await foundSite(api, mailbox, {
        email: 'founder@example.test',
        siteName: 'Hayward Learning',
      });
      const { organizationId, operationId, siteId } = founder;
      const rosa = await account('Rosa');
      await approveLaunch(api, founder, await platformOperator(api));
      for (const { credential, personId } of [founder, rosa])
        await giveOrganizationRole(api, {
          organizationId,
          roleCode: 'registrar',
          administrator: founder,
          person: { credential: credential ?? '', personId },
        });
      as(founder);
      const { programId, offeringVersionId } = await publishAdultProgram(api, {
        organizationId,
        siteId,
        title: 'Community Health Worker',
        key: 'interest',
      });
      const { deploymentId } = ok(
        'deployment',
        await client.POST('/api/v1/deployments', {
          headers: contextHeaders(organizationId),
          body: {
            operationId,
            offeringVersionId,
            name: 'Community Health Worker',
            startsAt: inHours(18 * 24),
            endsAt: inHours(90 * 24),
            idempotencyKey: 'interest-deployment',
          },
        }),
      );
      const applicationDates = (opensAt: string, revision: number) => {
        as(rosa);
        return client.PUT(
          '/api/v1/deployments/{deploymentId}/application-dates',
          {
            params: { path: { deploymentId } },
            body: {
              opensAt,
              closesAt: inHours(30 * 24),
              expectedRevision: revision,
            },
          },
        );
      };
      ok('applications open later', await applicationDates(inHours(24), 0));

      const eventAt = async (
        title: string,
        visibility: 'public' | 'members',
      ) => {
        as(founder);
        const eventId = randomUUID();
        const headers = contextHeaders(organizationId);
        const created = await client.PUT(
          '/api/v1/organization-events/{eventId}',
          {
            headers,
            params: { path: { eventId } },
            body: {
              operationId,
              title,
              purpose: 'recruitment',
              visibility,
              startsAt: inHours(72),
              endsAt: inHours(73),
              timezone: 'America/Los_Angeles',
            },
          },
        );
        assert.ok(created.response.ok, JSON.stringify(created.error));
        const published = await client.POST(
          '/api/v1/organization-events/{eventId}/publication',
          {
            headers,
            params: { path: { eventId } },
            body: { expectedRevision: created.data?.revision ?? 1 },
          },
        );
        assert.ok(published.response.ok, JSON.stringify(published.error));
        return eventId;
      };
      const eventId = await eventAt('Information session', 'public');
      const privateEventId = await eventAt('For members', 'members');

      // -- A visitor who is not signed in ------------------------------------------
      as();
      const found = ok(
        'search',
        await client.GET('/api/v1/public/programs', {
          params: { query: { search: 'health worker' } },
        }),
      ).items;
      assert.deepEqual(
        found.map((item) => [item.programId, item.openNow]),
        [[programId, false]],
      );
      assert.ok(found[0]?.nextStartsAt);
      assert.deepEqual(
        ok(
          'nothing',
          await client.GET('/api/v1/public/programs', {
            params: { query: { search: 'welding' } },
          }),
        ).items,
        [],
      );
      refused(
        'an unreadable page',
        await client.GET('/api/v1/public/programs', {
          params: { query: { limit: 0 } },
        }),
        400,
      );
      assert.equal(
        ok(
          'the page of an offering',
          await client.GET(
            '/api/v1/public/deployments/{deploymentId}/program',
            {
              params: { path: { deploymentId } },
            },
          ),
        ).programId,
        programId,
      );
      refused(
        'an unknown offering',
        await client.GET('/api/v1/public/deployments/{deploymentId}/program', {
          params: { path: { deploymentId: randomUUID() } },
        }),
        404,
      );
      const sitemap = await fetch(`${api.baseUrl}/public/sitemap.xml`);
      assert.equal(sitemap.status, 200);
      assert.ok(
        (await sitemap.text()).includes(
          `<loc>${appOrigin}/public/programs/${programId}</loc>`,
        ),
      );
      const path = { params: { path: { programId } } };
      const nowhere = { params: { path: { programId: randomUUID() } } };
      const contact = ok(
        'contact',
        await client.GET('/api/v1/public/programs/{programId}/contact', path),
      );
      assert.equal(contact.acceptsQuestions, true);
      assert.deepEqual(
        contact.events.map((event) => event.eventId),
        [eventId],
      );
      assert.doesNotMatch(JSON.stringify(contact), /Rosa|founder/i);
      refused(
        'contact of no program',
        await client.GET(
          '/api/v1/public/programs/{programId}/contact',
          nowhere,
        ),
        404,
      );

      const visit = (source?: string) =>
        client.POST('/api/v1/public/programs/{programId}/visits', {
          ...path,
          body: source ? { origin: { source, campaign: 'spring' } } : {},
        });
      ok('visit', await visit('Flyer'));
      ok('visit again', await visit('flyer'));
      ok('direct visit', await visit());
      refused(
        'visit of no program',
        await client.POST('/api/v1/public/programs/{programId}/visits', {
          ...nowhere,
          body: {},
        }),
        404,
      );

      const question = {
        name: 'Ana R',
        email: 'Ana@example.test',
        message: 'Is there childcare?\nI work days.',
        keepInformed: true,
        origin: { source: 'Flyer', campaign: 'spring' },
        idempotencyKey: 'ana-question',
      };
      const ask = (body: typeof question, target = path) =>
        client.POST('/api/v1/public/programs/{programId}/inquiries', {
          ...target,
          body,
        });
      const receipt = ok('question', await ask(question));
      assert.deepEqual(ok('the same again', await ask(question)), receipt);
      refused(
        'other words, same key',
        await ask({ ...question, message: 'Something else' }),
        409,
      );
      refused(
        'nothing asked',
        await ask({
          ...question,
          message: ' ',
          keepInformed: false,
          idempotencyKey: 'ana-nothing',
        }),
        422,
        /write a question or ask to be emailed/,
      );
      refused('no such program', await ask(question, nowhere), 404);

      const signUp = (event: string, email: string, key: string) =>
        client.POST('/api/v1/public/events/{eventId}/guests', {
          params: { path: { eventId: event } },
          body: { name: 'Ben', email, programId, idempotencyKey: key },
        });
      ok('sign up', await signUp(eventId, 'ben@example.test', 'ben-comes'));
      ok('again', await signUp(eventId, 'Ben@example.test', 'ben-comes-2'));
      refused(
        'an event for members',
        await signUp(privateEventId, 'ben@example.test', 'ben-members'),
        404,
      );

      // -- Email, with the role that sends it ----------------------------------------
      const mail: Parameters<EmailProvider['send']>[0][] = [];
      const deliver = async () => {
        mail.length = 0;
        await runDispatchPass(sender, {
          provider: {
            name: 'controlled',
            send: (message) => {
              mail.push(message);
              return Promise.resolve({
                state: 'accepted',
                provider: 'controlled',
                reference: randomUUID(),
              });
            },
          },
          origin: appOrigin,
          notifications: {
            sender: 'notify@example.test',
            origin: appOrigin,
            unsubscribeOrigin: 'https://api.example.test',
          },
          limit: 50,
        });
        return mail
          .filter(
            ({ to, subject }) =>
              /^(?:ana|ben)@/.test(to) && !/sign-in/.test(subject),
          )
          .map(({ to, subject }) => `${to}: ${subject}`)
          .sort();
      };
      assert.deepEqual(await deliver(), [
        'ana@example.test: We received your message about Community Health Worker',
        'ben@example.test: You signed up: Information session',
      ]);
      const received = mail.find(({ subject }) =>
        subject.startsWith('We received'),
      );
      assert.doesNotMatch(received?.text ?? '', /childcare|Ana R/);
      assert.deepEqual(await deliver(), []);
      ok('applications open', await applicationDates(inHours(-1), 1));
      assert.deepEqual(await deliver(), [
        'ana@example.test: Places are open: Community Health Worker',
      ]);

      // -- Staff ------------------------------------------------------------------------
      const list = (query: object = {}) =>
        client.GET('/api/v1/operations/{operationId}/prospects', {
          params: { path: { operationId }, query },
        });
      as(rosa);
      const notices = ok(
        'notices',
        await client.GET('/api/v1/me/notifications'),
      );
      assert.match(JSON.stringify(notices), /prospect\.inquiry\.received/);
      const asked = ok('who asked', await list()).items;
      assert.deepEqual(
        asked.map((item) => [
          item.email,
          item.kind,
          item.programTitle,
          item.source,
          item.status,
          item.mayFollow,
        ]),
        [
          [
            'ben@example.test',
            'event',
            'Community Health Worker',
            '',
            'new',
            true,
          ],
          [
            'ana@example.test',
            'question',
            'Community Health Worker',
            'flyer',
            'new',
            true,
          ],
        ],
      );
      const first = ok('one at a time', await list({ limit: 1 }));
      assert.equal(first.items.length, 1);
      assert.deepEqual(
        ok(
          'the next page',
          await list({ limit: 1, cursor: first.nextCursor ?? '' }),
        ).items.map((item) => item.email),
        ['ana@example.test'],
      );
      const prospectId = asked[1]?.prospectId ?? '';
      const target = { params: { path: { operationId, prospectId } } };
      const follow = (nextOn: string, key: string) =>
        client.POST(
          '/api/v1/operations/{operationId}/prospects/{prospectId}/follow-ups',
          {
            ...target,
            body: {
              kind: 'call',
              note: 'Told her about evening childcare.',
              status: 'contacted',
              nextOn,
              idempotencyKey: key,
            },
          },
        );
      refused(
        'a day that has passed',
        await follow(dayOf(-72), 'rosa-follow-0'),
        422,
        /today or a later day/,
      );
      const recorded = ok(
        'follow-up',
        await follow(dayOf(72), 'rosa-follow-1'),
      );
      assert.deepEqual(
        ok('once', await follow(dayOf(72), 'rosa-follow-1')),
        recorded,
      );
      const record = ok(
        'record',
        await client.GET(
          '/api/v1/operations/{operationId}/prospects/{prospectId}',
          target,
        ),
      );
      assert.equal(record.status, 'contacted');
      assert.equal(record.asked[0]?.message, question.message);
      assert.equal(record.followUps[0]?.authorName, 'Rosa Rivera');
      assert.deepEqual(
        ok('nobody new but Ben', await list({ show: 'new' })).items.map(
          (item) => item.email,
        ),
        ['ben@example.test'],
      );
      assert.deepEqual(
        ok('nothing due', await list({ show: 'due' })).items,
        [],
      );

      // Ana applies with the address she asked with.
      as(ana);
      const arrive = (offering: string) =>
        client.POST('/api/v1/me/program-arrivals', {
          body: { deploymentId: offering, origin: { source: 'newsletter' } },
        });
      ok('arrival', await arrive(deploymentId));
      refused('arrival nowhere', await arrive(randomUUID()), 404);
      const apply = async ({ personId }: { personId: string }) => {
        const { applicationId } = ok(
          'draft',
          await client.POST('/api/v1/application-drafts', {
            body: {
              deploymentId,
              personId,
              idempotencyKey: `${personId}-application`,
            },
          }),
        );
        ok(
          'details',
          await client.PUT('/api/v1/applications/{applicationId}/details', {
            params: { path: { applicationId } },
            body: {
              expectedRevision: 0,
              yearLevel: null,
              previousSchool: null,
              homeAddress: '1 Mission Boulevard',
              contactPhone: '555 0100',
              emergencyName: 'Sam Rivera',
              emergencyPhone: '555 0101',
              message: null,
              signedName: 'A Rivera',
            },
          }),
        );
        ok(
          'sent',
          await client.POST('/api/v1/applications/{applicationId}/submission', {
            params: { path: { applicationId } },
          }),
        );
      };
      await apply(ana);
      const reach = (from: string, to: string) =>
        client.GET('/api/v1/operations/{operationId}/program-reach', {
          params: { path: { operationId }, query: { from, to } },
        });
      const period = [dayOf(-48), dayOf(48)] as const;
      refused('an applicant reads no list', await list(), 404);
      refused(
        'nor a record',
        await client.GET(
          '/api/v1/operations/{operationId}/prospects/{prospectId}',
          target,
        ),
        404,
      );
      refused('nor writes', await follow(dayOf(72), 'ana-follow'), 404);
      refused('nor figures', await reach(...period), 404);
      as();
      refused('signed out', await list(), 401);
      refused('arrival signed out', await arrive(deploymentId), 401);

      as(rosa);
      assert.deepEqual(
        ok('still to join', await list()).items.map((item) => item.email),
        ['ben@example.test'],
      );
      assert.deepEqual(
        ok('everyone', await list({ show: 'all' })).items.map((item) => [
          item.email,
          item.applied,
        ]),
        [
          ['ben@example.test', false],
          ['ana@example.test', true],
        ],
      );
      refused(
        'days in the wrong order',
        await reach(period[1], period[0]),
        400,
      );
      const report = ok('figures', await reach(...period));
      assert.deepEqual(
        report.pages.map((page) => page.programId),
        [programId],
      );
      const figures = report.sources.map((row) => [
        row.source,
        row.campaign,
        row.visits,
        row.asked,
        row.applied,
        row.enrolled,
      ]);
      assert.deepEqual(figures, [
        // Ana first came by the flyer, so her application counts there.
        ['flyer', 'spring', 2, 1, 1, 0],
        ['', '', 1, 1, 0, 0],
      ]);

      // The link in the email stops this school's emails about programs.
      const token = /unsubscribe\/programs\/([a-f0-9-]{36})/.exec(
        received?.text ?? '',
      )?.[1];
      as();
      const stopped = await client.POST(
        '/api/v1/public/event-invitation-email-stops/{token}',
        { params: { path: { token: token ?? '' } } },
      );
      assert.ok(stopped.response.ok);
      as(rosa);
      assert.equal(
        ok(
          'record after stopping',
          await client.GET(
            '/api/v1/operations/{operationId}/prospects/{prospectId}',
            target,
          ),
        ).asked[0]?.updatesStopped,
        true,
      );

      // -- Somebody asks and applies before anybody answered -----------------------------
      const cleo = await account('Cleo');
      ok(
        'another question',
        await ask({
          ...question,
          name: 'Cleo R',
          email: 'cleo@example.test',
          keepInformed: false,
          idempotencyKey: 'cleo-question',
        }),
      );
      as(cleo);
      await apply(cleo);
      as(rosa);
      const unanswered = async () =>
        ok('not answered yet', await list({ show: 'new' })).items.map(
          (item) => item.email,
        );
      assert.ok((await unanswered()).includes('cleo@example.test'));
      const cleoId = ok('all', await list({ show: 'all' })).items.find(
        (item) => item.email === 'cleo@example.test',
      )?.prospectId;
      ok(
        'answered',
        await client.POST(
          '/api/v1/operations/{operationId}/prospects/{prospectId}/follow-ups',
          {
            params: { path: { operationId, prospectId: cleoId ?? '' } },
            body: {
              kind: 'email',
              note: 'Yes, in the next room.',
              status: 'contacted',
              idempotencyKey: 'cleo-answer',
            },
          },
        ),
      );
      assert.ok(!(await unanswered()).includes('cleo@example.test'));

      // -- A colleague is invited by email ----------------------------------------------
      const invite = () =>
        client.POST('/api/v1/organizations/{organizationId}/invitations', {
          headers: contextHeaders(organizationId),
          params: { path: { organizationId } },
          body: {
            assignmentId: randomUUID(),
            personId: randomUUID(),
            accountId: randomUUID(),
            grantId: randomUUID(),
            contactId: randomUUID(),
            givenName: 'Dov',
            familyName: 'Rivera',
            email: 'dov@example.test',
            roleCode: 'registrar',
            scopeKind: 'organization',
            scopeId: organizationId,
            emailInvitation: true,
          },
        });
      as(cleo);
      refused('an applicant invites nobody', await invite(), 404);
      as(founder);
      const invited = ok('invitation', await invite(), 201);
      assert.equal(invited.emailDelivery, 'accepted');
      const letter = mailbox.sent.find(({ to }) => to === 'dov@example.test');
      assert.ok(letter?.text.includes(invited.invitationCode));
      assert.match(
        letter?.text ?? '',
        /works until [A-Z][a-z]+ \d{1,2}, \d{4} at \d{1,2}:\d{2} [AP]M UTC\./,
      );
    } finally {
      await sender.close();
      await api.close();
    }
  },
);
