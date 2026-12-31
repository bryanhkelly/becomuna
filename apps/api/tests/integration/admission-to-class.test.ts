import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { runReminderPass } from '../../src/modules/communications/dispatch-pass.js';
import {
  accountMailbox,
  createAccount,
  offerProgram,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';
import { sendingDatabase } from './support/notification-email.js';

const HARBOR = {
  organizationId: 'f1000000-0000-4000-8000-000000000001',
  operationId: 'f1000000-0000-4000-8000-000000000006',
};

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
      const { client, signIn } = api;
      const read = api.database.read;
      const { organizationId, operationId } = HARBOR;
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
      const personOf = (givenName: string) =>
        read(
          `SELECT person_id FROM accounts a JOIN persons p ON p.id=a.person_id
           WHERE p.given_name='${givenName}' AND p.family_name='Rivera'`,
        );
      const mayaId = personOf('Maya');
      const noorId = personOf('Noor');
      const omarId = personOf('Omar');

      // A noncredit program that takes applications. The program setup that
      // records these answers is proven in program-configuration.test.ts.
      await signIn('staff-a');
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Diabetes Management',
        key: 'diabetes',
      });
      const [programId, staffId] = read(
        `SELECT v.program_id || ',' || (SELECT person_id FROM external_identities
             WHERE subject='staff-a')
           FROM deployments d JOIN offering_versions v0 ON v0.id=d.offering_version_id
           JOIN program_versions v ON v.id=v0.program_version_id
          WHERE d.id='${deploymentId}'`,
      ).split(',') as [string, string];
      api.database.admin(
        `INSERT INTO program_version_settings(program_version_id,organization_id,audience,min_age,admission,created_by,updated_by)
         SELECT v.id,p.publisher_id,'adults',18,'application','${staffId}','${staffId}'
           FROM program_versions v JOIN programs p ON p.id=v.program_id WHERE p.id='${programId}';
         INSERT INTO program_version_releases(program_version_id,organization_id,offering_id,offering_version_id,
           published_at,published_by,registration_open,registration_changed_at,registration_changed_by,
           page_live,page_changed_at,page_changed_by)
         SELECT v.program_version_id,p.publisher_id,v.offering_id,v.id,now(),'${staffId}',true,now(),'${staffId}',true,now(),'${staffId}'
           FROM offering_versions v JOIN program_versions pv ON pv.id=v.program_version_id
           JOIN programs p ON p.id=pv.program_id WHERE p.id='${programId}';`,
      );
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

      const program = () =>
        client.GET('/api/v1/deployments/{deploymentId}', {
          params: { path: { deploymentId } },
        });
      assert.equal((await program()).response.status, 401);
      as(maya);
      const found = await program();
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
      await signIn('staff-a');
      // A draft is not with the school yet.
      assert.equal(
        (await write(mayaId, 'too-early', mayaApplication)).response.status,
        404,
      );
      as(maya);
      await submit(mayaApplication);
      await signIn('staff-a');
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
      await signIn('staff-a');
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
      await signIn('staff-a');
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
      await signIn('staff-a');
      const met = await client.POST(
        '/api/v1/admission-offer-conditions/{conditionId}/transitions',
        {
          params: { path: { conditionId } },
          body: { expectedState: 'open', nextState: 'satisfied' },
        },
      );
      assert.equal(met.response.status, 200, JSON.stringify(met.error));

      // Applications close; people already admitted still choose a class.
      api.database.admin(
        `UPDATE program_version_releases SET registration_open=false
          WHERE program_version_id IN (SELECT id FROM program_versions WHERE program_id='${programId}')`,
      );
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
      const wait = (personId: string, offerId: string) =>
        client.POST('/api/v1/waitlist-entries', {
          body: {
            personId,
            classId,
            creditMode: 'noncredit',
            admissionOfferId: offerId,
            idempotencyKey: `${personId}-wait`,
          },
        });
      as(noor);
      assert.equal((await accept(noorOffer)).response.status, 200);
      const waiting = await wait(noorId, noorOffer);
      assert.equal(waiting.response.status, 200, JSON.stringify(waiting.error));
      as(omar);
      await submit(omarApplication);
      await signIn('staff-a');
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
      await signIn('staff-a');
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
      api.database.admin(
        `UPDATE seat_reservations r SET expires_at=now()-interval '1 minute'
           FROM waitlist_entries e WHERE e.id=r.waitlist_id AND e.person_id='${noorId}' AND r.state='held'`,
      );
      const sender = sendingDatabase(api.database);
      try {
        assert.deepEqual((await runReminderPass(sender)).failures, []);
        await runReminderPass(sender);
      } finally {
        await sender.close();
      }
      as(omar);
      const omarNotices = await notices();
      assert.equal(omarNotices.length, 1);
      const held = await registration(omarId);
      const reservationId =
        held.data?.waitlistEntries[0]?.reservations[0]?.reservationId ?? '';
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
      assert.equal(study.response.status, 200, JSON.stringify(study.error));

      // How far everyone came: each person once.
      const progress = (id = operationId) =>
        client.GET('/api/v1/operations/{operationId}/application-progress', {
          params: { path: { operationId: id }, query: { deploymentId } },
        });
      assert.equal((await progress()).response.status, 404);
      await signIn('staff-a');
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
      await signIn('staff-a');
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
    } finally {
      await api.close();
    }
  },
);
