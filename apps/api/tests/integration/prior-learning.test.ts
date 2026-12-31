import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  createAccount,
  createTeenager,
  enrollTeenager,
  fileStore,
  joinClass,
  offerProgram,
  openClass,
  publishCurriculum,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const organizationId = 'f1000000-0000-4000-8000-000000000001';
const operationId = 'f1000000-0000-4000-8000-000000000006';

/** A program the seed already offers. */
const otherDeploymentId = 'f1000000-0000-4000-8000-000000000010';

const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

void test(
  'earlier learning counts once staff agree, a finished class counts in another program, and a learner plans what is left',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const files = fileStore();
    const api = await startDisposableApi({
      database: 'becomuna_test_prior_learning',
      app: { ...mailbox.options, ...files.options },
    });
    try {
      const { client } = api;
      const as = (person: { credential?: string | null }) =>
        api.credentials.replace(person.credential ?? '');
      const staff = () => api.signIn('staff-a');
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
        words?: RegExp,
      ) => {
        assert.equal(
          result.response.status,
          status,
          `${step}: ${JSON.stringify(result.error)}`,
        );
        if (words) assert.match(JSON.stringify(result.error), words, step);
      };
      const dana = await createAccount(api, mailbox, {
        email: 'dana@example.test',
        purpose: 'personal',
        givenName: 'Dana',
        familyName: 'Reyes',
      });
      const eli = await createAccount(api, mailbox, {
        email: 'eli@example.test',
        purpose: 'personal',
        givenName: 'Eli',
        familyName: 'Moss',
      });

      // -- Two programs that ask for the same first course --------------------
      await staff();
      const policy = ok(
        'policy',
        await client.POST('/api/v1/completion-policies', {
          body: {
            ownerId: organizationId,
            code: 'prior-open',
            revision: 1,
            requiresCourseCompletion: false,
            requiresVerifiedTime: false,
            rules: { recognition: 'noncredit' },
            idempotencyKey: 'prior-policy',
          },
        }),
      );
      const course = async (
        deploymentId: string,
        title: string,
        key: string,
      ) => {
        const { classId } = await openClass(api, { deploymentId, title, key });
        ok(
          'policy adoption',
          await client.POST(
            '/api/v1/classes/{classId}/completion-policy-adoptions',
            {
              params: { path: { classId } },
              body: {
                policyId: policy.policyId,
                idempotencyKey: `${key}-adopt`,
              },
            },
          ),
        );
        const { courseVersionId } = await publishCurriculum(api, {
          organizationId,
          operationId,
          key: `${key}-course`,
          draft: {
            title,
            code: key.toUpperCase(),
            revision: 1,
            units: [
              {
                title: 'First evening',
                lessons: [
                  {
                    title: 'Welcome',
                    activities: [{ title: 'Introductions', kind: 'reading' }],
                  },
                ],
              },
            ],
          },
          adoptForClassId: classId,
        });
        return { classId, courseVersionId };
      };
      const second = await offerProgram(api, {
        operationId,
        title: 'Community Leadership',
        key: 'prior-second',
      });
      const { deploymentId } = second;
      const firstAid = await course(
        otherDeploymentId,
        'First Aid',
        'prior-aid',
      );
      const meetings = await course(
        deploymentId,
        'Running Meetings',
        'prior-meetings',
      );
      const budgets = await course(deploymentId, 'Budgets', 'prior-budgets');
      const welcome = await openClass(api, {
        deploymentId,
        title: 'Welcome evening',
        key: 'prior-welcome',
      });
      const require = async (
        title: string,
        requiredCourseVersionId: string,
        after: string[],
        position: number,
      ) =>
        ok(
          title,
          await client.POST('/api/v1/learning-requirements', {
            body: {
              operationId,
              offeringVersionId: second.offeringVersionId,
              requiredCourseVersionId,
              rule: { title },
              arrangement: { sectionId: null, position, after },
              idempotencyKey: `prior-require-${position}`,
            },
          }),
        ).requirementId;
      const aid = await require('First Aid', firstAid.courseVersionId, [], 0);
      const lead = await require('Running Meetings', meetings.courseVersionId, [
        aid,
      ], 1);
      const money = await require('Budgets', budgets.courseVersionId, [], 2);

      const pathwayOf = async (enrollmentId: string) =>
        ok(
          'pathway',
          await client.GET('/api/v1/enrollments/{enrollmentId}/pathway', {
            params: { path: { enrollmentId } },
          }),
        );
      const enrollmentOf = async () => {
        const mine = ok(
          'my pathways',
          await client.GET('/api/v1/me/program-pathways'),
        ).items.find((item) => item.deploymentId === deploymentId);
        assert.ok(mine, 'the program is listed');
        return mine.enrollmentId;
      };
      const read = (enrollmentId: string) =>
        client.GET('/api/v1/enrollments/{enrollmentId}/recognitions', {
          params: { path: { enrollmentId } },
        });
      const ask = (enrollmentId: string, body: object, key: string) =>
        client.POST('/api/v1/enrollments/{enrollmentId}/recognitions', {
          params: { path: { enrollmentId } },
          body: { requirementId: money, idempotencyKey: key, ...body },
        });
      const decide = (
        recognitionId: string,
        recognize: boolean,
        evidenceSeen = false,
      ) =>
        client.POST(
          '/api/v1/requirement-recognitions/{recognitionId}/decision',
          {
            params: { path: { recognitionId } },
            body: {
              recognize,
              reason: 'It covers the same work.',
              evidenceSeen,
            },
          },
        );
      const end = (recognitionId: string, reason?: string) =>
        client.POST('/api/v1/requirement-recognitions/{recognitionId}/end', {
          params: { path: { recognitionId } },
          body: reason ? { reason } : {},
        });
      const queue = () =>
        client.GET('/api/v1/operations/{operationId}/recognition-requests', {
          params: { path: { operationId } },
        });
      const told = async () =>
        ok(
          'notifications',
          await client.GET('/api/v1/me/notifications', {
            params: { query: {} },
          }),
        ).items.map((item) => item.payload);

      // -- Dana asks, with a certificate from elsewhere -------------------------
      as(dana);
      await joinClass(api, {
        classId: welcome.classId,
        personId: dana.personId,
        key: 'dana-welcome',
      });
      const enrollmentId = await enrollmentOf();
      const elsewhere = {
        learned: 'Bookkeeping basics, 20 hours',
        where: 'Harbor College',
        finishedOn: '2025-06-01',
      };
      refused(
        'nothing described',
        await ask(enrollmentId, {}, 'dana-empty'),
        422,
        /what was learned and where/,
      );
      refused(
        'not finished yet',
        await ask(
          enrollmentId,
          { ...elsewhere, finishedOn: inDays(5) },
          'dana-future',
        ),
        422,
      );
      const { recognitionId } = ok(
        'ask',
        await ask(enrollmentId, elsewhere, 'dana-asks'),
      );
      assert.equal(
        ok('retry', await ask(enrollmentId, elsewhere, 'dana-asks'))
          .recognitionId,
        recognitionId,
      );
      refused(
        'a second request',
        await ask(enrollmentId, elsewhere, 'dana-again'),
        422,
        /already looking/,
      );
      const bytes = Buffer.from('%PDF-1.4 certificate');
      files.serve(bytes, 'application/pdf');
      const filePath = (fileId: string) => ({
        params: { path: { recognitionId, fileId } },
      });
      const reserve = (idempotencyKey = 'dana-certificate') =>
        client.POST(
          '/api/v1/requirement-recognitions/{recognitionId}/files/uploads',
          {
            params: { path: { recognitionId } },
            body: {
              idempotencyKey,
              fileName: 'Certificate.pdf',
              contentType: 'application/pdf',
              size: bytes.length,
              sha256: createHash('sha256').update(bytes).digest('hex'),
            },
          },
        );
      const finish = (fileId: string) =>
        client.POST(
          '/api/v1/requirement-recognitions/{recognitionId}/files/{fileId}/finish',
          filePath(fileId),
        );
      const open = (fileId: string) =>
        client.GET(
          '/api/v1/requirement-recognitions/{recognitionId}/files/{fileId}/file',
          filePath(fileId),
        );
      const remove = (fileId: string) =>
        client.POST(
          '/api/v1/requirement-recognitions/{recognitionId}/files/{fileId}/removal',
          filePath(fileId),
        );
      const fileId = ok('reserve', await reserve()).uploadId;
      refused('not checked yet', await open(fileId), 404);
      await staff();
      refused(
        'without evidence',
        await decide(recognitionId, true),
        422,
        /file/,
      );
      as(dana);
      assert.equal(ok('finish', await finish(fileId)).name, 'Certificate.pdf');

      // The wrong file comes off again; nobody can open it after that.
      const wrongId = ok(
        'reserve another',
        await reserve('dana-wrong'),
      ).uploadId;
      ok('finish another', await finish(wrongId));
      ok('remove', await remove(wrongId));
      refused('removed file', await open(wrongId), 404);
      assert.deepEqual(
        ok('read', await read(enrollmentId)).items[0]?.files.map(
          (file) => file.fileId,
        ),
        [fileId],
      );

      // Another learner reads and changes nothing, nor does anyone signed out.
      as(eli);
      refused('stranger read', await read(enrollmentId), 404);
      refused(
        'stranger ask',
        await ask(enrollmentId, elsewhere, 'eli-asks'),
        404,
      );
      refused('stranger decision', await decide(recognitionId, true), 404);
      refused('stranger end', await end(recognitionId, 'No'), 404);
      refused('stranger queue', await queue(), 404);
      refused('stranger reserve', await reserve(), 404);
      refused('stranger finish', await finish(fileId), 404);
      refused('stranger open', await open(fileId), 404);
      refused('stranger remove', await remove(fileId), 404);
      api.credentials.replace('');
      refused('signed out', await read(enrollmentId), 401);

      // Dana does not decide about herself.
      as(dana);
      refused('own decision', await decide(recognitionId, true), 404);
      let mine = ok('read', await read(enrollmentId));
      assert.deepEqual([mine.mayAsk, mine.mayDecide], [true, false]);
      assert.equal(mine.items[0]?.files[0]?.removable, true);

      await staff();
      const waiting = ok('queue', await queue());
      assert.deepEqual(
        waiting.items.map((item) => [
          item.recognitionId,
          item.personName,
          item.title,
          item.source,
          item.files,
        ]),
        [[recognitionId, 'Dana Reyes', 'Budgets', 'elsewhere', 1]],
      );
      assert.ok(
        (await told()).some(
          (item) =>
            item['event'] === 'requirement.recognition.requested' &&
            item['recognitionId'] === recognitionId,
        ),
        'staff hear about it',
      );
      assert.ok(ok('staff open the file', await open(fileId)).url);
      assert.equal(
        ok('decide', await decide(recognitionId, true)).state,
        'recognized',
      );
      ok('a retry', await decide(recognitionId, true));
      refused('changed later', await decide(recognitionId, false), 409);
      assert.deepEqual(ok('queue', await queue()).items, []);

      as(dana);
      let pathway = await pathwayOf(enrollmentId);
      assert.deepEqual([pathway.met, pathway.needed], [1, 3]);
      const counted = pathway.steps.find(
        (step) => step.requirementId === money,
      );
      assert.deepEqual(
        [
          counted?.status,
          counted?.state,
          counted?.recognizedFrom,
          counted?.completedOn,
          counted?.classId,
        ],
        ['recognized', 'assigned', 'Harbor College', null, null],
      );
      assert.ok(
        (await told()).some(
          (item) =>
            item['event'] === 'requirement.changed' &&
            item['state'] === 'recognized',
        ),
        'Dana hears about it',
      );
      const learned = ok(
        'my learning',
        await client.GET('/api/v1/me/learning'),
      );
      assert.equal(learned.totals.completed, 0, 'no class counts as taken');
      mine = ok('read', await read(enrollmentId));
      assert.equal(mine.items[0]?.reason, 'It covers the same work.');
      assert.equal(mine.items[0]?.decidedBy, null, 'staff names are for staff');
      refused('evidence stays', await remove(fileId), 422);
      refused('nor does she end it', await end(recognitionId, 'Mine'), 422);

      // -- A class finished in one program counts in the other ------------------
      const { classEnrollmentId } = await joinClass(api, {
        classId: firstAid.classId,
        personId: dana.personId,
        key: 'dana-aid',
      });
      assert.deepEqual(
        ok('no choice yet', await read(enrollmentId)).choices,
        [],
      );
      await staff();
      const { outcomeId } = ok(
        'completion',
        await client.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/completion',
          {
            params: { path: { classEnrollmentId } },
            body: {
              policyId: policy.policyId,
              result: { status: 'completed' },
              idempotencyKey: 'dana-aid-done',
            },
          },
        ),
      );
      as(dana);
      const { choices } = ok('choices', await read(enrollmentId));
      assert.deepEqual(
        choices.map((item) => [
          item.requirementId,
          item.classEnrollmentId,
          item.program,
        ]),
        [[aid, classEnrollmentId, 'Harbor term']],
      );
      refused(
        'a class that is not hers',
        await ask(
          enrollmentId,
          { requirementId: aid, classEnrollmentId: randomUUID() },
          'dana-wrong',
        ),
        422,
      );
      const moved = ok(
        'bring it over',
        await ask(
          enrollmentId,
          { requirementId: aid, classEnrollmentId },
          'dana-moves',
        ),
      );
      await staff();
      ok('decide', await decide(moved.recognitionId, true));
      pathway = await pathwayOf(enrollmentId);
      assert.deepEqual(
        pathway.steps.map((step) => [step.requirementId, step.status]),
        [
          [aid, 'recognized'],
          [lead, 'available'],
          [money, 'recognized'],
        ],
      );
      // Taken back where it was earned, it counts nowhere.
      ok(
        'reversal',
        await client.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/completion-reversal',
          {
            params: { path: { classEnrollmentId } },
            body: {
              outcomeId,
              reason: 'Recorded by mistake',
              idempotencyKey: 'dana-aid-undo',
            },
          },
        ),
      );
      pathway = await pathwayOf(enrollmentId);
      assert.equal(pathway.steps[0]?.status, 'available');
      assert.equal(pathway.met, 1);

      // -- What is left, and when ------------------------------------------------
      const assignment = (requirementId: string) =>
        pathway.steps.find((step) => step.requirementId === requirementId)
          ?.assignmentId ?? '';
      const plan = (steps: Record<string, string | null>) =>
        client.PUT('/api/v1/enrollments/{enrollmentId}/plan', {
          params: { path: { enrollmentId } },
          body: {
            steps: Object.entries(steps).map(([id, plannedOn]) => ({
              assignmentId: assignment(id),
              plannedOn,
            })),
          },
        });
      as(eli);
      refused('stranger plan', await plan({ [aid]: inDays(10) }), 404);
      as(dana);
      refused('a past day', await plan({ [aid]: inDays(-3) }), 422);
      refused(
        'the later one first',
        await plan({ [aid]: inDays(30), [lead]: inDays(10) }),
        422,
        /has to come first/,
      );
      assert.equal(
        ok('plan', await plan({ [aid]: inDays(10), [lead]: inDays(30) }))
          .planned,
        2,
      );
      assert.deepEqual(
        (await pathwayOf(enrollmentId)).steps.map((step) => step.plannedOn),
        [inDays(10), inDays(30), null],
      );
      assert.equal(ok('a day less', await plan({ [lead]: null })).planned, 1);

      // -- A pause, and coming back ------------------------------------------------
      await staff();
      const progress = async () =>
        ok(
          'progress',
          await client.GET(
            '/api/v1/deployments/{deploymentId}/program-progress',
            { params: { path: { deploymentId } } },
          ),
        );
      assert.equal((await progress()).items[0]?.plannedTitle, 'First Aid');
      const { deferralId } = ok(
        'deferral',
        await client.POST('/api/v1/enrollment-deferrals', {
          body: {
            enrollmentId,
            returnOn: inDays(20),
            reason: 'Caring for a parent.',
            idempotencyKey: 'dana-defers',
          },
        }),
      );
      const paused = await progress();
      assert.deepEqual(
        [
          paused.items[0]?.status,
          paused.items[0]?.returnsOn,
          paused.counts.paused,
        ],
        ['paused', inDays(20), 1],
      );
      ok(
        'back',
        await client.POST('/api/v1/enrollment-deferrals/{deferralId}/end', {
          params: { path: { deferralId } },
        }),
      );
      assert.equal((await pathwayOf(enrollmentId)).met, 1, 'it is kept');

      // Staff end a mistake with a reason, and it is open again.
      refused('no reason', await end(recognitionId), 422, /reason/);
      assert.equal(
        ok('end', await end(recognitionId, 'Wrong certificate.')).state,
        'ended',
      );
      assert.equal((await pathwayOf(enrollmentId)).met, 0);
      as(dana);
      const again = ok(
        'again',
        await ask(enrollmentId, elsewhere, 'dana-third'),
      );
      assert.equal(
        ok('taken back', await end(again.recognitionId)).state,
        'withdrawn',
      );

      // -- A parent acts for a teenager as far as the school allows -------------
      const family = await createTeenager(api, mailbox, {
        familyName: 'Okafor',
        teenager: { email: 'teen@example.test', givenName: 'Tobi' },
        parent: { email: 'parent@example.test', givenName: 'Ngozi' },
      });
      const administrator = {
        credential: (await staff()).credential ?? '',
      };
      await enrollTeenager(api, {
        family,
        administrator,
        organizationId,
        deploymentId,
        classId: welcome.classId,
        key: 'tobi-welcome',
        scope: { enrollment: true },
      });
      as(family.teenager);
      const theirs = await enrollmentOf();
      as(family.parent);
      const forChild = ok(
        'parent asks',
        await ask(theirs, elsewhere, 'ngozi-asks'),
      );
      refused(
        'parent decides',
        await decide(forChild.recognitionId, true),
        404,
      );
      as(family.teenager);
      assert.equal(ok('teenager reads', await read(theirs)).items.length, 1);
      as(dana);
      refused('another adult', await read(theirs), 404);
      await staff();
      assert.equal(
        ok('declined', await decide(forChild.recognitionId, false)).state,
        'declined',
      );
      as(family.parent);
      assert.ok(
        (await told()).some(
          (item) =>
            item['state'] === 'not_recognized' && item['family'] === true,
        ),
        'the parent hears about it',
      );
    } finally {
      await api.close();
    }
  },
);
