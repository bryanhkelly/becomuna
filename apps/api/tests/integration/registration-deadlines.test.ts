import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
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

const consentText = 'I agree that the school keeps my contact details.';
const consent = {
  consentVersion: 'evening-2027',
  consentDigest: createHash('sha256').update(consentText).digest('hex'),
};
const inHours = (hours: number) =>
  new Date(Date.now() + hours * 3_600_000).toISOString();

void test(
  'staff set when applications and registration open and close, and nobody joins outside those times except through staff',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_registration_deadlines',
      app: mailbox.options,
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
      const as = (session: { credential?: string | null }) =>
        api.credentials.replace(session.credential ?? '');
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
        words: RegExp,
        status = 422,
      ) => {
        assert.equal(result.response.status, status, step);
        assert.match(JSON.stringify(result.error), words, step);
      };

      const ana = await account('Ana');
      const ben = await account('Ben');
      const cleo = await account('Cleo');
      const dev = await account('Dev');
      const founder = await foundSite(api, mailbox, {
        email: 'founder@example.test',
        siteName: 'Hayward Learning',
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
        title: 'Diabetes Management',
        key: 'deadline',
      });
      const { deploymentId } = ok(
        'deployment',
        await client.POST('/api/v1/deployments', {
          headers: contextHeaders(organizationId),
          body: {
            operationId,
            offeringVersionId: program.offeringVersionId,
            name: 'Diabetes Management',
            startsAt: inHours(-24),
            endsAt: inHours(60 * 24),
            idempotencyKey: 'deadline-deployment',
          },
        }),
      );
      const place = async (title: string, capacity?: number) =>
        ok(
          title,
          await client.POST('/api/v1/classes', {
            body: {
              deploymentId,
              title,
              deliveryMode: 'self_paced',
              sessionCount: 0,
              ...(capacity ? { capacity } : {}),
              startsAt: inHours(-24),
              endsAt: inHours(40 * 24),
              idempotencyKey: `deadline-${title.replace(' ', '-')}`,
            },
          }),
        ).classId;
      const morning = await place('Morning group', 1);
      const evening = await place('Evening group');

      // -- Applications --------------------------------------------------------
      const setDates = (
        opensAt: string | null,
        closesAt: string | null,
        expectedRevision: number,
      ) =>
        client.PUT('/api/v1/deployments/{deploymentId}/application-dates', {
          params: { path: { deploymentId } },
          body: { opensAt, closesAt, expectedRevision },
        });
      const readProgram = async () =>
        ok(
          'program',
          await client.GET('/api/v1/deployments/{deploymentId}', {
            params: { path: { deploymentId } },
          }),
        );
      const publicOffering = async () => {
        api.credentials.replace('');
        const page = ok(
          'public page',
          await client.GET('/api/v1/public/programs/{programId}', {
            params: { path: { programId: program.programId } },
          }),
        );
        return page.offerings[0];
      };
      const draft = (person: Person) => {
        as(person);
        return client.POST('/api/v1/application-drafts', {
          body: {
            deploymentId,
            personId: person.personId,
            idempotencyKey: `${person.personId}-apply`,
          },
        });
      };
      const send = (applicationId: string) =>
        client.POST('/api/v1/applications/{applicationId}/submission', {
          params: { path: { applicationId } },
        });
      const apply = async (person: Person) => {
        const { applicationId } = ok('draft', await draft(person));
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
        return applicationId;
      };

      // Without dates nothing is limited.
      as(ana);
      let shown = await readProgram();
      assert.equal(shown.applicationsOpen, true);
      assert.deepEqual(
        [
          shown.applicationDates?.opensAt,
          shown.applicationDates?.closesAt,
          shown.applicationDates?.revision,
        ],
        [null, null, 0],
      );
      assert.ok(shown.applicationDates?.timeZone);
      refused('an applicant', await setDates(null, inHours(9), 0), /./, 404);
      api.credentials.replace('');
      refused('signed out', await setDates(null, inHours(9), 0), /./, 401);

      as(registrar);
      refused(
        'closing before opening',
        await setDates(inHours(9), inHours(8), 0),
        /later than the opening time/,
      );
      const closesAt = inHours(5 * 24);
      const first = ok('dates', await setDates(null, closesAt, 0));
      assert.equal(first.revision, 1);
      assert.deepEqual(ok('retry', await setDates(null, closesAt, 0)), first);
      refused(
        'an old page',
        await setDates(null, inHours(48), 0),
        /changed/,
        409,
      );
      assert.equal((await publicOffering())?.applicationsCloseAt, closesAt);
      const anaApplication = await apply(ana);
      shown = await readProgram();
      assert.deepEqual(
        [shown.applicationsOpen, shown.applicationDates?.closesAt],
        [true, closesAt],
      );
      const benApplication = await apply(ben);
      ok('ben sends it', await send(benApplication));

      // Not open yet: people see when, and cannot start.
      as(registrar);
      const opensAt = inHours(24);
      ok('open later', await setDates(opensAt, closesAt, 1));
      refused('too early', await draft(cleo), /have not opened yet/);
      shown = await readProgram();
      assert.deepEqual(
        [shown.applicationsOpen, shown.applicationDates?.opensAt],
        [false, opensAt],
      );
      const upcoming = await publicOffering();
      assert.deepEqual(
        [
          upcoming?.takesApplications,
          upcoming?.applicationsOpen,
          upcoming?.applicationsOpenAt,
        ],
        [true, false, opensAt],
      );

      // Closed: what was not sent stays unsent, what was sent goes on.
      as(registrar);
      ok('closed', await setDates(null, inHours(-1), 2));
      refused('too late to start', await draft(cleo), /are closed/);
      assert.equal((await readProgram()).applicationsOpen, false);
      assert.equal((await publicOffering())?.applicationsOpen, false);
      as(ana);
      refused('too late to send', await send(anaApplication), /are closed/);
      // The school asks Ben something; he can still answer and send it again.
      as(registrar);
      const benPath = { params: { path: { applicationId: benApplication } } };
      ok(
        'review',
        await client.POST(
          '/api/v1/applications/{applicationId}/reviews',
          benPath,
        ),
      );
      ok(
        'question',
        await client.POST(
          '/api/v1/applications/{applicationId}/information-requests',
          {
            ...benPath,
            body: {
              message: 'Which mornings can you come?',
              idempotencyKey: 'ben-question',
            },
          },
        ),
      );
      as(ben);
      ok('ben answers after closing', await send(benApplication));
      as(registrar);
      ok('staff send it', await send(anaApplication));
      const offered = ok(
        'decision',
        await client.POST('/api/v1/applications/{applicationId}/decisions', {
          params: { path: { applicationId: benApplication } },
          body: {
            decision: 'admit',
            reason: 'Ready to start.',
            idempotencyKey: 'ben-admitted',
          },
        }),
      );
      as(ben);
      ok(
        'an offer is still accepted',
        await client.POST('/api/v1/admission-offers/{offerId}/responses', {
          params: { path: { offerId: offered.offerId ?? '' } },
          body: { response: 'accept' },
        }),
      );

      // -- Class registration ----------------------------------------------------
      // From here on everyone may register, without applying first.
      as(registrar);
      ok(
        'open to everyone',
        await client.PUT(
          '/api/v1/deployments/{deploymentId}/registration-policy',
          {
            params: { path: { deploymentId } },
            body: { policy: 'open', expectedRevision: 0 },
          },
        ),
      );
      let step = 0;
      const setRegistration = (
        classId: string,
        dates?: { opensAt: string | null; closesAt: string | null },
        open = true,
      ) => {
        step += 1;
        return client.POST('/api/v1/classes/{classId}/registration', {
          params: { path: { classId } },
          body: {
            open,
            audience: 'open',
            ...(dates ? { dates } : {}),
            idempotencyKey: `deadline-registration-${step}`,
          },
        });
      };
      const registration = async (classId: string) =>
        ok(
          'registration',
          await client.GET('/api/v1/classes/{classId}/registration', {
            params: { path: { classId } },
          }),
        );
      const join = (person: Person, classId: string, key = 'joins') =>
        client.POST('/api/v1/class-enrollments', {
          body: {
            personId: person.personId,
            classId,
            creditMode: 'noncredit',
            idempotencyKey: `${person.personId}-${classId}-${key}`,
          },
        });
      const queue = (person: Person, classId: string) =>
        client.POST('/api/v1/waitlist-entries', {
          body: {
            personId: person.personId,
            classId,
            creditMode: 'noncredit',
            idempotencyKey: `${person.personId}-${classId}-waits`,
          },
        });
      as(cleo);
      refused(
        'an applicant sets no dates',
        await setRegistration(morning, { opensAt: null, closesAt }),
        /./,
        404,
      );
      as(registrar);
      refused(
        'class dates out of order',
        await setRegistration(morning, { opensAt: closesAt, closesAt }),
        /later than the opening time/,
      );
      ok('later', await setRegistration(morning, { opensAt, closesAt }));
      as(cleo);
      refused('early', await join(cleo, morning), /has not opened yet/);
      refused('early line', await queue(cleo, morning), /has not opened yet/);
      const scheduled = await registration(morning);
      assert.deepEqual(
        [
          scheduled.windowState,
          scheduled.dates?.opensAt,
          scheduled.dates?.closesAt,
        ],
        ['scheduled', opensAt, closesAt],
      );

      as(registrar);
      ok('open', await setRegistration(morning, { opensAt: null, closesAt }));
      // Saved again by a screen that knows no dates, the closing time stays.
      ok('saved again', await setRegistration(morning));
      assert.equal((await registration(morning)).dates?.closesAt, closesAt);
      as(ben);
      const seat = ok('ben joins', await join(ben, morning));
      as(cleo);
      ok('cleo waits', await queue(cleo, morning));
      as(ben);
      ok(
        'ben leaves',
        await client.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/withdrawal',
          {
            params: { path: { classEnrollmentId: seat.classEnrollmentId } },
          },
        ),
      );

      // Registration closes while Cleo holds a seat.
      as(registrar);
      const closed = inHours(-1);
      ok(
        'close',
        await setRegistration(morning, { opensAt: null, closesAt: closed }),
      );
      as(dev);
      refused('late', await join(dev, morning), /class is closed/);
      refused('late line', await queue(dev, morning), /class is closed/);
      const over = await registration(morning);
      assert.deepEqual(
        [over.windowState, over.dates?.closesAt],
        ['closed', closed],
      );
      const personal = async (person: Person, classId: string) => {
        as(person);
        return ok(
          'own registration',
          await client.GET(
            '/api/v1/classes/{classId}/registration/people/{personId}',
            {
              params: { path: { classId, personId: person.personId } },
            },
          ),
        );
      };
      assert.equal((await personal(dev, morning)).windowId, null);
      const own = await personal(cleo, morning);
      const held = own.waitlistEntries[0]?.reservations[0];
      assert.equal(held?.unexpiredHold, true);
      assert.equal(own.windowId, own.waitlistEntries[0]?.windowId);
      ok(
        'the seat keeps its own deadline',
        await client.POST('/api/v1/seat-reservations/{reservationId}/claim', {
          params: { path: { reservationId: held?.reservationId ?? '' } },
          body: {
            personId: cleo.personId,
            creditMode: 'noncredit',
            idempotencyKey: 'cleo-claims-late',
          },
        }),
      );

      // Staff place somebody after closing. The consent is still needed.
      as(registrar);
      ok(
        'evening',
        await setRegistration(evening, { opensAt: null, closesAt }),
      );
      ok(
        'consent policy',
        await client.POST(
          '/api/v1/classes/{classId}/registration/consent-policy',
          {
            params: { path: { classId: evening } },
            body: {
              ...consent,
              consentText,
              idempotencyKey: 'evening-consent-policy',
            },
          },
        ),
      );
      ok(
        'close evening',
        await setRegistration(evening, { opensAt: null, closesAt: closed }),
      );
      as(dev);
      refused('dev himself', await join(dev, evening), /class is closed/);
      as(registrar);
      assert.equal((await join(dev, evening, 'staff')).response.status, 422);
      ok(
        'consent on paper',
        await client.POST('/api/v1/enrollment-consents', {
          body: {
            personId: dev.personId,
            classId: evening,
            ...consent,
            acceptedConsent: true,
            idempotencyKey: 'dev-evening-consent',
          },
        }),
      );
      const placed = ok('staff place', await join(dev, evening, 'staff'));
      assert.deepEqual(
        ok('retried', await join(dev, evening, 'staff')).classEnrollmentId,
        placed.classEnrollmentId,
      );
      const history = async (kind: 'class' | 'deployment', recordId: string) =>
        ok(
          'history',
          await client.GET('/api/v1/me/records/{kind}/{recordId}/history', {
            headers: contextHeaders(organizationId),
            params: {
              path: { kind, recordId },
              query: { organizationId },
            },
          }),
        ).items.map((item) => ('event' in item ? item.event : ''));
      const events = await history('class', evening);
      assert.equal(
        events.filter((event) => event === 'class.placed_after_closing').length,
        1,
      );
      assert.equal(
        (await history('class', morning)).includes(
          'class.placed_after_closing',
        ),
        false,
      );
      assert.equal(
        (await history('deployment', deploymentId)).filter(
          (event) => event === 'deployment.application_dates_set',
        ).length,
        3,
      );
    } finally {
      await api.close();
    }
  },
);
