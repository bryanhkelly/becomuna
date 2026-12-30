import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  createAccount,
  grantAndAcceptRoles,
  offerProgram,
  openClass,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const HARBOR = {
  organizationId: 'f1000000-0000-4000-8000-000000000001',
  operationId: 'f1000000-0000-4000-8000-000000000006',
};
const FIELDS = {
  organizationId: 'f1000000-0000-4000-8000-000000000002',
  operationId: 'f1000000-0000-4000-8000-000000000007',
};
const FIELDS_CAMPUS = 'f1000000-0000-4000-8000-000000000005';

void test(
  'an adult creates an account, joins programs at unrelated organizations and sees each site',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_joining',
      app: mailbox.options,
    });
    try {
      const { client, signIn } = api;
      const read = api.database.read;
      const as = (session: { credential?: string | null }) =>
        api.credentials.replace(session.credential ?? '');

      // An adult learner's account carries no role, and is not a family.
      const learner = await createAccount(api, mailbox, {
        email: 'paul@example.test',
        purpose: 'personal',
        givenName: 'Paul',
        familyName: 'Learner',
      });
      assert.deepEqual(learner.workspace.roles, []);
      assert.deepEqual(learner.workspace.capabilities, []);
      assert.deepEqual(learner.organizations, []);
      const parent = await createAccount(api, mailbox, {
        email: 'parent@example.test',
        purpose: 'family',
        givenName: 'Grace',
        familyName: 'Hopper',
      });
      assert.deepEqual(parent.workspace.capabilities, [
        'guardian_relationship',
      ]);

      // Each organization offers a class for adults. The first runs two sites
      // and says which one delivers it. The second runs one.
      const adultClass = async (deploymentId: string, key: string) => {
        const { classId } = await openClass(api, {
          deploymentId,
          title: 'Evening class',
          key,
        });
        const policy = await client.PUT(
          '/api/v1/classes/{classId}/age-policy',
          {
            params: { path: { classId } },
            body: {
              ageClassification: 'adult_only',
              authorizedPickupRequired: false,
              idempotencyKey: `${key}-adults`,
            },
          },
        );
        assert.equal(policy.response.status, 200, JSON.stringify(policy.error));
        return classId;
      };
      await signIn('staff-a');
      const hall = randomUUID();
      const site = await client.POST(
        '/api/v1/organizations/{organizationId}/sites',
        {
          headers: { 'X-Becomuna-Organization': HARBOR.organizationId },
          params: { path: { organizationId: HARBOR.organizationId } },
          body: {
            id: hall,
            operationId: HARBOR.operationId,
            name: 'Fellowship hall',
            kind: 'physical',
            timezone: 'America/New_York',
          },
        },
      );
      assert.equal(site.response.status, 201, JSON.stringify(site.error));
      const northOffer = {
        operationId: HARBOR.operationId,
        title: 'North evenings',
        key: 'north-evenings',
      };
      const northRun = await offerProgram(api, {
        ...northOffer,
        siteIds: [hall],
      });
      // Offering it again answers the same; another site is refused, as is a
      // site of someone else.
      assert.equal(
        (await offerProgram(api, { ...northOffer, siteIds: [hall] }))
          .deploymentId,
        northRun.deploymentId,
      );
      await assert.rejects(
        offerProgram(api, { ...northOffer, siteIds: [FIELDS_CAMPUS] }),
        /invalid_precondition/,
      );
      await assert.rejects(
        offerProgram(api, {
          ...northOffer,
          siteIds: [hall, 'f1000000-0000-4000-8000-000000000004'],
        }),
        /conflict/,
      );
      const northClass = {
        deploymentId: northRun.deploymentId,
        classId: await adultClass(northRun.deploymentId, 'north-evenings'),
        delivers: hall,
      };
      await signIn('teacher-b');
      const southRun = await offerProgram(api, {
        operationId: FIELDS.operationId,
        title: 'South evenings',
        key: 'south-evenings',
      });
      const southClass = {
        deploymentId: southRun.deploymentId,
        classId: await adultClass(southRun.deploymentId, 'south-evenings'),
        delivers: FIELDS_CAMPUS,
      };

      const join = (classId: string, personId: string, organization?: string) =>
        client.POST('/api/v1/class-enrollments', {
          ...(organization
            ? { headers: { 'X-Becomuna-Organization': organization } }
            : {}),
          body: {
            personId,
            classId,
            creditMode: 'noncredit',
            idempotencyKey: `join-${classId}`,
          },
        });
      const mySites = async () =>
        (await client.GET('/api/v1/me/related-sites')).data?.items.map(
          (item) => [item.siteId, item.relationship],
        ) ?? [];

      as(learner);
      assert.deepEqual(await mySites(), []);
      assert.equal(
        (
          await client.GET('/api/v1/deployments/{deploymentId}', {
            params: { path: { deploymentId: southClass.deploymentId } },
          })
        ).response.status,
        200,
      );
      // Programs check ages. The birth date given at sign-up counts for both.
      const required = async (classId: string) =>
        (
          await client.GET(
            '/api/v1/classes/{classId}/my-birth-date-requirement',
            { params: { path: { classId } } },
          )
        ).data?.required;
      const giveBirthDate = async (birthDate: string) =>
        (await client.PUT('/api/v1/me/birth-date', { body: { birthDate } }))
          .response.status;
      const heldBySchools = () =>
        read(
          `SELECT count(*) FROM person_operation_profiles WHERE person_id='${learner.personId}' AND birth_date='1970-05-01'`,
        );
      const minor = new Date();
      minor.setUTCFullYear(minor.getUTCFullYear() - 17);
      assert.equal(await giveBirthDate(minor.toISOString().slice(0, 10)), 422);
      assert.equal(await giveBirthDate('1970-05-02'), 200);
      assert.equal(await giveBirthDate('1970-05-01'), 200);
      assert.equal(await required(northClass.classId), false);
      // An account from before sign-up asked is asked now.
      const earlier = await signIn('outsider');
      assert.equal(await required(northClass.classId), true);
      assert.equal(
        (await join(northClass.classId, earlier.personId)).response.status,
        422,
      );
      as(learner);
      assert.equal(heldBySchools(), '0');
      for (const { classId } of [northClass, southClass]) {
        const joined = await join(classId, learner.personId);
        assert.equal(joined.response.status, 200, JSON.stringify(joined.error));
      }
      assert.equal(heldBySchools(), '2');
      // Enrolled without a role, they are offered the learner pages.
      const session = await client.GET('/api/v1/auth/sessions/current');
      assert.deepEqual(session.data?.workspace.capabilities, ['read_learner']);
      assert.deepEqual(session.data?.workspace.roles, []);
      // A school holds it now, so the school corrects its own record.
      assert.equal(await giveBirthDate('1970-05-02'), 409);
      assert.equal(await giveBirthDate('1970-05-01'), 200);
      const both = await mySites();
      assert.deepEqual(
        new Map(both as [string, string][]),
        new Map([
          [northClass.delivers, 'current'],
          [southClass.delivers, 'current'],
        ]),
      );

      // Following is separate from taking part, and ends on its own.
      const follow = (favorite: boolean) =>
        client.POST('/api/v1/me/favorite-sites/{siteId}', {
          params: { path: { siteId: southClass.delivers } },
          body: { favorite },
        });
      assert.equal((await follow(true)).response.status, 200);
      assert.equal((await follow(false)).response.status, 200);
      assert.deepEqual(await mySites(), both);

      // A program they leave stays as a past site.
      const mine = await client.GET('/api/v1/me/program-enrollments');
      const enrollmentId = mine.data?.items.find(
        (item) => item.deploymentId === northClass.deploymentId,
      )?.enrollmentId;
      assert.ok(enrollmentId, JSON.stringify(mine));
      await signIn('staff-a');
      const left = await client.POST(
        '/api/v1/enrollments/{enrollmentId}/exit',
        {
          params: { path: { enrollmentId } },
          body: {
            kind: 'withdrawn',
            reason: 'Finished early.',
            destination: null,
            idempotencyKey: 'paul-leaves-north',
          },
        },
      );
      assert.equal(left.response.status, 200, JSON.stringify(left.error));
      as(learner);
      assert.deepEqual(
        new Map((await mySites()) as [string, string][]),
        new Map([
          [northClass.delivers, 'past'],
          [southClass.delivers, 'current'],
        ]),
      );

      // Neither church reads the other's enrollment.
      const roster = async (
        reader: string,
        selected: string,
        organizationId: string,
      ) => {
        await signIn(reader);
        const listed = await client.GET(
          '/api/v1/organizations/{organizationId}/class-enrollments',
          {
            headers: { 'X-Becomuna-Organization': selected },
            params: { path: { organizationId } },
          },
        );
        return (listed.data?.items ?? [])
          .filter((item) => item.personId === learner.personId)
          .map((item) => item.classId);
      };
      const { organizationId: northId } = HARBOR;
      const { organizationId: southId } = FIELDS;
      assert.deepEqual(await roster('staff-a', northId, northId), [
        northClass.classId,
      ]);
      assert.deepEqual(await roster('teacher-b', southId, southId), [
        southClass.classId,
      ]);
      assert.deepEqual(await roster('staff-a', northId, southId), []);
      assert.deepEqual(await roster('teacher-b', southId, northId), []);

      // A leader of one church joins the other's class for themself, with
      // their own workspace selected, and joins nobody else.
      const north = await signIn('staff-a');
      assert.equal(
        (await join(southClass.classId, learner.personId, northId)).response
          .status === 200,
        false,
      );
      assert.equal(await giveBirthDate('1980-01-01'), 200);
      const leader = await join(southClass.classId, north.personId, northId);
      assert.equal(leader.response.status, 200, JSON.stringify(leader.error));

      // A home church is the person's own choice; nobody confirms it.
      const setHome = async (personId: string, siteId: string | null) =>
        (
          await client.PUT('/api/v1/me/home-sites/{personId}', {
            params: { path: { personId } },
            body: { siteId },
          })
        ).response.status;
      const homes = async () =>
        (await client.GET('/api/v1/me/home-sites')).data?.items.map((item) => [
          item.personId,
          item.home?.siteId ?? null,
        ]);
      const year = new Date().getUTCFullYear();
      const counts = async (reader: string, organizationId: string) => {
        await signIn(reader);
        const report = await client.GET(
          '/api/v1/organizations/{organizationId}/reporting/participation-by-location',
          {
            headers: { 'X-Becomuna-Organization': organizationId },
            params: {
              path: { organizationId },
              query: { start: `${year - 1}-01-01`, end: `${year + 1}-01-01` },
            },
          },
        );
        assert.equal(report.response.status, 200, JSON.stringify(report.error));
        assert.doesNotMatch(JSON.stringify(report.data), /Paul|paul@/);
        return new Map(
          report.data?.items.map((item) => [
            item.siteId,
            { joined: item.joined, home: item.home },
          ]),
        );
      };
      const northBefore = await counts('staff-a', northId);
      as(learner);
      assert.deepEqual(await homes(), [[learner.personId, null]]);
      const found = await client.GET('/api/v1/me/home-site-choices', {
        params: { query: { query: 'fellowship' } },
      });
      assert.ok(found.data?.items.some((item) => item.siteId === hall));
      as({});
      assert.equal(
        (await client.GET('/api/v1/me/home-sites')).response.status,
        401,
      );
      assert.equal(
        (
          await client.GET('/api/v1/me/home-site-choices', {
            params: { query: { query: 'fellowship' } },
          })
        ).response.status,
        401,
      );
      as(learner);
      assert.equal(await setHome(parent.personId, hall), 404);
      assert.equal(await setHome(learner.personId, randomUUID()), 404);
      assert.equal(await setHome(learner.personId, hall), 200);
      assert.equal(await setHome(learner.personId, hall), 200);
      assert.deepEqual(await homes(), [[learner.personId, hall]]);

      // The church counts Paul as its member, once, for what he joined before
      // choosing it. Where he joined is counted separately.
      const northAfter = await counts('staff-a', northId);
      assert.equal(northAfter.get(hall)?.joined, northBefore.get(hall)?.joined);
      assert.equal(
        northAfter.get(hall)?.home,
        (northBefore.get(hall)?.home ?? 0) + 1,
      );

      // Moving church leaves the earlier church's count as it was.
      as(learner);
      assert.equal(await setHome(learner.personId, FIELDS_CAMPUS), 200);
      assert.deepEqual(await counts('staff-a', northId), northAfter);
      as(learner);
      assert.equal(await setHome(learner.personId, null), 200);
      assert.deepEqual(await homes(), [[learner.personId, null]]);
      const refused = await client.GET(
        '/api/v1/organizations/{organizationId}/reporting/participation-by-location',
        {
          params: {
            path: { organizationId: northId },
            query: { start: `${year}-01-01`, end: `${year + 1}-01-01` },
          },
        },
      );
      assert.equal(refused.response.status, 404);

      // Someone who leads one location sees that location and no other.
      const teacher = await signIn('teacher-a');
      assert.ok(northAfter.size > 1);
      await grantAndAcceptRoles(api, {
        organizationId: northId,
        operationId: HARBOR.operationId,
        grantor: 'staff-a',
        grantee: 'teacher-a',
        personId: teacher.personId,
        grants: [
          {
            assignmentId: randomUUID(),
            roleCode: 'site_leader',
            scopeKind: 'site',
            scopeId: hall,
          },
        ],
      });
      assert.deepEqual(
        await counts('teacher-a', northId),
        new Map([[hall, northAfter.get(hall)]]),
      );
    } finally {
      await api.close();
    }
  },
);
