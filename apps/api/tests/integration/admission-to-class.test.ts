import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { runReminderPass } from '../../src/modules/communications/dispatch-pass.js';
import {
  accountMailbox,
  createAccount,
  approveLaunch,
  contextHeaders,
  foundSite,
  giveOrganizationRole,
  platformOperator,
  publishAdultProgram,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';
import {
  lapseSeatHold,
  sendingDatabase,
} from './support/notification-email.js';

void test(
  'an adult finds a free program, applies, writes with the registrar, is admitted, defers, waits for a seat and starts class',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_admission_to_class',
      app: mailbox.options,
    });
    try {
      const { client } = api;
      const read = api.database.read;
      const as = (session: { credential?: string | null }) =>
        api.credentials.replace(session.credential ?? '');
      const anyone = () => api.credentials.replace('');
      const account = (email: string, givenName: string) =>
        createAccount(api, mailbox, {
          email,
          purpose: 'personal',
          givenName,
          familyName: 'Rivera',
        });
      const maya = await account('maya@example.test', 'Maya');
      const noor = await account('noor@example.test', 'Noor');
      const omar = await account('omar@example.test', 'Omar');
      const mayaId = maya.personId;
      const noorId = noor.personId;
      const omarId = omar.personId;

      // A community learning site with an administrator and a registrar.
      const founder = await foundSite(api, mailbox, {
        email: 'founder@example.test',
        siteName: 'Hayward Learning',
      });
      const { organizationId, operationId, siteId } = founder;
      const registrar = await account('rosa@example.test', 'Rosa');
      await approveLaunch(api, founder, await platformOperator(api));
      for (const person of [
        { credential: founder.credential, personId: founder.personId },
        {
          credential: registrar.credential ?? '',
          personId: registrar.personId,
        },
      ])
        await giveOrganizationRole(api, {
          organizationId,
          roleCode: 'registrar',
          administrator: founder,
          person,
        });

      // A free program for adults that takes applications.
      as(founder);
      const program = await publishAdultProgram(api, {
        organizationId,
        siteId,
        title: 'Diabetes Management',
        key: 'diabetes',
      });
      const { programId } = program;
      const headers = contextHeaders(organizationId);
      const deployed = await client.POST('/api/v1/deployments', {
        headers,
        body: {
          operationId,
          offeringVersionId: program.offeringVersionId,
          name: 'Diabetes Management',
          startsAt: new Date(Date.now() - 86_400_000).toISOString(),
          endsAt: new Date(Date.now() + 60 * 86_400_000).toISOString(),
          idempotencyKey: 'diabetes-deployment',
        },
      });
      assert.equal(
        deployed.response.status,
        200,
        JSON.stringify(deployed.error),
      );
      const deploymentId = deployed.data?.deploymentId ?? '';
      const placed = await client.POST('/api/v1/classes', {
        body: {
          deploymentId,
          title: 'Living well with diabetes',
          deliveryMode: 'self_paced',
          sessionCount: 0,
          capacity: 1,
          startsAt: new Date(Date.now() - 86_400_000).toISOString(),
          endsAt: new Date(Date.now() + 40 * 86_400_000).toISOString(),
          idempotencyKey: 'diabetes-class',
        },
      });
      const classId = placed.data?.classId ?? '';
      const opened = await client.POST(
        '/api/v1/classes/{classId}/registration',
        {
          params: { path: { classId } },
          body: {
            open: true,
            audience: 'invited',
            idempotencyKey: 'diabetes-registration',
          },
        },
      );
      assert.equal(opened.response.status, 200, JSON.stringify(opened.error));

      // The public page lists it, though no class is open to everyone.
      anyone();
      const page = await client.GET('/api/v1/public/programs/{programId}', {
        params: { path: { programId } },
      });
      assert.equal(page.response.status, 200, JSON.stringify(page.error));
      assert.equal(page.data?.offerings[0]?.deploymentId, deploymentId);
      assert.equal(page.data?.offerings[0]?.takesApplications, true);

      const readProgram = () =>
        client.GET('/api/v1/deployments/{deploymentId}', {
          params: { path: { deploymentId } },
        });
      assert.equal((await readProgram()).response.status, 401);
      as(maya);
      const found = await readProgram();
      assert.equal(found.response.status, 200, JSON.stringify(found.error));
      assert.equal(found.data?.creditEligible, false);
      assert.equal(found.data?.takesApplications, true);
      assert.equal(found.data?.applicationsOpen, true);

      const enroll = (personId: string, key: string, offerId?: string) =>
        client.POST('/api/v1/class-enrollments', {
          body: {
            personId,
            classId,
            creditMode: 'noncredit',
            ...(offerId ? { admissionOfferId: offerId } : {}),
            idempotencyKey: key,
          },
        });
      // Nobody skips the application.
      assert.equal((await enroll(mayaId, 'maya-early')).response.status, 422);

      // Application: the birth date from the account counts, no guardian needed.
      const apply = async (person: typeof maya, personId: string) => {
        as(person);
        const draft = await client.POST('/api/v1/application-drafts', {
          body: { deploymentId, personId, idempotencyKey: `${personId}-apply` },
        });
        assert.equal(draft.response.status, 200, JSON.stringify(draft.error));
        const applicationId = draft.data?.applicationId ?? '';
        const signed = await client.PUT(
          '/api/v1/applications/{applicationId}/details',
          {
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
          },
        );
        assert.equal(signed.response.status, 200, JSON.stringify(signed.error));
        return applicationId;
      };
      const submit = async (applicationId: string) => {
        const sent = await client.POST(
          '/api/v1/applications/{applicationId}/submission',
          { params: { path: { applicationId } } },
        );
        assert.equal(sent.response.status, 200, JSON.stringify(sent.error));
      };
      const mayaApplication = await apply(maya, mayaId);
      const steps = await client.GET(
        '/api/v1/applications/{applicationId}/checklist',
        { params: { path: { applicationId: mayaApplication } } },
      );
      assert.equal(
        steps.data?.items.find((item) => item.item === 'birth_date')?.status,
        'done',
      );

      // Messages about the application.
      const people = (id: string) =>
        client.GET('/api/v1/me/message-records/{kind}/{recordId}', {
          params: { path: { kind: 'application', recordId: id } },
        });
      const conversations = (id: string) =>
        client.GET(
          '/api/v1/me/message-records/{kind}/{recordId}/conversations',
          { params: { path: { kind: 'application', recordId: id } } },
        );
      const write = (recipientId: string, key: string, about: string) =>
        client.POST('/api/v1/organizations/{organizationId}/private-threads', {
          params: { path: { organizationId } },
          body: {
            recipientId,
            subject: 'Your application',
            body: 'Can you come on Monday mornings?',
            about: { kind: 'application', id: about },
            idempotencyKey: key,
          },
        });
      as(registrar);
      // A draft is not with the school yet.
      assert.equal(
        (await write(mayaId, 'too-early', mayaApplication)).response.status,
        404,
      );
      as(maya);
      await submit(mayaApplication);
      as(registrar);
      const reachable = await people(mayaApplication);
      assert.deepEqual(
        reachable.data?.people.map((item) => [
          item.personId,
          item.relationship,
        ]),
        [[mayaId, 'applicant']],
      );
      const written = await write(mayaId, 'first-question', mayaApplication);
      assert.equal(written.response.status, 200, JSON.stringify(written.error));
      const threadId = written.data?.threadId ?? '';
      as(maya);
      const mine = await conversations(mayaApplication);
      assert.equal(mine.data?.items[0]?.threadId, threadId);
      assert.equal(mine.data?.items[0]?.lastMessage?.own, false);
      const reply = await client.POST(
        '/api/v1/me/communication-threads/{threadId}/messages',
        {
          params: { path: { threadId } },
          body: { body: 'Yes, Mondays work.', idempotencyKey: 'maya-reply' },
        },
      );
      assert.equal(reply.response.status, 200, JSON.stringify(reply.error));
      as(registrar);
      const kept = await conversations(mayaApplication);
      assert.equal(kept.data?.items.length, 1);
      assert.equal(kept.data?.items[0]?.messageCount, 2);
      assert.equal(
        kept.data?.items[0]?.lastMessage?.body,
        'Yes, Mondays work.',
      );
      // Someone else neither reads the conversation nor writes to her.
      as(noor);
      assert.equal((await conversations(mayaApplication)).response.status, 404);
      assert.equal(
        (await write(mayaId, 'stranger', mayaApplication)).response.status,
        404,
      );

      const noorApplication = await apply(noor, noorId);
      await submit(noorApplication);
      const omarApplication = await apply(omar, omarId);

      // Decisions, and an offer with a condition.
      as(registrar);
      const admit = async (applicationId: string) => {
        const decided = await client.POST(
          '/api/v1/applications/{applicationId}/decisions',
          {
            params: { path: { applicationId } },
            body: {
              decision: 'admit',
              reason: 'Ready to start.',
              idempotencyKey: `${applicationId}-admit`,
            },
          },
        );
        assert.equal(
          decided.response.status,
          200,
          JSON.stringify(decided.error),
        );
        return decided.data?.offerId ?? '';
      };
      const mayaOffer = await admit(mayaApplication);
      const noorOffer = await admit(noorApplication);
      const condition = await client.POST(
        '/api/v1/admission-offers/{offerId}/conditions',
        {
          params: { path: { offerId: mayaOffer } },
          body: {
            description: 'Bring a photo ID.',
            idempotencyKey: 'photo-id-condition',
          },
        },
      );
      assert.equal(
        condition.response.status,
        200,
        JSON.stringify(condition.error),
      );
      const conditionId = read(
        `SELECT id FROM admission_offer_conditions WHERE offer_id='${mayaOffer}'`,
      );
      as(maya);
      // Joining a class does not go around an open condition.
      assert.equal(
        (await enroll(mayaId, 'maya-around', mayaOffer)).response.status,
        422,
      );
      as(registrar);
      const met = await client.POST(
        '/api/v1/admission-offer-conditions/{conditionId}/transitions',
        {
          params: { path: { conditionId } },
          body: { expectedState: 'open', nextState: 'satisfied' },
        },
      );
      assert.equal(met.response.status, 200, JSON.stringify(met.error));

      // Applications close; people already admitted still choose a class.
      as(founder);
      await program.setRegistration(false);
      const accept = (offerId: string) =>
        client.POST('/api/v1/admission-offers/{offerId}/responses', {
          params: { path: { offerId } },
          body: { response: 'accept' },
        });
      as(maya);
      assert.equal((await accept(mayaOffer)).response.status, 200);
      const registration = (personId: string) =>
        client.GET('/api/v1/classes/{classId}/registration/people/{personId}', {
          params: { path: { classId, personId } },
        });
      const own = await registration(mayaId);
      assert.deepEqual(own.data?.admission, {
        deploymentId,
        takesApplications: true,
        acceptedOfferId: mayaOffer,
      });
      assert.equal((await registration(noorId)).response.status, 404);
      const joined = await enroll(mayaId, 'maya-joins', mayaOffer);
      assert.equal(joined.response.status, 200, JSON.stringify(joined.error));

      // The class has one seat, so Noor and then Omar wait.
      const wait = (personId: string, offerId: string, key = 'wait') =>
        client.POST('/api/v1/waitlist-entries', {
          body: {
            personId,
            classId,
            creditMode: 'noncredit',
            admissionOfferId: offerId,
            idempotencyKey: `${personId}-${key}`,
          },
        });
      as(noor);
      assert.equal((await accept(noorOffer)).response.status, 200);
      const waiting = await wait(noorId, noorOffer);
      assert.equal(waiting.response.status, 200, JSON.stringify(waiting.error));
      // Omar had not sent his. Closed means closed for him, not for staff.
      as(omar);
      const late = await client.POST(
        '/api/v1/applications/{applicationId}/submission',
        { params: { path: { applicationId: omarApplication } } },
      );
      assert.equal(late.response.status, 422);
      assert.match(JSON.stringify(late.error), /program are closed/);
      as(registrar);
      await submit(omarApplication);
      const omarOffer = await admit(omarApplication);
      as(omar);
      assert.equal((await accept(omarOffer)).response.status, 200);
      assert.equal((await wait(omarId, omarOffer)).response.status, 200);

      const waitlists = (id = operationId) =>
        client.GET('/api/v1/operations/{operationId}/class-waitlists', {
          params: { path: { operationId: id }, query: { classId } },
        });
      const offerSeat = (key: string) =>
        client.POST('/api/v1/classes/{classId}/seat-offers', {
          params: { path: { classId } },
          body: { days: 3, idempotencyKey: key },
        });
      assert.equal((await waitlists()).response.status, 404);
      assert.equal((await offerSeat('omar-offers')).response.status, 404);
      as(registrar);
      const line = await waitlists();
      assert.deepEqual(
        line.data?.items.map((item) => [
          item.personId,
          item.place,
          item.state,
          item.openSeats,
        ]),
        [
          [noorId, 1, 'waiting', 0],
          [omarId, 2, 'waiting', 0],
        ],
      );
      assert.equal((await offerSeat('class-full')).response.status, 422);

      // Maya defers: her seat goes to Noor, who is told.
      const enrollmentId = read(
        `SELECT id FROM enrollments WHERE person_id='${mayaId}' AND deployment_id='${deploymentId}'`,
      );
      const inDays = (days: number) =>
        new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
      const defer = (key: string, returnOn: string, target = enrollmentId) =>
        client.POST('/api/v1/enrollment-deferrals', {
          body: {
            enrollmentId: target,
            returnOn,
            reason: 'Caring for a parent.',
            idempotencyKey: key,
          },
        });
      const deferred = await defer('maya-defers-1', inDays(20));
      assert.equal(
        deferred.response.status,
        200,
        JSON.stringify(deferred.error),
      );
      assert.equal(deferred.data?.classesEnded, 1);
      assert.deepEqual(
        (await defer('maya-defers-1', inDays(20))).data,
        deferred.data,
      );
      assert.equal(
        (await defer('maya-defers-2', inDays(-3))).response.status,
        422,
      );
      const later = await defer('maya-defers-3', inDays(30));
      assert.equal(later.data?.returnOn, inDays(30));
      const deferrals = await client.GET(
        '/api/v1/operations/{operationId}/enrollment-deferrals',
        { params: { path: { operationId }, query: { enrollmentId } } },
      );
      assert.deepEqual(
        deferrals.data?.items.map((item) => [
          item.personId,
          item.returnOn,
          item.due,
          item.applicationId,
        ]),
        [[mayaId, inDays(30), false, mayaApplication]],
      );
      as(maya);
      const mineDeferred = await client.GET('/api/v1/me/enrollment-deferrals');
      assert.equal(mineDeferred.data?.items[0]?.returnOn, inDays(30));
      assert.equal('reason' in (mineDeferred.data?.items[0] ?? {}), false);
      assert.equal(
        (await defer('maya-herself', inDays(40))).response.status,
        404,
      );
      assert.equal(
        (
          await client.GET(
            '/api/v1/operations/{operationId}/enrollment-deferrals',
            { params: { path: { operationId } } },
          )
        ).response.status,
        404,
      );

      as(noor);
      const notices = async () =>
        (
          await client.GET('/api/v1/me/notifications', {
            params: { query: { limit: 50 } },
          })
        ).data?.items.filter(
          (item) => item.payload['event'] === 'class.seat.offered',
        ) ?? [];
      const told = await notices();
      assert.equal(told.length, 1);
      assert.equal(told[0]?.context?.title, 'Living well with diabetes');
      assert.ok(told[0]?.context?.endsAt);

      // Noor lets it lapse; the regular pass offers it to Omar, once.
      lapseSeatHold(read, noorId);
      const passOn = async () => {
        const sender = sendingDatabase(api.database);
        try {
          assert.deepEqual((await runReminderPass(sender)).failures, []);
          await runReminderPass(sender);
        } finally {
          await sender.close();
        }
      };
      await passOn();
      as(omar);
      const omarNotices = await notices();
      assert.equal(omarNotices.length, 1);

      // He misses it too, joins the line again, and the registrar offers it.
      lapseSeatHold(read, omarId);
      await passOn();
      as(omar);
      const again = await wait(omarId, omarOffer, 'again');
      assert.equal(again.response.status, 200, JSON.stringify(again.error));
      as(registrar);
      const offeredSeat = await offerSeat('seat-by-hand');
      assert.equal(
        offeredSeat.response.status,
        200,
        JSON.stringify(offeredSeat.error),
      );
      assert.equal(offeredSeat.data?.personName, 'Omar Rivera');
      assert.ok(
        Date.parse(offeredSeat.data?.heldUntil ?? '') >
          Date.now() + 2.9 * 86_400_000,
      );
      as(omar);
      assert.equal((await notices()).length, 2);
      const held = await registration(omarId);
      const reservationId =
        held.data?.waitlistEntries
          .find((item) => item.state === 'offered')
          ?.reservations.find((item) => item.state === 'held')?.reservationId ??
        '';
      const claimed = await client.POST(
        '/api/v1/seat-reservations/{reservationId}/claim',
        {
          params: { path: { reservationId } },
          body: {
            personId: omarId,
            creditMode: 'noncredit',
            admissionOfferId: omarOffer,
            idempotencyKey: 'omar-claims',
          },
        },
      );
      assert.equal(claimed.response.status, 200, JSON.stringify(claimed.error));

      // Omar starts class.
      const classEnrollmentId = read(
        `SELECT id FROM class_enrollments WHERE person_id='${omarId}' AND class_id='${classId}'`,
      );
      const study = await client.POST(
        '/api/v1/class-enrollments/{enrollmentId}/study-sessions',
        {
          params: { path: { enrollmentId: classEnrollmentId } },
          body: { clientId: randomUUID(), idempotencyKey: 'omar-starts' },
        },
      );
      assert.equal(study.response.status, 201, JSON.stringify(study.error));

      // How far everyone came: each person once.
      const progress = (id = operationId) =>
        client.GET('/api/v1/operations/{operationId}/application-progress', {
          params: { path: { operationId: id }, query: { deploymentId } },
        });
      assert.equal((await progress()).response.status, 404);
      as(registrar);
      const counted = await progress();
      assert.equal(counted.response.status, 200, JSON.stringify(counted.error));
      assert.deepEqual(counted.data?.reached, [3, 3, 3, 3, 2, 1]);
      assert.deepEqual(counted.data?.stopped, [
        { step: 4, reason: 'no_class', people: 1 },
        { step: 5, reason: 'deferred', people: 1 },
      ]);
      assert.equal(counted.data?.enrolledWithoutApplication, 0);
      const listPeople = () =>
        client.GET(
          '/api/v1/operations/{operationId}/application-progress/people',
          {
            params: {
              path: { operationId },
              query: {
                deploymentId,
                from: counted.data?.from ?? '',
                to: counted.data?.to ?? '',
                step: 5,
                reason: 'deferred',
              },
            },
          },
        );
      assert.deepEqual(
        (await listPeople()).data?.items.map((item) => item.applicationId),
        [mayaApplication],
      );
      as(omar);
      assert.equal((await listPeople()).response.status, 404);

      // Maya is back early.
      as(registrar);
      const end = () =>
        client.POST('/api/v1/enrollment-deferrals/{deferralId}/end', {
          params: { path: { deferralId: later.data?.deferralId ?? '' } },
        });
      assert.equal((await end()).response.status, 200);
      assert.equal(
        read(`SELECT state FROM enrollments WHERE id='${enrollmentId}'`),
        'active',
      );
      as(maya);
      assert.equal((await end()).response.status, 404);

      // The registrar enrolls her in another class with the same offer.
      as(founder);
      const evening = await client.POST('/api/v1/classes', {
        headers,
        body: {
          deploymentId,
          title: 'Evening group',
          deliveryMode: 'self_paced',
          sessionCount: 0,
          startsAt: new Date(Date.now() - 86_400_000).toISOString(),
          endsAt: new Date(Date.now() + 40 * 86_400_000).toISOString(),
          idempotencyKey: 'evening-class',
        },
      });
      const eveningId = evening.data?.classId ?? '';
      const invited = await client.POST(
        '/api/v1/classes/{classId}/registration',
        {
          headers,
          params: { path: { classId: eveningId } },
          body: {
            open: true,
            audience: 'invited',
            idempotencyKey: 'evening-registration',
          },
        },
      );
      assert.equal(invited.response.status, 200, JSON.stringify(invited.error));
      as(registrar);
      const returned = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: mayaId,
          classId: eveningId,
          creditMode: 'noncredit',
          admissionOfferId: mayaOffer,
          idempotencyKey: 'maya-returns',
        },
      });
      assert.equal(
        returned.response.status,
        200,
        JSON.stringify(returned.error),
      );

      // Noor starts next month: her offer waits for her, without a class.
      const offerDeferred = await client.POST('/api/v1/enrollment-deferrals', {
        body: {
          offerId: noorOffer,
          returnOn: inDays(30),
          reason: 'Starts after a trip.',
          idempotencyKey: 'noor-defers',
        },
      });
      assert.equal(
        offerDeferred.response.status,
        200,
        JSON.stringify(offerDeferred.error),
      );
      assert.deepEqual(
        (await progress()).data?.stopped.map((item) => item.reason),
        ['deferred', 'class_not_met'],
      );
      anyone();
      assert.equal(
        (await client.GET('/api/v1/me/enrollment-deferrals')).response.status,
        401,
      );
    } finally {
      await api.close();
    }
  },
);
