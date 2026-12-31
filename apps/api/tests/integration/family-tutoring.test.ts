import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  appointTeacher,
  approveLaunch,
  createTeenager,
  enrollTeenager,
  foundSite,
  offerProgram,
  openClass,
  platformOperator,
} from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_family_tutoring';

void test(
  'A school sells tutoring, a guardian gets it for a child, and a verified tutor holds a session',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: DATABASE,
        poolMax: 2,
        app: mailbox.options,
      });
      const { client, credentials, database, selectOrganization } = api;

      const admin1 = await foundSite(api, mailbox, {
        email: 'admin@example.test',
        siteName: 'Message Site',
      });
      await approveLaunch(api, admin1, await platformOperator(api));
      const { organizationId, operationId } = admin1;
      const tutor = await foundSite(api, mailbox, {
        email: 'tutor@example.test',
        siteName: 'Tutor Site',
      });
      const tutorId = tutor.personId;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const path = { organizationId };
      const family = await createTeenager(api, mailbox, {
        familyName: 'Lovelace',
        teenager: { email: 'learner@example.test', givenName: 'Lena' },
        parent: { email: 'guardian@example.test', givenName: 'Gwen' },
      });
      const { teenager: learner, parent: guardian } = family;
      const learnerId = learner.personId;
      credentials.replace(admin1.credential);
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Grade nine',
        key: 'family-tutoring',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Mathematics',
        key: 'family-tutoring',
      });
      await appointTeacher(api, {
        organizationId,
        operationId,
        classId,
        administrator: admin1,
        teacher: tutor,
      });
      await enrollTeenager(api, {
        family,
        administrator: admin1,
        organizationId,
        deploymentId,
        classId,
        key: 'family-tutoring',
        scope: { enrollment: true, purchase: true },
      });
      const qualify = async (
        kind: 'certification' | 'clearance',
        title: string,
      ) => {
        const recorded = await client.PUT(
          '/api/v1/organizations/{organizationId}/people/{personId}/qualifications/{qualificationId}',
          {
            headers,
            params: {
              path: {
                organizationId,
                personId: tutorId,
                qualificationId: randomUUID(),
              },
            },
            body: {
              kind,
              title,
              issuer: 'State',
              validFrom: new Date(Date.now() - 86_400_000).toISOString(),
              verified: true,
            },
          },
        );
        assert.equal(
          recorded.response.status,
          200,
          JSON.stringify(recorded.error),
        );
      };
      await qualify('certification', 'Teaching');
      // The tutor teaches at the school and runs her own site, so she works
      // in the school's workspace; everyone else belongs to one organization.
      const as = (session: { credential?: string | null }) => {
        credentials.replace(session.credential ?? '');
        selectOrganization(session === tutor ? organizationId : undefined);
      };

      // The school sells two sessions of 45 minutes.
      as(admin1);
      const publish = (key: string, sessionCount = 2) =>
        client.POST('/api/v1/organizations/{organizationId}/tutoring', {
          headers: { ...headers, 'Idempotency-Key': key },
          params: { path },
          body: {
            operationId,
            title: 'Fractions tutoring',
            description: 'One to one, online.',
            sessionCount,
            sessionMinutes: 45,
            amount: '0',
            currency: 'USD',
            idempotencyKey: key,
          },
        });
      const published = await publish('tutoring-pack');
      assert.equal(
        published.response.status,
        200,
        JSON.stringify(published.error),
      );
      const packageId = published.data?.packageId ?? '';
      assert.deepEqual((await publish('tutoring-pack')).data, published.data);
      assert.equal((await publish('tutoring-pack', 3)).response.status, 409);

      const shelf = async () => {
        const read = await client.GET('/api/v1/tutoring');
        assert.equal(read.response.status, 200, JSON.stringify(read.error));
        return read.data?.items ?? [];
      };
      const buy = (priceId: string, key: string, beneficiaryId?: string) =>
        client.POST('/api/v1/tutoring/{packageId}/purchases', {
          headers: { 'Idempotency-Key': key },
          params: { path: { packageId } },
          body: {
            priceId,
            ...(beneficiaryId ? { beneficiaryId } : {}),
            idempotencyKey: key,
          },
        });
      as(learner);
      const [seen] = await shelf();
      assert.ok(seen && !seen.canBuyForSelf);
      const alone = await buy(seen.priceId, 'bought-alone');
      assert.equal(alone.response.status, 422);
      assert.match(alone.error?.message ?? '', /guardian/);
      as(guardian);
      const [offered] = await shelf();
      assert.equal(offered?.children[0]?.personId, learnerId);
      const order = await buy(seen.priceId, 'for-lena-one', learnerId);
      assert.equal(order.response.status, 200, JSON.stringify(order.error));
      const orderId = order.data?.orderId ?? '';
      const given = await client.POST(
        '/api/v1/purchases/{orderId}/free-fulfillment',
        {
          headers: { 'Idempotency-Key': 'free:for-lena-one' },
          params: { path: { orderId } },
          body: { idempotencyKey: 'free:for-lena-one' },
        },
      );
      assert.equal(given.response.status, 200, JSON.stringify(given.error));
      const mine = async () => {
        const read = await client.GET('/api/v1/me/tutoring');
        assert.equal(read.response.status, 200, JSON.stringify(read.error));
        return read.data?.items ?? [];
      };
      const [bought] = await mine();
      assert.ok(bought?.forName);
      assert.equal(bought.tutorName, null);
      const { entitlementId } = bought;
      // The guardian finds the child by name, and nobody else's records.
      const find = async (query: string) => {
        const read = await client.GET('/api/v1/me/record-search', {
          params: { query: { query } },
        });
        assert.equal(read.response.status, 200, JSON.stringify(read.error));
        return (read.data?.items ?? []).map((item) => item.kind);
      };
      assert.deepEqual(await find(bought.forName), ['child']);
      assert.deepEqual(await find('zz'), []);
      as({ credential: null });
      const signedOut = await client.GET('/api/v1/me/record-search', {
        params: { query: { query: 'anyone' } },
      });
      assert.equal(signedOut.response.status, 401);
      as(guardian);
      const purchase = { params: { path: { entitlementId } } };

      // What is waiting for the signed-in person, for one UTC day.
      const waitingWork = async (operation?: string) => {
        const today = new Date().toISOString().slice(0, 10);
        const startsAt = `${today}T00:00:00.000Z`;
        const read = await client.GET('/api/v1/me/work-items', {
          params: {
            query: {
              today,
              startsAt,
              endsAt: new Date(Date.parse(startsAt) + 86_400_000).toISOString(),
              limit: 1,
              ...(operation ? { operationId: operation } : {}),
            },
          },
        });
        return { status: read.response.status, data: read.data };
      };
      const tutoringWork = async () => {
        const { status, data } = await waitingWork(operationId);
        assert.equal(status, 200);
        const kind = data?.kinds.find((entry) => entry.kind === 'tutoring');
        return kind?.count ?? 0;
      };

      // The school finds a tutor. A child's tutor also needs a clearance.
      const toArrange = () =>
        client.GET('/api/v1/operations/{operationId}/tutoring-purchases', {
          params: { path: { operationId } },
        });
      assert.equal((await toArrange()).response.status, 404);
      assert.notEqual((await waitingWork(operationId)).status, 200);
      as({ credential: null });
      assert.equal((await waitingWork()).status, 401);
      as(admin1);
      // A leader who is not a registrar can arrange it, but it is the registrar's
      // work, as scenarios/family_tutoring.sql proves.
      assert.equal(await tutoringWork(), 0);
      const waiting = await toArrange();
      assert.equal(waiting.response.status, 200, JSON.stringify(waiting.error));
      assert.equal(waiting.data?.items[0]?.entitlementId, entitlementId);
      const tutors = async () =>
        (
          await client.GET(
            '/api/v1/tutoring-purchases/{entitlementId}/tutors',
            purchase,
          )
        ).data?.items.map((item) => item.personId);
      const assign = () =>
        client.POST('/api/v1/tutoring-purchases/{entitlementId}/tutor', {
          headers: { 'Idempotency-Key': 'assign-tutor' },
          ...purchase,
          body: { tutorId, rate: '20', idempotencyKey: 'assign-tutor' },
        });
      assert.deepEqual(await tutors(), []);
      const uncleared = await assign();
      assert.equal(uncleared.response.status, 422);
      assert.match(uncleared.error?.message ?? '', /clearance/);
      await qualify('clearance', 'Background check');
      assert.deepEqual(await tutors(), [tutorId]);
      const assigned = await assign();
      assert.equal(
        assigned.response.status,
        200,
        JSON.stringify(assigned.error),
      );
      assert.deepEqual((await assign()).data, assigned.data);

      // Two times; one is cancelled and can be planned again.
      const day = 86_400_000;
      const plan = (key: string, days: number) =>
        client.POST('/api/v1/tutoring-purchases/{entitlementId}/sessions', {
          headers: { 'Idempotency-Key': key },
          ...purchase,
          body: {
            startsAt: new Date(Date.now() + days * day).toISOString(),
            idempotencyKey: key,
          },
        });
      const first = await plan('first-session', 2);
      assert.equal(first.response.status, 200, JSON.stringify(first.error));
      assert.equal((await plan('same-time-again', 2)).response.status, 422);
      const second = await plan('second-session', 3);
      assert.equal(second.response.status, 200);
      assert.equal((await plan('third-session', 4)).response.status, 422);
      const on = (sessionId = '') => ({ params: { path: { sessionId } } });
      const cancelled = await client.POST(
        '/api/v1/tutoring-sessions/{sessionId}/cancellation',
        on(second.data?.sessionId),
      );
      assert.equal(cancelled.response.status, 200);
      assert.equal((await plan('third-session', 4)).response.status, 200);

      // It is on the calendars of the tutor, the child and the guardian.
      for (const person of [tutor, learner, guardian]) {
        as(person);
        const calendar = await client.GET('/api/v1/me/calendar', {
          params: {
            query: {
              startsAt: new Date().toISOString(),
              endsAt: new Date(Date.now() + 10 * day).toISOString(),
            },
          },
        });
        assert.equal(
          calendar.data?.items.filter(
            (item) =>
              item.title === 'Fractions tutoring' && item.state === 'scheduled',
          ).length,
          2,
          JSON.stringify(calendar.error),
        );
      }

      // The tutor says it was held; the school confirms it and what is owed.
      const sessionId = first.data?.sessionId ?? '';
      // Time passes: the session now runs between these minutes from now.
      const sessionTime = (start: number, end: number) =>
        database.admin(
          `UPDATE calendar_events SET starts_at=now()+interval '${start} minutes',ends_at=now()+interval '${end} minutes'
           WHERE id=(SELECT event_id FROM tutoring_sessions WHERE id='${sessionId}')`,
        );
      const held = () =>
        client.POST(
          '/api/v1/tutoring-sessions/{sessionId}/held',
          on(sessionId),
        );
      as(tutor);
      assert.equal((await held()).response.status, 422);
      sessionTime(-15, 30);
      assert.equal(
        (await held()).response.status,
        422,
        'a session cannot be marked held while it is still in progress',
      );
      sessionTime(-120, -75);
      as(learner);
      assert.equal((await held()).response.status, 404);
      as(tutor);
      const taught = await client.GET('/api/v1/me/tutoring-sessions');
      assert.equal(taught.data?.items.length, 2, JSON.stringify(taught.error));
      assert.equal((await held()).data?.state, 'held');
      as(admin1);
      assert.equal((await held()).data?.state, 'confirmed');
      assert.equal(
        database.read(
          'SELECT count(*), sum(amount)::integer FROM professional_service_earnings',
        ),
        '1|20',
      );
      const sales = await client.GET(
        '/api/v1/organizations/{organizationId}/tutoring-sales',
        { headers, params: { path } },
      );
      assert.deepEqual(sales.data?.items, [
        { orderId, title: 'Fractions tutoring', sessionCount: 2, held: 1 },
      ]);
      as(guardian);
      const [after] = await mine();
      assert.deepEqual([after?.held, after?.planned], [1, 1]);
      assert.ok(after?.tutorName);

      // Leaving Discover stops new sales only.
      as(admin1);
      const withdrawn = await client.POST(
        '/api/v1/organizations/{organizationId}/tutoring/{packageId}/withdrawal',
        { headers, params: { path: { ...path, packageId } } },
      );
      assert.equal(withdrawn.response.status, 200);
      as(guardian);
      assert.deepEqual(await shelf(), []);
      assert.equal((await mine()).length, 1);
    } finally {
      await api?.close();
    }
  },
);
