import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { accountMailbox } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';
import { sendNotificationEmail } from './support/notification-email.js';

const DATABASE = 'becomuna_test_private_messages';

void test(
  'People write privately, block and report, and a learner alerts the safeguarding team',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      const mailbox = accountMailbox();
      api = await startDisposableApi({
        database: DATABASE,
        poolMax: 2,
        app: mailbox.options,
      });
      const { client, credentials, database } = api;
      const psql = api.database.read;
      const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

      /** A new person signs up and creates a site in a new organization. */
      const signUp = async (email: string, siteName: string) => {
        const sent = await client.POST('/api/v1/site-signups', {
          body: {
            email,
            givenName: 'Ada',
            familyName: 'Lovelace',
            siteName,
            timezone: 'America/New_York',
            siteKind: 'physical',
          },
        });
        assert.equal(sent.response.status, 202);
        const challengeId = sent.data?.challengeId ?? '';
        await settle();
        const created = await client.POST(
          '/api/v1/site-signups/{challengeId}/completion',
          {
            params: { path: { challengeId } },
            body: {
              email,
              code: mailbox.codes.get(challengeId) ?? '',
              accessCode: 'Curriculum-Reads-2026!',
            },
          },
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };
      const admin1 = await signUp('admin@example.test', 'Message Site');
      const teacher = await signUp('teacher@example.test', 'Teacher Site');
      const learner = await signUp('learner@example.test', 'Learner Site');
      const guardian = await signUp('guardian@example.test', 'Guardian Site');
      const organizationId = admin1.site.organizationId;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const path = { organizationId };
      const personOf = (id: string) =>
        psql(
          `SELECT DISTINCT ra.person_id FROM role_assignments ra
           WHERE becomuna_auth.organization_of_ref(ra.scope_id)='${id}'`,
        );
      const teacherId = personOf(teacher.site.organizationId);
      const learnerId = personOf(learner.site.organizationId);
      const guardianId = personOf(guardian.site.organizationId);
      const [operation, program, version, offering, offeringVersion] =
        Array.from({ length: 5 }, () => randomUUID());
      const [deployment, classId, enrollment] = Array.from({ length: 3 }, () =>
        randomUUID(),
      );
      psql(
        `UPDATE organizations SET status='active';
         UPDATE sites SET status='active';
         -- The two hold no role besides the ones given here.
         UPDATE role_assignments SET revoked_at=now() WHERE person_id IN ('${teacherId}','${learnerId}','${guardianId}');
         INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
           VALUES(gen_random_uuid(),'${guardianId}','${learnerId}','{"learning":true}','${teacherId}',now()-interval '1 day');
         UPDATE persons SET given_name='Theo' WHERE id='${teacherId}';
         UPDATE persons SET given_name='Lena' WHERE id='${learnerId}';
         INSERT INTO operations(id,operator_id,name,kind,status) VALUES('${operation}','${organizationId}','Messages','school','active');
         INSERT INTO entity_refs(id,operation_id,kind) VALUES(gen_random_uuid(),'${operation}','operation') ON CONFLICT DO NOTHING;
         INSERT INTO programs(id,publisher_id,title,status) VALUES('${program}','${organizationId}','Program','active');
         INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES('${version}','${program}',1,'Fixture','{}','published');
         INSERT INTO offerings(id,program_id,title,status) VALUES('${offering}','${program}','Offering','available');
         INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES('${offeringVersion}','${offering}','${version}',1,'{}','published');
         INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES('${deployment}','${operation}','${offeringVersion}','Now','active');
         INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES('${classId}','${deployment}','Clay','active','onsite',10);
         INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES(gen_random_uuid(),'${classId}','${teacherId}','teacher',now()-interval '1 day');
         INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT gen_random_uuid(),'${teacherId}',becomuna_auth.ensure_role('teacher','Teacher'),e.id,now()-interval '1 day'
           FROM entity_refs e WHERE e.operation_id='${operation}' AND e.kind='operation';
         SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('teacher','Teacher'),'read_learner');
         SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('teacher','Teacher'),'manage_delivery');
         INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES('${enrollment}','${learnerId}','${deployment}','active',now()-interval '1 day');
         INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
           VALUES(gen_random_uuid(),'${classId}','${enrollment}','${learnerId}','active','noncredit',now()-interval '1 day','${deployment}','${operation}');`,
      );
      const as = (session: { credential?: string | null }) =>
        credentials.replace(session.credential ?? '');
      const sendEmail = () => sendNotificationEmail(database);
      const contacts = async (query: { search?: string } = {}) => {
        const read = await client.GET('/api/v1/me/message-contacts', {
          headers,
          params: { query },
        });
        assert.equal(read.response.status, 200);
        return (read.data?.items ?? []).map((item) => item.personId);
      };

      as(learner);
      assert.ok((await contacts()).includes(teacherId));
      assert.deepEqual(await contacts({ search: 'theo' }), [teacherId]);
      const start = (idempotencyKey: string, recipientId = teacherId) =>
        client.POST('/api/v1/organizations/{organizationId}/private-threads', {
          headers,
          params: { path },
          body: { recipientId, subject: 'Clay', body: 'Hello', idempotencyKey },
        });
      const key = randomUUID();
      const started = await start(key);
      assert.equal(started.response.status, 200, JSON.stringify(started.error));
      assert.deepEqual((await start(key)).data, started.data);
      assert.equal((await start(randomUUID(), learnerId)).response.status, 404);
      const threadId = started.data?.threadId ?? '';
      const thread = { headers, params: { path: { threadId } } };

      // A guardian without a workspace reads it, and does nothing else.
      const childThreads = () =>
        client.GET('/api/v1/dependents/{learnerId}/message-threads', {
          params: { path: { learnerId }, query: { limit: 50 } },
        });
      const childMessages = (id = threadId) =>
        client.GET(
          '/api/v1/dependents/{learnerId}/message-threads/{threadId}/messages',
          {
            params: {
              path: { learnerId, threadId: id },
              query: { limit: 50 },
            },
          },
        );
      as(guardian);
      const shared = await childThreads();
      assert.equal(shared.response.status, 200, JSON.stringify(shared.error));
      assert.deepEqual(
        shared.data?.items.map((item) => [
          item.threadId,
          item.staffName,
          item.subject,
        ]),
        [[threadId, 'Theo Lovelace', 'Clay']],
      );
      assert.deepEqual(
        (await childMessages()).data?.items.map((item) => [
          item.authorName,
          item.body,
        ]),
        [['Lena Lovelace', 'Hello']],
      );
      assert.equal((await childMessages(randomUUID())).response.status, 404);
      const guardianReply = await client.POST(
        '/api/v1/me/communication-threads/{threadId}/messages',
        {
          params: { path: { threadId } },
          body: { body: 'Hi', idempotencyKey: randomUUID() },
        },
      );
      assert.equal(guardianReply.response.status, 404);
      as(admin1);
      assert.equal((await childThreads()).response.status, 404);

      as(teacher);
      assert.equal((await childMessages()).response.status, 404);
      const people = await client.GET('/api/v1/me/message-contacts', {
        headers,
        params: { query: {} },
      });
      assert.deepEqual(
        people.data?.items
          .filter((item) => item.guardiansCanRead)
          .map((item) => item.personId),
        [learnerId],
      );
      const inbox = await client.GET('/api/v1/me/communication-threads', {
        headers,
        params: { query: { limit: 50 } },
      });
      const listed = inbox.data?.items.find(
        (item) => item.threadId === threadId,
      );
      assert.equal(listed?.classId, null);
      assert.equal(listed?.canPost, true);
      assert.equal(listed?.guardiansCanRead, true);
      const context = async () =>
        (
          await client.GET(
            '/api/v1/me/communication-threads/{threadId}/private-context',
            thread,
          )
        ).data;
      assert.equal((await context())?.canBlock, true);
      // The learner asks for message email, and to see how a message starts.
      const choose = async (purpose: string) => {
        as(learner);
        const saved = await client.PUT('/api/v1/me/channel-choices', {
          body: {
            id: randomUUID(),
            channel: 'email',
            purpose,
            state: 'opted_in',
          },
        });
        assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
      };
      await choose('communications');
      await choose('previews');
      as(teacher);
      const answerWith = (body: string) =>
        client.POST('/api/v1/me/communication-threads/{threadId}/messages', {
          ...thread,
          body: { body, idempotencyKey: randomUUID() },
        });
      const reply = await answerWith('Red clay');
      assert.equal(reply.response.status, 200, JSON.stringify(reply.error));
      const emails = (await sendEmail()).filter(({ subject }) =>
        subject.startsWith('New message'),
      );
      assert.deepEqual(
        emails.map(({ to, subject }) => [to, subject]),
        [['learner@example.test', 'New message from Theo Lovelace']],
      );
      assert.match(emails[0]?.text ?? '', /\n\nRed clay\n\n/);
      // The inbox says who and what, and each reader's marks are their own.
      const readInbox = async () => {
        const read = await client.GET('/api/v1/me/communication-threads', {
          headers,
          params: { query: { limit: 50 } },
        });
        return read.data?.items.find((item) => item.threadId === threadId);
      };
      const mark = (body: { followUp?: boolean; unread?: boolean }) =>
        client.PUT('/api/v1/me/communication-threads/{threadId}/mark', {
          ...thread,
          body,
        });
      const markRead = () =>
        client.POST('/api/v1/me/communication-threads/{threadId}/read', thread);
      as(learner);
      // The notification names the writer and conversation, and stores neither.
      const messageNotice = async () =>
        (
          await client.GET('/api/v1/me/notifications', {
            headers,
            params: { query: { limit: 50 } },
          })
        ).data?.items.find((item) => item.payload['threadId'] === threadId);
      const notice = await messageNotice();
      assert.deepEqual(notice?.context, {
        personName: 'Theo Lovelace',
        title: 'Clay',
        preview: 'Red clay',
      });
      assert.doesNotMatch(JSON.stringify(notice?.payload), /Theo|Clay/);
      assert.ok(notice);
      // Its email opens it, and nobody else can.
      assert.ok(
        emails[0]?.text.includes(`/notifications/${notice.id}\n`),
        emails[0]?.text,
      );
      const one = { headers, params: { path: { notificationId: notice.id } } };
      const snooze = async (until: string | null) =>
        (
          await client.POST(
            '/api/v1/me/notifications/{notificationId}/snooze',
            { ...one, body: { until } },
          )
        ).response.status;
      const openNotice = () =>
        client.GET('/api/v1/me/notifications/{notificationId}', one);
      assert.deepEqual((await openNotice()).data, notice);
      as(teacher);
      assert.equal((await openNotice()).response.status, 404);
      assert.equal(await snooze(null), 404);
      as(learner);
      // Snoozed, it leaves the list and the count until it is shown again.
      assert.equal(await snooze('2020-01-01T00:00:00.000Z'), 400);
      assert.equal(
        await snooze(new Date(Date.now() + 3_600_000).toISOString()),
        200,
      );
      assert.equal(await messageNotice(), undefined);
      const snoozed = await client.GET('/api/v1/me/notifications', {
        headers,
        params: { query: { state: 'snoozed' } },
      });
      assert.deepEqual(
        snoozed.data?.items.map((item) => item.id),
        [notice.id],
      );
      assert.equal(await snooze(null), 200);
      assert.equal((await messageNotice())?.state, 'unread');
      // Muted, the conversation is named in settings and can be unmuted.
      const muteOf = {
        headers,
        params: {
          path: { kind: 'conversation' as const, subjectId: threadId },
        },
      };
      const mutePath =
        '/api/v1/me/notification-mutes/{kind}/{subjectId}' as const;
      as(admin1);
      assert.equal((await client.PUT(mutePath, muteOf)).response.status, 404);
      as(learner);
      assert.equal((await client.PUT(mutePath, muteOf)).response.status, 200);
      const muted = await client.GET('/api/v1/me/notification-mutes', {
        headers,
      });
      assert.deepEqual(
        muted.data?.items.map((item) => [item.kind, item.title]),
        [['conversation', 'Theo Lovelace: Clay']],
      );
      assert.deepEqual(
        [(await messageNotice())?.state, (await messageNotice())?.muted],
        ['read', true],
      );
      assert.equal(
        (await client.DELETE(mutePath, muteOf)).response.status,
        200,
      );
      // Signed out, nobody reads or changes what is muted.
      as({ credential: null });
      assert.equal(
        (await client.GET('/api/v1/me/notification-mutes', { headers }))
          .response.status,
        401,
      );
      assert.equal(
        (await client.DELETE(mutePath, muteOf)).response.status,
        401,
      );
      as(learner);
      const waiting = await readInbox();
      assert.equal(waiting?.peerId, teacherId);
      assert.equal(waiting?.peerName, 'Theo Lovelace');
      assert.equal(waiting?.messageCount, 2);
      assert.equal(waiting?.unreadCount, 1);
      assert.equal(waiting?.firstMessage?.body, 'Hello');
      assert.equal(waiting?.lastMessage?.body, 'Red clay');
      assert.equal(waiting?.ownMessage?.body, 'Hello');
      await client.POST(
        '/api/v1/me/notifications/{notificationId}/unread',
        one,
      );
      assert.equal((await markRead()).response.status, 200);
      assert.equal((await readInbox())?.unreadCount, 0);
      // Reading the conversation read its notification.
      assert.equal((await messageNotice())?.state, 'read');
      assert.equal(
        (await mark({ followUp: true, unread: true })).response.status,
        200,
      );
      const marked = await readInbox();
      assert.deepEqual([marked?.followUp, marked?.markedUnread], [true, true]);
      assert.equal((await markRead()).response.status, 200);
      const opened = await readInbox();
      assert.deepEqual([opened?.followUp, opened?.markedUnread], [true, false]);
      const learnerClasses = await client.GET('/api/v1/me/message-classes', {
        headers,
      });
      assert.deepEqual(
        learnerClasses.data?.items.map((item) => [
          item.classId,
          item.title,
          item.teaches,
        ]),
        [[classId, 'Clay', false]],
      );
      // Someone outside the conversation cannot mark it, or learn it exists.
      as(admin1);
      assert.equal((await mark({ followUp: true })).response.status, 404);
      assert.equal((await markRead()).response.status, 404);
      // Nobody reads classes or announcements signed out.
      credentials.replace('');
      const signedOut = await Promise.all([
        client.GET('/api/v1/me/message-classes', { headers }),
        client.GET('/api/v1/me/class-announcements', { headers }),
      ]);
      assert.deepEqual(
        signedOut.map((result) => result.response.status),
        [401, 401],
      );
      as(teacher);
      assert.equal((await readInbox())?.followUp, false);
      assert.deepEqual(
        (
          await client.GET('/api/v1/me/message-classes', { headers })
        ).data?.items.map((item) => [item.classId, item.teaches]),
        [[classId, true]],
      );
      const announcementList = await client.GET(
        '/api/v1/me/class-announcements',
        { headers, params: { query: { limit: 50 } } },
      );
      assert.deepEqual(announcementList.data?.items, []);
      // Class staff are named to their class without a site display name.
      const post = await client.POST('/api/v1/classes/{classId}/discussions', {
        headers,
        params: { path: { classId: classId ?? '' } },
        body: {
          subject: 'Boots',
          body: 'The yard is muddy',
          idempotencyKey: randomUUID(),
        },
      });
      assert.equal(post.response.status, 200, JSON.stringify(post.error));
      as(learner);
      const classPost = (
        await client.GET('/api/v1/me/communication-threads', {
          headers,
          params: { query: { limit: 50 } },
        })
      ).data?.items.find((item) => item.subject === 'Boots');
      assert.equal(classPost?.classTitle, 'Clay');
      assert.equal(classPost?.firstMessage?.authorName, 'Theo Lovelace');
      // The same class and thread must respect the staff/learner boundary
      // through the generated API, including persisted lock and moderation.
      const discussionId = post.data?.threadId ?? '';
      assert.ok(discussionId);
      const classPath = { classId: classId ?? '' };
      const listDiscussions = () =>
        client.GET('/api/v1/classes/{classId}/discussions', {
          headers,
          params: { path: classPath, query: { limit: 50 } },
        });
      const createDiscussion = () =>
        client.POST('/api/v1/classes/{classId}/discussions', {
          headers,
          params: { path: classPath },
          body: {
            subject: 'Unauthorized topic',
            body: 'Must not publish',
            idempotencyKey: randomUUID(),
          },
        });
      const lockDiscussion = (expectedHead: string, locked: boolean) =>
        client.POST('/api/v1/classes/{classId}/discussions/{threadId}/lock', {
          headers,
          params: { path: { ...classPath, threadId: discussionId } },
          body: { expectedHead, locked, idempotencyKey: randomUUID() },
        });
      const messages = () =>
        client.GET('/api/v1/me/communication-threads/{threadId}/messages', {
          headers,
          params: { path: { threadId: discussionId }, query: { limit: 50 } },
        });
      const learnerDiscussions = await listDiscussions();
      assert.equal(learnerDiscussions.response.status, 200);
      const topic = learnerDiscussions.data?.items.find(
        (item) => item.threadId === discussionId,
      );
      assert.ok(topic);
      assert.deepEqual(
        [topic.subject, topic.locked, topic.canManage],
        ['Boots', false, false],
      );
      const message = (await messages()).data?.items.find(
        (item) => item.body === 'The yard is muddy',
      );
      assert.ok(message);
      const hide = () =>
        client.POST(
          '/api/v1/me/communication-threads/{threadId}/messages/{messageId}/moderation',
          {
            headers,
            params: {
              path: { threadId: discussionId, messageId: message.messageId },
            },
            body: {
              reason: 'Remove outdated instruction',
              idempotencyKey: randomUUID(),
            },
          },
        );
      assert.equal((await createDiscussion()).response.status, 404);
      assert.equal(
        (await lockDiscussion(topic.headEventId, true)).response.status,
        404,
      );
      assert.equal((await hide()).response.status, 404);
      as(guardian);
      assert.equal((await listDiscussions()).response.status, 404);
      as(teacher);
      const staffList = await listDiscussions();
      const staffTopic = staffList.data?.items.find(
        (item) => item.threadId === discussionId,
      );
      assert.ok(staffTopic?.canManage);
      assert.equal(
        (await lockDiscussion(staffTopic.headEventId, true)).response.status,
        200,
      );
      as(learner);
      const locked = (await listDiscussions()).data?.items.find(
        (item) => item.threadId === discussionId,
      );
      assert.ok(locked?.locked);
      assert.notEqual(locked.headEventId, topic.headEventId);
      assert.equal(
        (
          await client.POST(
            '/api/v1/me/communication-threads/{threadId}/messages',
            {
              headers,
              params: { path: { threadId: discussionId } },
              body: {
                body: 'Reply while locked',
                idempotencyKey: randomUUID(),
              },
            },
          )
        ).response.status,
        422,
      );
      as(teacher);
      assert.equal(
        (await lockDiscussion(locked.headEventId, false)).response.status,
        200,
      );
      assert.equal((await hide()).response.status, 200);
      as(learner);
      const reopenedList = await listDiscussions();
      assert.equal(reopenedList.response.status, 200);
      const reopened = reopenedList.data?.items.find(
        (item) => item.threadId === discussionId,
      );
      assert.equal(reopened?.locked, false);
      assert.ok(
        reopenedList.data?.items.every(
          (item) => item.subject !== 'Unauthorized topic',
        ),
      );
      const moderated = await messages();
      assert.equal(moderated.response.status, 200);
      assert.ok(
        moderated.data?.items.every(
          (item) =>
            item.messageId !== message.messageId &&
            item.body !== 'Reply while locked',
        ),
      );
      // A conversation about an assignment.
      as(teacher);
      const draft = async (title: string) => {
        const created = await client.POST(
          '/api/v1/classes/{classId}/assignments',
          {
            headers,
            params: { path: { classId: classId ?? '' } },
            body: {
              title,
              instructions: 'Mix two glazes',
              dueAt: new Date(Date.now() + 86_400_000).toISOString(),
              idempotencyKey: randomUUID(),
            },
          },
        );
        assert.equal(
          created.response.status,
          201,
          JSON.stringify(created.error),
        );
        assert.ok(created.data);
        return created.data;
      };
      const { assignmentId, revisionId } = await draft('Glaze study');
      const { assignmentId: draftId } = await draft('Not ready');
      const published = await client.POST(
        '/api/v1/assignments/{assignmentId}/publish',
        {
          headers,
          params: { path: { assignmentId } },
          body: {
            revisionId,
            maxPoints: '10',
            recipientEnrollmentIds: [
              psql(
                `SELECT id FROM class_enrollments WHERE enrollment_id='${enrollment}'`,
              ),
            ],
            idempotencyKey: randomUUID(),
          },
        },
      );
      assert.equal(
        published.response.status,
        200,
        JSON.stringify(published.error),
      );
      as(learner);
      const about = { kind: 'assignment' as const, id: assignmentId };
      const readRecord = (recordId = assignmentId) =>
        client.GET('/api/v1/me/message-records/{kind}/{recordId}', {
          headers,
          params: {
            path: { kind: 'assignment', recordId },
          },
        });
      const offeredRecord = await readRecord();
      assert.equal(
        offeredRecord.response.status,
        200,
        JSON.stringify(offeredRecord.error),
      );
      assert.deepEqual(offeredRecord.data?.about, {
        ...about,
        title: 'Glaze study',
        side: 'own',
        organizationId,
        classId,
        deploymentId: deployment,
        personId: learnerId,
      });
      assert.deepEqual(
        offeredRecord.data?.people.map((item) => item.personId),
        [teacherId],
      );
      assert.equal((await readRecord(draftId)).response.status, 404);
      const startAbout = (
        idempotencyKey: string,
        record?: { kind: 'assignment'; id: string },
      ) =>
        client.POST('/api/v1/organizations/{organizationId}/private-threads', {
          headers,
          params: { path },
          body: {
            recipientId: teacherId,
            subject: 'Glaze',
            body: 'Which two?',
            idempotencyKey,
            ...(record ? { about: record } : {}),
          },
        });
      const aboutKey = randomUUID();
      const asked = await startAbout(aboutKey, about);
      assert.equal(asked.response.status, 200, JSON.stringify(asked.error));
      assert.deepEqual((await startAbout(aboutKey, about)).data, asked.data);
      // The same request about something else is a different request.
      assert.equal((await startAbout(aboutKey)).response.status, 409);
      assert.equal(
        (await startAbout(randomUUID(), { ...about, id: draftId })).response
          .status,
        404,
      );
      const startInClass = (record: { kind: 'assignment'; id: string }) =>
        client.POST('/api/v1/classes/{classId}/private-threads', {
          headers,
          params: { path: { classId: classId ?? '' } },
          body: {
            recipientId: teacherId,
            subject: 'Glaze in class',
            body: 'Which two?',
            idempotencyKey: randomUUID(),
            about: record,
          },
        });
      const inClass = await startInClass(about);
      assert.equal(inClass.response.status, 200, JSON.stringify(inClass.error));
      assert.equal(
        (await startInClass({ ...about, id: draftId })).response.status,
        404,
      );
      const askedId = asked.data?.threadId ?? '';
      const recordShown = async (id: string) =>
        (
          await client.GET('/api/v1/me/communication-threads', {
            headers,
            params: { query: { limit: 50 } },
          })
        ).data?.items.find((item) => item.threadId === id)?.about;
      const recordInContext = async () =>
        (
          await client.GET(
            '/api/v1/me/communication-threads/{threadId}/private-context',
            { headers, params: { path: { threadId: askedId } } },
          )
        ).data?.about;
      assert.equal((await recordShown(askedId))?.side, 'own');
      assert.equal(
        (await recordShown(inClass.data?.threadId ?? ''))?.title,
        'Glaze study',
      );
      assert.equal(await recordShown(threadId), null);
      as(teacher);
      assert.equal((await recordShown(askedId))?.side, 'staff');
      assert.equal((await recordInContext())?.title, 'Glaze study');
      assert.deepEqual(
        (await readRecord()).data?.people.map((item) => item.personId),
        [learnerId],
      );
      // A guardian without gradebook access reads the words, not the record.
      as(guardian);
      const childAsked = (await childThreads()).data?.items.find(
        (item) => item.threadId === askedId,
      );
      assert.equal(childAsked?.subject, 'Glaze');
      assert.equal(childAsked?.about, null);
      as({ credential: null });
      assert.equal((await readRecord()).response.status, 401);
      // The rest of this test follows the first conversation only.
      const extra = [askedId, inClass.data?.threadId ?? ''];
      as(teacher);
      const block = (blocked: boolean) =>
        client.PUT('/api/v1/me/communication-threads/{threadId}/block', {
          ...thread,
          body: { blocked },
        });
      assert.equal((await block(true)).response.status, 200);

      as(learner);
      const closed = await context();
      assert.equal(closed?.canPost, false);
      assert.equal(closed?.blocked, false);
      assert.equal(closed?.canBlock, false);
      assert.notEqual((await block(true)).response.status, 200);
      assert.equal((await start(randomUUID())).response.status, 404);
      const history = await client.GET(
        '/api/v1/me/communication-threads/{threadId}/messages',
        { headers, params: { path: { threadId }, query: { limit: 50 } } },
      );
      const messageId =
        history.data?.items.find((item) => item.body === 'Red clay')
          ?.messageId ?? '';
      assert.ok(messageId);
      const report = (reason: string) =>
        client.POST(
          '/api/v1/me/communication-threads/{threadId}/messages/{messageId}/report',
          {
            headers,
            params: { path: { threadId, messageId } },
            body: { reason },
          },
        );
      const reported = await report('Unkind');
      assert.equal(
        reported.response.status,
        200,
        JSON.stringify(reported.error),
      );
      const repeated = await report('Unkind');
      assert.deepEqual(repeated.data, reported.data);
      const changedReport = await report('Something else');
      assert.equal(changedReport.response.status, 409);

      const reports = async () => {
        const read = await client.GET(
          '/api/v1/organizations/{organizationId}/message-reports',
          { headers, params: { path } },
        );
        assert.equal(read.response.status, 200);
        return read.data?.items ?? [];
      };
      as(teacher);
      assert.deepEqual(await reports(), []);
      as(admin1);
      const reportNotice = (
        await client.GET('/api/v1/me/notifications', {
          headers,
          params: { query: { limit: 50 } },
        })
      ).data?.items.find(
        (item) => item.payload['event'] === 'message.reported',
      );
      assert.equal(reportNotice?.context?.preview, 'Red clay');
      assert.ok(reportNotice?.context?.personName);
      const open = await reports();
      assert.deepEqual(
        open.map((item) => [item.body, item.reason]),
        [['Red clay', 'Unkind']],
      );
      const unread = await client.GET(
        '/api/v1/me/communication-threads/{threadId}/messages',
        { headers, params: { path: { threadId }, query: { limit: 50 } } },
      );
      assert.equal(unread.response.status, 404, 'a manager opens no thread');
      const decided = await client.POST(
        '/api/v1/organizations/{organizationId}/message-reports/{reportId}/decision',
        {
          headers,
          params: {
            path: { organizationId, reportId: open[0]?.reportId ?? '' },
          },
          body: { remove: true, reason: 'Against our rules' },
        },
      );
      assert.equal(decided.response.status, 200, JSON.stringify(decided.error));
      assert.deepEqual(await reports(), []);
      as(learner);
      const after = await client.GET(
        '/api/v1/me/communication-threads/{threadId}/messages',
        { headers, params: { path: { threadId }, query: { limit: 50 } } },
      );
      assert.deepEqual(
        after.data?.items.map((item) => item.body),
        ['Hello'],
      );

      // Safety alerts stay off until a manager records a review.
      psql(
        `INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled)
           SELECT gen_random_uuid(),'${operation}',id,code,true FROM capabilities WHERE code='safeguarding_intake';
         SELECT becomuna_auth.ensure_role_permission(role_id,'write_safeguarding') FROM role_assignments
           WHERE revoked_at IS NULL AND person_id IN ('${teacherId}','${
             personOf(organizationId)
               .split('\n')
               .find((id) => id !== teacherId) ?? ''
           }');`,
      );
      const places = async () =>
        (await client.GET('/api/v1/me/safety-alert-places', { headers })).data
          ?.items ?? [];
      const alert = (body: string, idempotencyKey: string) =>
        client.POST('/api/v1/safety-alerts', {
          headers,
          body: { operationId: operation ?? '', body, idempotencyKey },
        });
      assert.deepEqual(await places(), []);
      assert.equal((await alert('Help', randomUUID())).response.status, 404);
      as(admin1);
      const setting = { headers, params: { path } };
      const before = await client.GET(
        '/api/v1/organizations/{organizationId}/safety-alert-setting',
        setting,
      );
      assert.deepEqual(
        [before.data?.enabled, before.data?.ready],
        [false, true],
      );
      const turnedOn = await client.PUT(
        '/api/v1/organizations/{organizationId}/safety-alert-setting',
        {
          ...setting,
          body: {
            enabled: true,
            reviewerName: 'Dr Lee',
            reviewerRole: 'Counsel',
            reviewedOn: '2026-01-15',
            idempotencyKey: randomUUID(),
          },
        },
      );
      assert.equal(
        turnedOn.response.status,
        200,
        JSON.stringify(turnedOn.error),
      );
      as(learner);
      const offered = await places();
      assert.equal(offered.length, 1);
      assert.equal(
        offered[0]?.people.filter((person) => person.readsAlerts).length,
        2,
      );
      const alertKey = randomUUID();
      const sent = await alert('I do not feel safe', alertKey);
      assert.equal(sent.response.status, 200, JSON.stringify(sent.error));
      assert.deepEqual(
        (await alert('I do not feel safe', alertKey)).data,
        sent.data,
      );
      const reportPath = {
        headers,
        params: { path: { reportId: sent.data?.reportId ?? '' } },
      };
      as(teacher);
      // The team is told who asked for help; the learner's own reply notice
      // below says nothing.
      const alertNotice = async () =>
        (
          await client.GET('/api/v1/me/notifications', {
            headers,
            params: { query: { limit: 50 } },
          })
        ).data?.items.find(
          (item) => item.payload['reportId'] === sent.data?.reportId,
        )?.context;
      assert.match((await alertNotice())?.learnerName ?? '', /^Lena/);
      const team = await client.GET('/api/v1/safety-alerts', {
        headers,
        params: { query: { operationId: operation ?? '' } },
      });
      assert.equal(team.data?.items.length, 1, JSON.stringify(team.error));
      const answer = await client.POST(
        '/api/v1/safety-alerts/{reportId}/messages',
        {
          ...reportPath,
          body: { body: 'We are here', idempotencyKey: randomUUID() },
        },
      );
      assert.equal(answer.response.status, 200, JSON.stringify(answer.error));
      // Nothing a guardian can open says there was an alert.
      as(guardian);
      assert.deepEqual(
        (await childThreads()).data?.items
          .map((item) => item.threadId)
          .filter((id) => !extra.includes(id)),
        [threadId],
      );
      assert.equal(
        (await childMessages(sent.data?.reportId ?? '')).response.status,
        404,
      );
      // Nor does the learner's inbox or phone.
      assert.deepEqual(
        (await sendEmail()).filter(({ to }) => to === 'learner@example.test'),
        [],
      );
      const told = await client.GET('/api/v1/me/notifications', {
        params: { query: { limit: 50 } },
      });
      assert.equal(told.response.status, 200);
      assert.deepEqual(
        told.data?.items.filter((item) =>
          ['message', 'safety'].includes(item.kind),
        ),
        [],
      );
      as(learner);
      assert.deepEqual(await alertNotice(), {});
      const conversation = await client.GET(
        '/api/v1/safety-alerts/{reportId}/messages',
        reportPath,
      );
      assert.deepEqual(
        conversation.data?.items.map((item) => item.body),
        ['I do not feel safe', 'We are here'],
      );
      const mine = await client.GET('/api/v1/me/safety-alerts', { headers });
      assert.equal(mine.data?.items.length, 1);
      const threads = await client.GET('/api/v1/me/communication-threads', {
        headers,
        params: { query: { limit: 50 } },
      });
      assert.deepEqual(
        threads.data?.items.map((item) => item.subject).sort(),
        ['Boots', 'Clay', 'Glaze', 'Glaze in class'],
        'only the ordinary conversations',
      );
      // Someone who has left the team finds nothing.
      psql(
        `UPDATE role_assignments SET revoked_at=now() WHERE person_id='${teacherId}'`,
      );
      as(teacher);
      const former = await client.GET(
        '/api/v1/safety-alerts/{reportId}/messages',
        reportPath,
      );
      assert.equal(former.response.status, 404);
    } finally {
      await api?.close();
    }
  },
);
