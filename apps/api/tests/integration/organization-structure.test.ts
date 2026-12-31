import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { iterateCollection } from '@becomuna/sdk';
import {
  accountMailbox,
  contextHeaders,
  createAccount,
  fileStore,
  grantAndAcceptRoles,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const organizationId = 'f1000000-0000-4000-8000-000000000001';
const siteId = 'f1000000-0000-4000-8000-000000000004';
const operationId = 'f1000000-0000-4000-8000-000000000006';
/** Works for no organization until given a role at the first site. */
const uma = 'f1000000-0000-4000-8000-000000000027';
const structure = '/api/v1/organizations/{organizationId}/structure';

void test(
  'an organization says how many sites and operations it uses, and site staff can be invited to its events',
  disposableRun,
  async () => {
    const api = await startDisposableApi({
      database: 'becomuna_test_org_structure',
    });
    try {
      const { client, signIn } = api;
      const headers = contextHeaders(organizationId);
      const params = { path: { organizationId } };
      const read = () => client.GET(structure, { headers, params });
      const answer = (multipleSites: boolean, multipleOperations: boolean) =>
        client.PUT(structure, {
          headers,
          params,
          body: { multipleSites, multipleOperations },
        });
      const refused = (result: { response: Response }) =>
        assert.ok(
          [403, 404].includes(result.response.status),
          `status ${result.response.status}`,
        );

      // Someone outside the organization reads nothing.
      await signIn('outsider');
      refused(await read());

      // One of each, and not asked yet.
      await signIn('staff-a');
      assert.deepEqual((await read()).data, {
        organizationId,
        multipleSites: false,
        multipleOperations: false,
        siteCount: 1,
        operationCount: 1,
        onlySiteId: siteId,
        onlyOperationId: operationId,
        answeredAt: null,
      });

      // Answering No is an answer; repeating it records nothing more.
      const single = await answer(false, false);
      assert.equal(single.response.status, 200, JSON.stringify(single.error));
      assert.ok(single.data?.answeredAt);
      assert.deepEqual((await answer(false, false)).data, single.data);
      assert.equal(
        api.database.read(
          `SELECT count(*) FROM audit_events WHERE action='organization.structure.changed'`,
        ),
        '1',
      );

      // Yes to one level leaves the other alone, and can be undone while
      // there is still one of it.
      const several = (await answer(true, false)).data;
      assert.equal(several?.multipleSites, true);
      assert.equal(several.multipleOperations, false);
      assert.equal(several.onlyOperationId, operationId);
      assert.equal((await answer(false, false)).data?.multipleSites, false);

      // A second site counts whatever was answered, and blocks a No.
      const added = await client.POST(
        '/api/v1/organizations/{organizationId}/sites',
        {
          headers,
          params,
          body: {
            id: randomUUID(),
            operationId,
            name: 'Second hall',
            kind: 'physical',
            timezone: 'America/Los_Angeles',
          },
        },
      );
      assert.equal(added.response.status, 201, JSON.stringify(added.error));
      const grown = (await read()).data;
      assert.equal(grown?.multipleSites, true);
      assert.equal(grown.siteCount, 2);
      assert.equal(grown.onlySiteId, null);
      assert.equal((await answer(false, false)).response.status, 422);

      // An event of the operation does not find someone with no role here.
      const eventId = randomUUID();
      const starts = Date.now() + 2 * 86_400_000;
      const event = await client.PUT('/api/v1/organization-events/{eventId}', {
        headers,
        params: { path: { eventId } },
        body: {
          operationId,
          title: 'Open evening',
          purpose: 'community',
          visibility: 'members',
          startsAt: new Date(starts).toISOString(),
          endsAt: new Date(starts + 3_600_000).toISOString(),
          timezone: 'America/Los_Angeles',
        },
      });
      assert.ok(event.response.ok, JSON.stringify(event.error));
      const search = async () =>
        (
          await client.GET('/api/v1/organization-events/invitee-candidates', {
            headers,
            params: { query: { operationId, query: 'uma' } },
          })
        ).data?.items;
      const invite = () =>
        client.PUT(
          '/api/v1/organization-events/{eventId}/invitees/{personId}',
          { headers, params: { path: { eventId, personId: uma } } },
        );
      assert.deepEqual(await search(), []);
      assert.equal((await invite()).response.ok, false);

      // Teaching at one site makes them part of it: they read the structure
      // but cannot change it, and are found and invited.
      await grantAndAcceptRoles(api, {
        organizationId,
        grantor: 'staff-a',
        grantee: 'outsider',
        personId: uma,
        grants: [
          {
            assignmentId: randomUUID(),
            roleCode: 'teacher',
            scopeKind: 'site',
            scopeId: siteId,
          },
        ],
      });
      assert.equal((await read()).data?.siteCount, 2);
      refused(await answer(true, true));
      await signIn('staff-a');
      assert.deepEqual(await search(), [
        { personId: uma, displayName: 'Uma Outsider' },
      ]);
      const invited = await invite();
      assert.equal(invited.response.status, 200, JSON.stringify(invited.error));
    } finally {
      await api.close();
    }
  },
);

void test(
  'the organization page lists every operation and site when there is more than one page of them',
  disposableRun,
  async () => {
    const api = await startDisposableApi({
      database: 'becomuna_test_org_long_lists',
    });
    try {
      const { client, signIn } = api;
      const headers = contextHeaders(organizationId);
      const path = { organizationId };
      /** The largest page the API gives, as the organization page asks for. */
      const limit = 99;
      const query = (cursor: string | null) => ({
        limit,
        ...(cursor ? { cursor } : {}),
      });
      const readOperations = (cursor: string | null) =>
        client.GET('/api/v1/organizations/{organizationId}/operations', {
          headers,
          params: { path, query: query(cursor) },
        });
      const readSites = (cursor: string | null) =>
        client.GET('/api/v1/organizations/{organizationId}/sites', {
          headers,
          params: { path, query: query(cursor) },
        });

      await signIn('staff-a');
      const operationIds = [operationId];
      const siteIds = [siteId];
      for (let number = 1; number <= limit + 6; number += 1) {
        const operation = randomUUID();
        const site = randomUUID();
        const madeOperation = await client.POST(
          '/api/v1/organizations/{organizationId}/operations',
          {
            headers,
            params: { path },
            body: {
              id: operation,
              name: `Program ${number}`,
              kind: 'community_learning',
            },
          },
        );
        assert.equal(
          madeOperation.response.status,
          201,
          JSON.stringify(madeOperation.error),
        );
        const madeSite = await client.POST(
          '/api/v1/organizations/{organizationId}/sites',
          {
            headers,
            params: { path },
            body: {
              id: site,
              operationId,
              name: `Hall ${number}`,
              kind: 'physical',
              timezone: 'America/Los_Angeles',
            },
          },
        );
        assert.equal(
          madeSite.response.status,
          201,
          JSON.stringify(madeSite.error),
        );
        operationIds.push(operation);
        siteIds.push(site);
      }

      const lists = [
        { read: readOperations, expected: operationIds },
        { read: readSites, expected: siteIds },
      ];
      for (const { read, expected } of lists) {
        const pages: number[] = [];
        const found = await iterateCollection(async (cursor) => {
          const page = await read(cursor);
          assert.ok(page.data, JSON.stringify(page.error));
          pages.push(page.data.items.length);
          return page.data;
        });
        // A full page, then the rest: nothing missing, nothing twice.
        assert.deepEqual(pages, [limit, expected.length - limit]);
        assert.equal(found.complete, true);
        assert.deepEqual(
          found.items.map((item) => item.id).sort(),
          [...expected].sort(),
        );
      }

      // Someone outside the organization gets no page of either list.
      const second = (await readSites(null)).data?.nextCursor ?? null;
      assert.ok(second);
      await signIn('outsider');
      for (const { read } of lists)
        for (const cursor of [null, second]) {
          const { response, data } = await read(cursor);
          assert.ok(
            [403, 404].includes(response.status),
            `status ${response.status}`,
          );
          assert.equal(data, undefined);
        }
    } finally {
      await api.close();
    }
  },
);

void test(
  'an administrator works in the whole organization and a site leader only at their site',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_org_highest_access',
      app: { ...mailbox.options, ...fileStore().options },
    });
    try {
      const { client, credentials, signIn } = api;
      const enrollmentId = 'f1000000-0000-4000-8000-000000000033';
      const classId = 'f1000000-0000-4000-8000-000000000030';
      const elsewhere = {
        organizationId: 'f1000000-0000-4000-8000-000000000002',
        operationId: 'f1000000-0000-4000-8000-000000000007',
      };
      const here = { organizationId, operationId };

      // Two people with no other role here or anywhere.
      const join = async (
        name: string,
        roleCode: 'organization_administrator' | 'site_leader',
        scopeKind: 'organization' | 'site',
        scopeId: string,
      ) => {
        const account = await createAccount(api, mailbox, {
          email: `${name}@example.test`,
          purpose: 'personal',
          givenName: name,
          familyName: 'Synthetic',
        });
        const credential = account.credential ?? '';
        await grantAndAcceptRoles(
          {
            client,
            signIn: async (subject) => {
              if (subject !== name) return signIn(subject);
              credentials.replace(credential);
              return account;
            },
          },
          {
            organizationId,
            grantor: 'staff-a',
            grantee: name,
            personId: account.personId,
            grants: [
              { assignmentId: randomUUID(), roleCode, scopeKind, scopeId },
            ],
          },
        );
        return {
          personId: account.personId,
          use: () => credentials.replace(credential),
        };
      };
      const administrator = await join(
        'avery',
        'organization_administrator',
        'organization',
        organizationId,
      );
      const leader = await join('lee', 'site_leader', 'site', siteId);

      type Place = typeof here;
      const daysAgo = (days: number) =>
        new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
      const scope = (place: Place) => ({
        headers: contextHeaders(place.organizationId, place.operationId),
      });
      /** One request of each kind of work a registrar or teacher does. */
      const work = {
        catalog: (place: Place) =>
          client.POST('/api/v1/curriculum/drafts', {
            ...scope(place),
            body: {
              operationId: place.operationId,
              title: 'Boat building',
              code: `BOAT-${randomUUID().slice(0, 8)}`,
              revision: 1,
              units: [
                {
                  title: 'Hulls',
                  lessons: [
                    {
                      title: 'Planks',
                      activities: [{ title: 'Bend a plank', kind: 'exercise' }],
                    },
                  ],
                },
              ],
              idempotencyKey: randomUUID(),
            },
          }),
        admissions: (place: Place) =>
          client.GET('/api/v1/operations/{operationId}/applications', {
            ...scope(place),
            params: { path: { operationId: place.operationId } },
          }),
        attendance: (place: Place) =>
          client.GET('/api/v1/daily-attendance', {
            ...scope(place),
            params: { query: { operationId: place.operationId } },
          }),
        records: (place: Place) =>
          client.GET('/api/v1/diplomas', {
            ...scope(place),
            params: { query: { operationId: place.operationId } },
          }),
        conference: (place: Place) =>
          client.POST('/api/v1/conference-series', {
            ...scope(place),
            body: {
              operationId: place.operationId,
              title: 'Autumn conferences',
              idempotencyKey: randomUUID(),
            },
          }),
        event: (place: Place) =>
          client.PUT('/api/v1/organization-events/{eventId}', {
            ...scope(place),
            params: { path: { eventId: randomUUID() } },
            body: {
              operationId: place.operationId,
              title: 'Open evening',
              purpose: 'community',
              visibility: 'members',
              startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
              endsAt: new Date(Date.now() + 2.1 * 86_400_000).toISOString(),
              timezone: 'America/Los_Angeles',
            },
          }),
        upload: (place: Place) =>
          client.POST('/api/v1/files/uploads', {
            ...scope(place),
            body: {
              operationId: place.operationId,
              contentType: 'application/pdf',
              size: 100,
              sha256: 'a'.repeat(64),
              idempotencyKey: randomUUID(),
            },
          }),
      };
      type Kind = keyof typeof work;
      const kinds = Object.keys(work) as Kind[];
      const outcomes = async (place: Place) => {
        const found: Partial<Record<Kind, string>> = {};
        for (const kind of kinds) {
          const { response, error } = await work[kind](place);
          found[kind] = response.ok
            ? 'accepted'
            : [403, 404].includes(response.status)
              ? 'refused'
              : `${response.status} ${JSON.stringify(error)}`;
        }
        return found;
      };
      const all = (
        outcome: string,
        except: Partial<Record<Kind, string>> = {},
      ) => ({
        ...Object.fromEntries(kinds.map((kind) => [kind, outcome])),
        ...except,
      });
      const setPrice = () =>
        client.POST(
          '/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices',
          {
            headers: contextHeaders(organizationId),
            params: {
              path: {
                organizationId,
                offeringVersionId: 'f1000000-0000-4000-8000-00000000000e',
              },
            },
            body: {
              amount: '25',
              currency: 'USD',
              validFrom: null,
              idempotencyKey: randomUUID(),
            },
          },
        );
      const invoices = async () => {
        const { response, data } = await client.GET(
          '/api/v1/organizations/{organizationId}/invoices',
          {
            headers: contextHeaders(organizationId),
            params: { path: { organizationId } },
          },
        );
        assert.equal(response.status, 200);
        return data?.items.length ?? 0;
      };
      const health = () =>
        client.GET('/api/v1/student-health/students', {
          ...scope(here),
          params: { query: { operationId } },
        });
      const mark = (attendanceDate: string) =>
        client.POST('/api/v1/daily-attendance', {
          ...scope(here),
          body: {
            enrollmentId,
            attendanceDate,
            state: 'absent',
            presenceIds: [],
            idempotencyKey: randomUUID(),
          },
        });
      const gradebook = () =>
        client.GET('/api/v1/classes/{classId}/gradebook-items', {
          ...scope(here),
          params: { path: { classId } },
        });
      const joinClassStaff = async (personId: string) => {
        const placement = {
          assignmentId: randomUUID(),
          personId,
          role: 'teacher' as const,
          validFrom: new Date().toISOString(),
        };
        const inProgram = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments',
          { ...scope(here), params: { path: here }, body: placement },
        );
        assert.equal(
          inProgram.response.status,
          200,
          JSON.stringify(inProgram.error),
        );
        const inClass = await client.POST(
          '/api/v1/classes/{classId}/staff-assignments',
          {
            ...scope(here),
            params: { path: { classId } },
            body: { ...placement, assignmentId: randomUUID() },
          },
        );
        assert.equal(
          inClass.response.status,
          200,
          JSON.stringify(inClass.error),
        );
      };

      // While the organization has one site, its leader does what an
      // administrator does, but for money.
      administrator.use();
      assert.deepEqual(await outcomes(here), all('accepted'));
      const marked = await mark(daysAgo(2));
      assert.equal(marked.response.status, 200, JSON.stringify(marked.error));
      const priced = await setPrice();
      assert.equal(priced.response.status, 200, JSON.stringify(priced.error));
      assert.ok((await invoices()) > 0);
      assert.deepEqual(await outcomes(elsewhere), all('refused'));
      assert.equal((await health()).response.status, 404);
      leader.use();
      assert.deepEqual(await outcomes(here), all('accepted'));
      assert.equal((await mark(daysAgo(3))).response.status, 200);
      assert.ok([403, 404].includes((await setPrice()).response.status));
      assert.equal(await invoices(), 0);
      assert.equal((await health()).response.status, 404);
      assert.deepEqual(await outcomes(elsewhere), all('refused'));

      // A gradebook opens to the class's staff. Both can be placed there.
      assert.equal((await gradebook()).response.status, 404);
      administrator.use();
      assert.equal((await gradebook()).response.status, 404);
      await joinClassStaff(administrator.personId);
      await joinClassStaff(leader.personId);
      for (const person of [administrator, leader]) {
        person.use();
        const { response, data } = await gradebook();
        assert.equal(response.status, 200);
        assert.ok((data?.items.length ?? 0) > 0);
      }

      // A second program at a second site. The leader does not reach it, and
      // no longer the catalog and records both sites share.
      administrator.use();
      const annex = { organizationId, operationId: randomUUID() };
      const program = await client.POST(
        '/api/v1/organizations/{organizationId}/operations',
        {
          headers: contextHeaders(organizationId),
          params: { path: { organizationId } },
          body: {
            id: annex.operationId,
            name: 'Annex learning',
            kind: 'community_learning',
          },
        },
      );
      assert.equal(program.response.status, 201, JSON.stringify(program.error));
      const site = await client.POST(
        '/api/v1/organizations/{organizationId}/sites',
        {
          headers: contextHeaders(organizationId),
          params: { path: { organizationId } },
          body: {
            id: randomUUID(),
            operationId: annex.operationId,
            name: 'Annex',
            kind: 'physical',
            timezone: 'America/Los_Angeles',
          },
        },
      );
      assert.equal(site.response.status, 201, JSON.stringify(site.error));
      assert.deepEqual(await outcomes(annex), all('accepted'));
      const misplaced = await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments',
        {
          ...scope(annex),
          params: { path: annex },
          body: {
            assignmentId: randomUUID(),
            personId: leader.personId,
            role: 'teacher',
            validFrom: new Date().toISOString(),
          },
        },
      );
      assert.ok([403, 404].includes(misplaced.response.status));
      leader.use();
      assert.deepEqual(await outcomes(annex), all('refused'));
      assert.deepEqual(
        await outcomes(here),
        all('accepted', { catalog: 'refused', records: 'refused' }),
      );
    } finally {
      await api.close();
    }
  },
);
