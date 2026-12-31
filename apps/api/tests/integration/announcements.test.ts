import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import {
  accountMailbox,
  appointTeacher,
  approveLaunch,
  createAccount,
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
import { sendNotificationEmail } from './support/notification-email.js';

const DATABASE = 'becomuna_test_announcements';

void test(
  'A school announces to the people it chose, now or later, and sees what became of it',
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
      const { client, credentials, database } = api;
      const site = await foundSite(api, mailbox, {
        email: 'admin@example.test',
        siteName: 'Harbor SHCU',
      });
      await approveLaunch(api, site, await platformOperator(api));
      const { organizationId, operationId, siteId } = site;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const path = { organizationId };
      const as = (session: { credential?: string | null }) =>
        credentials.replace(session.credential ?? '');
      const person = async (email: string, givenName: string) => {
        const { credential, personId } = await createAccount(
          { client, credentials },
          mailbox,
          { email, givenName, familyName: 'Hopper', purpose: 'personal' },
        );
        return { credential: credential ?? '', personId };
      };
      const teacher = await person('teacher@example.test', 'Theo');
      const outsider = await person('outsider@example.test', 'Olga');
      const family = await createTeenager(api, mailbox, {
        familyName: 'Lovelace',
        teenager: { email: 'learner@example.test', givenName: 'Lena' },
        parent: { email: 'guardian@example.test', givenName: 'Gwen' },
      });
      as(site);
      const program = await offerProgram(api, {
        operationId,
        title: 'SHCU foundations',
        key: 'announcements',
      });
      const empty = await offerProgram(api, {
        operationId,
        title: 'Nobody yet',
        key: 'announcements-empty',
      });
      const { classId } = await openClass(api, {
        deploymentId: program.deploymentId,
        title: 'Clay',
        key: 'announcements',
        startsInDays: 5,
      });
      await appointTeacher(api, {
        organizationId,
        operationId,
        classId,
        administrator: site,
        teacher,
      });
      await enrollTeenager(api, {
        family,
        administrator: site,
        organizationId,
        deploymentId: program.deploymentId,
        classId,
        key: 'announcements',
        scope: { enrollment: true, learning: true },
      });

      // Only the learner asked for announcements by email.
      as(family.teenager);
      const choice = await client.PUT('/api/v1/me/channel-choices', {
        body: {
          id: randomUUID(),
          channel: 'email',
          purpose: 'communications',
          state: 'opted_in',
        },
      });
      assert.equal(choice.response.status, 200, JSON.stringify(choice.error));

      const places = () =>
        client.GET(
          '/api/v1/organizations/{organizationId}/announcement-places',
          { headers, params: { path } },
        );
      type PlaceKind = 'organization' | 'site' | 'program' | 'class';
      type Audience = 'everyone' | 'learners' | 'staff';
      const reach = (
        placeKind: PlaceKind,
        placeId: string,
        audience: Audience,
      ) =>
        client.GET(
          '/api/v1/organizations/{organizationId}/announcement-reach',
          {
            headers,
            params: { path, query: { placeKind, placeId, audience } },
          },
        );
      const announce = (
        kind: Exclude<PlaceKind, 'class'>,
        id: string,
        audience: Audience,
        title: string,
        more: { sendAt?: string; idempotencyKey?: string } = {},
      ) =>
        client.POST('/api/v1/organizations/{organizationId}/announcements', {
          headers,
          params: { path },
          body: {
            place: { kind, id },
            audience,
            title,
            body: `${title} for everyone it concerns.`,
            idempotencyKey: randomUUID(),
            ...more,
          },
        });
      const listed = () =>
        client.GET('/api/v1/organizations/{organizationId}/announcements', {
          headers,
          params: { path },
        });
      const mine = async () =>
        (
          await client.GET('/api/v1/me/organization-announcements', {
            headers,
          })
        ).data?.items ?? [];
      const report = (announcementId: string) =>
        client.GET('/api/v1/announcements/{announcementId}/report', {
          headers,
          params: { path: { announcementId } },
        });
      const people = (announcementId: string) =>
        client.GET('/api/v1/announcements/{announcementId}/people', {
          headers,
          params: { path: { announcementId } },
        });
      const withdraw = (announcementId: string) =>
        client.POST(
          '/api/v1/organization-announcements/{announcementId}/withdraw',
          { headers, params: { path: { announcementId } } },
        );
      /** What the sending pass does each time it runs. */
      const publishDue = () =>
        database.read(
          `SET ROLE becomuna_api_email;
           SELECT becomuna_auth.publish_due_announcements(100);`,
        );
      const followUp = () =>
        database.read(
          `SET ROLE becomuna_api_email;
           SELECT becomuna_auth.issue_follow_up_reminders(1000);`,
        );
      const reminders = async (source: string) =>
        (
          await client.GET('/api/v1/me/notifications', {
            headers,
            params: { query: { limit: 50 } },
          })
        ).data?.items.filter((item) => item.payload['source'] === source) ?? [];

      // Whoever runs the school sees every place, and how many it reaches.
      as(site);
      const offered = await places();
      assert.equal(offered.response.status, 200, JSON.stringify(offered.error));
      assert.equal(offered.data?.complete, true);
      assert.deepEqual(
        new Set(offered.data?.items.map((item) => `${item.kind}:${item.id}`)),
        new Set([
          `organization:${organizationId}`,
          `site:${siteId}`,
          `program:${program.deploymentId}`,
          `program:${empty.deploymentId}`,
          `class:${classId}`,
        ]),
      );
      const counts = async (...input: Parameters<typeof reach>) =>
        (await reach(...input)).data;
      assert.deepEqual(
        await counts('program', program.deploymentId, 'learners'),
        { learners: 1, family: 1, staff: 0 },
      );
      assert.deepEqual(
        await counts('program', program.deploymentId, 'everyone'),
        { learners: 1, family: 1, staff: 1 },
      );
      assert.deepEqual(await counts('site', siteId, 'everyone'), {
        learners: 1,
        family: 1,
        staff: 1,
      });
      assert.deepEqual(await counts('class', classId, 'learners'), {
        learners: 1,
        family: 1,
        staff: 0,
      });
      assert.deepEqual(
        await counts('program', empty.deploymentId, 'learners'),
        { learners: 0, family: 0, staff: 0 },
      );

      // Nobody else announces, counts or lists.
      for (const [session, status] of [
        [teacher, 404],
        [family.teenager, 404],
        [outsider, 404],
        [{ credential: '' }, 401],
      ] as const) {
        as(session);
        const refused = await Promise.all([
          places(),
          reach('organization', organizationId, 'everyone'),
          announce('organization', organizationId, 'everyone', 'Not allowed'),
          listed(),
        ]);
        for (const result of refused)
          assert.equal(result.response.status, status);
      }

      // Sent now, once, to the program's learners and their guardians.
      as(site);
      const key = randomUUID();
      const posted = await announce(
        'program',
        program.deploymentId,
        'learners',
        'Welcome week',
        { idempotencyKey: key },
      );
      assert.equal(posted.response.status, 200, JSON.stringify(posted.error));
      const announcementId = posted.data?.announcementId ?? '';
      const repeated = await announce(
        'program',
        program.deploymentId,
        'learners',
        'Welcome week',
        { idempotencyKey: key },
      );
      assert.equal(repeated.data?.announcementId, announcementId);
      assert.equal(
        (
          await announce(
            'program',
            program.deploymentId,
            'staff',
            'Welcome week',
            { idempotencyKey: key },
          )
        ).response.status,
        409,
      );
      const nobody = await announce(
        'program',
        empty.deploymentId,
        'learners',
        'Anyone there?',
      );
      assert.equal(nobody.response.status, 422);
      assert.match(JSON.stringify(nobody.error), /Nobody would receive this/);

      // Email goes only to the person who asked for it.
      const sent = (await sendNotificationEmail(database)).filter((mail) =>
        /announcement/i.test(mail.subject),
      );
      assert.deepEqual(
        sent.map((mail) => mail.to),
        ['learner@example.test'],
      );
      // The email names no announcement: it only says that there is one.
      assert.doesNotMatch(JSON.stringify(sent), /Welcome week/);

      // They read it in Messages; staff who were not told do not.
      as(family.teenager);
      const received = await mine();
      assert.deepEqual(
        received.map((item) => [
          item.announcementId,
          item.title,
          item.placeName,
          item.unread,
          item.isOwn,
        ]),
        [[announcementId, 'Welcome week', 'SHCU foundations', true, false]],
      );
      const opened = await client.POST(
        '/api/v1/me/notifications/{notificationId}/read',
        {
          headers,
          params: {
            path: { notificationId: received[0]?.notificationId ?? '' },
          },
        },
      );
      assert.equal(opened.response.status, 200);
      as(family.parent);
      assert.equal((await mine()).length, 1);
      as(teacher);
      assert.deepEqual(await mine(), []);
      assert.equal((await report(announcementId)).response.status, 404);
      assert.equal((await people(announcementId)).response.status, 404);
      assert.equal((await withdraw(announcementId)).response.status, 404);
      as({ credential: '' });
      for (const result of await Promise.all([
        client.GET('/api/v1/me/organization-announcements', { headers }),
        report(announcementId),
        people(announcementId),
        withdraw(announcementId),
      ]))
        assert.equal(result.response.status, 401);

      // The report counts delivery records, and names no one who opened it.
      as(site);
      const outcome = await report(announcementId);
      assert.equal(outcome.response.status, 200, JSON.stringify(outcome.error));
      assert.deepEqual(outcome.data, {
        told: 2,
        learners: 1,
        family: 1,
        staff: 0,
        opened: 1,
        muted: 0,
        email: [
          { outcome: 'sent', people: 1 },
          { outcome: 'off', people: 1 },
        ],
        push: [{ outcome: 'off', people: 2 }],
      });
      const told = await people(announcementId);
      assert.deepEqual(
        told.data?.items.map((item) => [
          item.name,
          item.part,
          item.email,
          item.push,
        ]),
        [
          ['Gwen Lovelace', 'family', 'off', 'off'],
          ['Lena Lovelace', 'learner', 'sent', 'off'],
        ],
      );

      // Staff only, to the whole organization.
      const staffNote = await announce(
        'organization',
        organizationId,
        'staff',
        'Staff meeting',
      );
      assert.equal(staffNote.response.status, 200);
      as(teacher);
      assert.deepEqual(
        (await mine()).map((item) => item.title),
        ['Staff meeting'],
      );
      as(family.teenager);
      assert.equal((await mine()).length, 1);

      // At a set time: nothing until then, and once when it comes.
      as(site);
      const soon = new Date(Date.now() + 3_600_000).toISOString();
      const shortly = () => new Date(Date.now() + 8_000).toISOString();
      const snowAt = shortly();
      const later = await announce('site', siteId, 'learners', 'Snow day', {
        sendAt: snowAt,
      });
      assert.equal(later.response.status, 200, JSON.stringify(later.error));
      const laterId = later.data?.announcementId ?? '';
      const cancelled = await announce(
        'site',
        siteId,
        'learners',
        'Never sent',
        { sendAt: soon },
      );
      assert.equal(
        (await withdraw(cancelled.data?.announcementId ?? '')).response.status,
        200,
      );
      const past = await announce('site', siteId, 'learners', 'Too late', {
        sendAt: new Date(Date.now() - 60_000).toISOString(),
      });
      assert.equal(past.response.status, 422);
      const waiting = (await listed()).data?.items.find(
        (item) => item.announcementId === laterId,
      );
      assert.equal(waiting?.publishedAt, null);
      assert.equal(waiting?.place.kind, 'site');
      publishDue();
      as(family.teenager);
      assert.equal((await mine()).length, 1);
      await wait(Date.parse(snowAt) - Date.now() + 500);
      publishDue();
      publishDue();
      assert.deepEqual(
        (await mine()).map((item) => item.title),
        ['Snow day', 'Welcome week'],
      );

      // Withdrawn: it leaves everyone's list, and the report stays honest.
      as(site);
      assert.equal((await withdraw(laterId)).response.status, 200);
      assert.equal((await report(laterId)).data?.opened, null);
      as(family.teenager);
      assert.deepEqual(
        (await mine()).map((item) => item.title),
        ['Welcome week'],
      );

      // A teacher's class announcement can wait too; only staff see it wait.
      const classPath = { path: { classId } };
      const classNews = async () =>
        (
          await client.GET('/api/v1/classes/{classId}/announcements', {
            headers,
            params: classPath,
          })
        ).data?.items ?? [];
      const classPost = (sendAt: string) =>
        client.POST('/api/v1/classes/{classId}/announcements', {
          headers,
          params: classPath,
          body: {
            title: 'Bring boots',
            body: 'The yard is muddy.',
            sendAt,
            idempotencyKey: randomUUID(),
          },
        });
      as(family.teenager);
      assert.equal((await classPost(soon)).response.status, 404);
      as(teacher);
      const bootsAt = shortly();
      const planned = await classPost(bootsAt);
      assert.equal(planned.response.status, 200, JSON.stringify(planned.error));
      assert.deepEqual(
        (await classNews()).map((item) => [item.title, item.waiting]),
        [['Bring boots', true]],
      );
      const classInbox = async () =>
        (await client.GET('/api/v1/me/class-announcements', { headers })).data
          ?.items ?? [];
      assert.deepEqual(await classInbox(), []);
      as(family.teenager);
      assert.deepEqual(await classNews(), []);
      await wait(Date.parse(bootsAt) - Date.now() + 500);
      publishDue();
      publishDue();
      assert.deepEqual(
        (await classNews()).map((item) => [item.title, item.waiting]),
        [['Bring boots', false]],
      );
      assert.equal((await classInbox()).length, 1);
      as(teacher);
      const classReport = await report(planned.data?.announcementId ?? '');
      assert.equal(classReport.data?.told, 2);
      assert.equal(classReport.data?.learners, 1);

      // A class about to start is announced once to the learner and guardian.
      followUp();
      followUp();
      for (const [session, guardian] of [
        [family.teenager, false],
        [family.parent, true],
      ] as const) {
        as(session);
        const starting = await reminders('class_starting');
        assert.equal(starting.length, 1);
        assert.equal(starting[0]?.payload['family'], guardian);
      }
      as(teacher);
      assert.deepEqual(await reminders('class_starting'), []);
    } finally {
      await api?.close();
    }
  },
);

void test(
  'Staff keep message templates for everyone or for themselves',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: `${DATABASE}_templates`,
        poolMax: 2,
        app: mailbox.options,
      });
      const { client, credentials } = api;
      const site = await foundSite(api, mailbox, {
        email: 'admin@example.test',
        siteName: 'Harbor SHCU',
      });
      await approveLaunch(api, site, await platformOperator(api));
      const { organizationId, operationId } = site;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const path = { organizationId };
      const as = (session: { credential?: string | null }) =>
        credentials.replace(session.credential ?? '');
      const person = async (email: string, givenName: string) => {
        const { credential, personId } = await createAccount(
          { client, credentials },
          mailbox,
          { email, givenName, familyName: 'Hopper', purpose: 'personal' },
        );
        return { credential: credential ?? '', personId };
      };
      const teacher = await person('teacher@example.test', 'Theo');
      const outsider = await person('outsider@example.test', 'Olga');
      as(site);
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'SHCU foundations',
        key: 'templates',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Clay',
        key: 'templates',
      });
      await appointTeacher(api, {
        organizationId,
        operationId,
        classId,
        administrator: site,
        teacher,
      });
      const wording = {
        name: 'First day',
        title: 'Your first day',
        body: 'Arrive ten minutes early.',
      };
      const create = (shared: boolean, idempotencyKey: string = randomUUID()) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/message-templates',
          {
            headers,
            params: { path },
            body: { ...wording, shared, idempotencyKey },
          },
        );
      const read = () =>
        client.GET('/api/v1/organizations/{organizationId}/message-templates', {
          headers,
          params: { path },
        });
      const change = (templateId: string, shared: boolean) =>
        client.PUT(
          '/api/v1/organizations/{organizationId}/message-templates/{templateId}',
          {
            headers,
            params: { path: { organizationId, templateId } },
            body: { ...wording, title: 'Changed', shared },
          },
        );
      const remove = (templateId: string) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/message-templates/{templateId}/remove',
          { headers, params: { path: { organizationId, templateId } } },
        );

      as(site);
      const key = randomUUID();
      const shared = await create(true, key);
      assert.equal(shared.response.status, 200, JSON.stringify(shared.error));
      const sharedId = shared.data?.templateId ?? '';
      assert.equal((await create(true, key)).data?.templateId, sharedId);

      // A teacher uses the shared one and keeps their own, but shares none.
      as(teacher);
      const own = await create(false);
      assert.equal(own.response.status, 200, JSON.stringify(own.error));
      const ownId = own.data?.templateId ?? '';
      assert.equal((await create(true)).response.status, 404);
      const seen = (await read()).data?.items ?? [];
      assert.deepEqual(
        new Map(
          seen.map((item) => [item.templateId, [item.shared, item.canChange]]),
        ),
        new Map([
          [sharedId, [true, false]],
          [ownId, [false, true]],
        ]),
      );
      assert.equal((await change(sharedId, true)).response.status, 404);
      assert.equal((await remove(sharedId)).response.status, 404);
      assert.equal((await change(ownId, false)).response.status, 200);

      // Nobody sees another person's own template, not even a manager.
      as(site);
      assert.deepEqual(
        (await read()).data?.items.map((item) => item.templateId),
        [sharedId],
      );
      assert.equal((await change(ownId, false)).response.status, 404);
      assert.equal((await remove(ownId)).response.status, 404);
      assert.equal((await change(sharedId, true)).response.status, 200);
      assert.equal((await read()).data?.items[0]?.title, 'Changed');
      assert.equal((await remove(sharedId)).response.status, 200);
      assert.deepEqual((await read()).data?.items, []);

      for (const [session, status] of [
        [outsider, 404],
        [{ credential: '' }, 401],
      ] as const) {
        as(session);
        for (const result of await Promise.all([
          read(),
          create(false),
          change(ownId, false),
          remove(ownId),
        ]))
          assert.equal(result.response.status, status);
      }
    } finally {
      await api?.close();
    }
  },
);
