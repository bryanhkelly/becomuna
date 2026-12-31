import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  createAccount,
  fileStore,
  grantAndAcceptRoles,
  offerProgram,
  openClass,
  publishCurriculum,
  uploadDocument,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const organizationId = 'f1000000-0000-4000-8000-000000000001';
const operationId = 'f1000000-0000-4000-8000-000000000006';
const path = { operationId };

const courses = {
  air: 'Community Air Health Ambassadors',
  prepare: 'Emergency Preparedness',
  teach: 'Teaching your neighbors',
  ai: 'AI for Everyday Life',
  business: 'Small Business Basics',
} as const;
type Course = keyof typeof courses;

void test(
  'an author sets up a program, adults follow its pathway, staff see who is on track, and finishing it earns the certificate',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const files = fileStore();
    const api = await startDisposableApi({
      database: 'becomuna_test_program_pathways',
      app: { ...mailbox.options, ...files.options },
    });
    try {
      const { client } = api;
      type Person = Awaited<ReturnType<typeof createAccount>>;
      const as = (person: { credential?: string | null }) =>
        api.credentials.replace(person.credential ?? '');
      const person = (givenName: string, familyName: string) =>
        createAccount(api, mailbox, {
          email: `${givenName.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName,
          familyName,
        });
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
        words?: RegExp,
      ) => {
        assert.equal(result.response.status, status, step);
        if (words) assert.match(JSON.stringify(result.error), words, step);
      };

      const dana = await person('Dana', 'Reyes');
      const eli = await person('Eli', 'Moss');
      const fern = await person('Fern', 'Abbot');
      const author = await person('Ari', 'Quill');
      const issuer = await person('Ivan', 'Quill');

      // -- The author sets the program up ------------------------------------
      await api.signIn('staff-a');
      const { offeringVersionId, deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Community Health Volunteer',
        key: 'volunteer',
      });
      const deployment = { params: { path: { deploymentId } } };
      const readSetup = () =>
        client.GET('/api/v1/deployments/{deploymentId}/pathway', deployment);
      const policy = ok(
        'policy',
        await client.POST('/api/v1/completion-policies', {
          body: {
            ownerId: organizationId,
            code: 'volunteer-open',
            revision: 1,
            requiresCourseCompletion: false,
            requiresVerifiedTime: false,
            rules: { recognition: 'noncredit' },
            idempotencyKey: 'volunteer-policy',
          },
        }),
      );
      const policyId = policy.policyId;
      const classes = {} as Record<Course, string>;
      const versions = {} as Record<Course, string>;
      const open = async (course: Course) => {
        const { classId } = await openClass(api, {
          deploymentId,
          title: courses[course],
          key: `volunteer-${course}`,
        });
        ok(
          'policy adoption',
          await client.POST(
            '/api/v1/classes/{classId}/completion-policy-adoptions',
            {
              params: { path: { classId } },
              body: { policyId, idempotencyKey: `volunteer-adopt-${course}` },
            },
          ),
        );
        classes[course] = classId;
        return classId;
      };
      for (const course of Object.keys(courses) as Course[]) {
        const classId = await open(course);
        const { courseVersionId } = await publishCurriculum(api, {
          organizationId,
          operationId,
          key: `volunteer-course-${course}`,
          draft: {
            title: courses[course],
            code: `VOLUNTEER-${course.toUpperCase()}`,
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
        versions[course] = courseVersionId;
      }

      const electiveId = randomUUID();
      const saveSection = (
        sectionId: string,
        body: { title: string; choose: number | null; position: number },
      ) =>
        client.PUT(
          '/api/v1/offering-versions/{offeringVersionId}/requirement-sections/{sectionId}',
          {
            params: { path: { offeringVersionId, sectionId } },
            body: { operationId, ...body },
          },
        );
      ok(
        'section',
        await saveSection(electiveId, {
          title: 'Skills for your work',
          choose: 1,
          position: 1,
        }),
      );
      const require = async (
        course: Course,
        arrangement?: {
          sectionId: string | null;
          position: number;
          after: string[];
        },
      ) =>
        ok(
          course,
          await client.POST('/api/v1/learning-requirements', {
            body: {
              operationId,
              offeringVersionId,
              requiredCourseVersionId: versions[course],
              rule: { title: courses[course] },
              ...(arrangement ? { arrangement } : {}),
              idempotencyKey: `volunteer-require-${course}`,
            },
          }),
        ).requirementId;
      const air = await require('air');
      const prepare = await require('prepare');
      const teach = await require('teach', {
        sectionId: null,
        position: 9,
        after: [prepare],
      });
      const ai = await require('ai', {
        sectionId: electiveId,
        position: 0,
        after: [],
      });
      const arrange = (
        requirementId: string,
        sectionId: string | null,
        position: number,
        after: string[],
      ) =>
        client.PUT(
          '/api/v1/learning-requirements/{requirementId}/arrangement',
          {
            params: { path: { requirementId } },
            body: { operationId, sectionId, position, after },
          },
        );
      ok('arrange', await arrange(prepare, null, 1, []));
      refused(
        'requirements cannot wait for each other',
        await arrange(prepare, null, 1, [teach]),
        422,
        /wait for each other/,
      );

      // A mistake is taken back while nobody has it.
      const mistake = await require('business');
      const remove = (requirementId: string) =>
        client.DELETE('/api/v1/learning-requirements/{requirementId}', {
          params: { path: { requirementId }, query: path },
        });
      ok('remove', await remove(mistake));
      refused('something waits for it', await remove(prepare), 422);
      const extraSection = randomUUID();
      ok(
        'extra section',
        await saveSection(extraSection, {
          title: 'Not needed',
          choose: null,
          position: 2,
        }),
      );
      const removeSection = (sectionId: string) =>
        client.DELETE('/api/v1/requirement-sections/{sectionId}', {
          params: { path: { sectionId }, query: path },
        });
      refused('section in use', await removeSection(electiveId), 422);
      ok('remove section', await removeSection(extraSection));

      let setup = ok('setup', await readSetup());
      assert.deepEqual(
        setup.requirements.map((item) => [
          item.title,
          item.classes,
          item.inUse,
        ]),
        [
          [courses.air, 1, false],
          [courses.prepare, 1, false],
          [courses.teach, 1, false],
          [courses.ai, 1, false],
        ],
      );
      assert.deepEqual(setup.requirements[2]?.after, [prepare]);
      assert.deepEqual(
        setup.sections.map((item) => [item.title, item.choose]),
        [['Skills for your work', 1]],
      );

      // Someone outside the school reads and changes nothing.
      for (const stranger of [dana]) {
        as(stranger);
        refused('stranger setup', await readSetup(), 404);
        refused(
          'stranger section',
          await saveSection(randomUUID(), {
            title: 'Mine',
            choose: null,
            position: 0,
          }),
          404,
        );
        refused('stranger arrange', await arrange(air, null, 0, []), 404);
        refused('stranger remove', await remove(air), 404);
        refused(
          'stranger section removal',
          await removeSection(electiveId),
          404,
        );
        refused(
          'stranger progress',
          await client.GET(
            '/api/v1/deployments/{deploymentId}/program-progress',
            deployment,
          ),
          404,
        );
        refused(
          'stranger provision',
          await client.POST(
            '/api/v1/deployments/{deploymentId}/learning-requirement-provisions',
            deployment,
          ),
          404,
        );
      }
      api.credentials.replace('');
      refused(
        'signed out',
        await client.GET('/api/v1/me/program-pathways'),
        401,
      );

      // -- The certificate, by the people the school already appoints ---------
      const evidence = await (async () => {
        await api.signIn('staff-a');
        return uploadDocument(api, files, {
          organizationId,
          operationId,
          title: 'Credential duties',
          bytes: Buffer.from('Who may issue awards'),
          key: 'pathway-duties',
        });
      })();
      const people = { author, issuer };
      const issuing = randomUUID();
      const appoint = (
        name: keyof typeof people,
        roles: readonly (readonly [
          string,
          'credential_author' | 'credential_approver' | 'credential_issuer',
        ])[],
      ) =>
        grantAndAcceptRoles(
          {
            client,
            signIn: (subject) =>
              subject === name
                ? Promise.resolve(as(people[name]) as never)
                : api.signIn(subject),
          },
          {
            organizationId,
            operationId,
            grantor: 'staff-a',
            grantee: name,
            personId: people[name].personId,
            grants: roles.map(([assignmentId, roleCode]) => ({
              assignmentId,
              roleCode,
              scopeKind: 'operation' as const,
              scopeId: operationId,
            })),
          },
        );
      await appoint('author', [[randomUUID(), 'credential_author']]);
      await appoint('issuer', [
        [randomUUID(), 'credential_approver'],
        [issuing, 'credential_issuer'],
      ]);
      const draftAward = (extra: object, idempotencyKey = 'volunteer-award') =>
        client.POST('/api/v1/deployments/{deploymentId}/credential-versions', {
          ...deployment,
          body: {
            revision: 1,
            title: 'Community Health Volunteer Certificate',
            kind: 'completion_certificate',
            criteria: 'Finished the program.',
            idempotencyKey,
            ...extra,
          },
        });
      as(dana);
      refused('not an author', await draftAward({ followsPathway: true }), 404);
      as(author);
      refused(
        'pathway or classes, not both',
        await draftAward({
          followsPathway: true,
          requiredClassIds: [classes.air],
        }),
        422,
      );
      refused('neither', await draftAward({}), 422);
      const award = ok(
        'award draft',
        await draftAward({ followsPathway: true }),
        201,
      );
      assert.deepEqual(
        (await draftAward({ followsPathway: true })).data,
        award,
        'a retry drafts it once',
      );
      const awardVersions = ok(
        'award versions',
        await client.GET(
          '/api/v1/deployments/{deploymentId}/credential-versions',
          {
            params: {
              path: { deploymentId },
              query: { permission: 'author_learning_credential' },
            },
          },
        ),
      );
      assert.equal(awardVersions.items[0]?.followsPathway, true);
      assert.equal(awardVersions.items[0]?.issuesAutomatically, true);
      const approve = () => {
        as(issuer);
        return client.POST(
          '/api/v1/deployments/{deploymentId}/credential-versions/{versionId}/transition',
          {
            params: { path: { deploymentId, versionId: award.versionId } },
            body: { state: 'published' },
          },
        );
      };

      // -- Learners -------------------------------------------------------------
      const placements = new Map<string, string>();
      const join = async (learner: Person, course: Course) => {
        as(learner);
        const joined = await client.POST('/api/v1/class-enrollments', {
          body: {
            personId: learner.personId,
            classId: classes[course],
            creditMode: 'noncredit',
            idempotencyKey: `${learner.personId}-${course}`,
          },
        });
        if (joined.data)
          placements.set(
            `${learner.personId}:${course}`,
            joined.data.classEnrollmentId,
          );
        return joined;
      };
      const finish = async (learner: Person, course: Course) => {
        await api.signIn('staff-a');
        const classEnrollmentId =
          placements.get(`${learner.personId}:${course}`) ?? '';
        return ok(
          `${course} completion`,
          await client.POST(
            '/api/v1/class-enrollments/{classEnrollmentId}/completion',
            {
              params: { path: { classEnrollmentId } },
              body: {
                policyId,
                result: { status: 'completed' },
                idempotencyKey: `${classEnrollmentId}-done`,
              },
            },
          ),
        ).outcomeId;
      };
      const pathwayOf = async (learner: Person) => {
        as(learner);
        const mine = ok(
          'my pathways',
          await client.GET('/api/v1/me/program-pathways'),
        );
        const found = mine.items.find(
          (item) => item.deploymentId === deploymentId,
        );
        assert.ok(found, 'the learner sees the program');
        return found;
      };
      const statuses = (item: { steps: { status: string }[] }) =>
        item.steps.map((step) => step.status);

      refused(
        'the project class waits',
        await join(dana, 'teach'),
        422,
        /earlier classes of this program first/,
      );
      ok('dana joins air', await join(dana, 'air'));
      ok('dana joins prepare', await join(dana, 'prepare'));
      let mine = await pathwayOf(dana);
      assert.deepEqual([mine.met, mine.needed, mine.complete], [0, 4, false]);
      assert.deepEqual(statuses(mine), [
        'in_progress',
        'in_progress',
        'available',
        'available',
      ]);
      assert.deepEqual(mine.steps[2]?.waitingFor, [courses.prepare]);
      assert.equal(mine.steps[3]?.registrationOpen, true);
      assert.equal(mine.credentials.length, 0, 'the certificate is a draft');
      await finish(dana, 'air');
      await finish(dana, 'prepare');
      mine = await pathwayOf(dana);
      assert.deepEqual([mine.met, mine.needed], [2, 4]);
      assert.deepEqual(statuses(mine), [
        'completed',
        'completed',
        'available',
        'available',
      ]);
      assert.match(mine.steps[0]?.completedOn ?? '', /^\d{4}-\d\d-\d\d$/);

      // A requirement a learner has does not change under them.
      await api.signIn('staff-a');
      refused('in use', await arrange(ai, null, 0, []), 422, /depend on this/);
      refused(
        'choice in use',
        await saveSection(electiveId, {
          title: 'Skills',
          choose: 2,
          position: 1,
        }),
        422,
      );
      ok(
        'a section is still renamed',
        await saveSection(electiveId, {
          title: 'Skills for work',
          choose: 1,
          position: 1,
        }),
      );

      // The same answer for staff, and none for another learner.
      const enrollmentId = mine.enrollmentId;
      const read = () =>
        client.GET('/api/v1/enrollments/{enrollmentId}/pathway', {
          params: { path: { enrollmentId } },
        });
      const staffView = ok('staff pathway', await read());
      assert.deepEqual(
        [staffView.met, staffView.needed, statuses(staffView)],
        [2, 4, statuses(mine)],
      );
      as(eli);
      refused('another learner', await read(), 404);

      // A second elective arrives after Dana enrolled: staff give it to her.
      await api.signIn('staff-a');
      const business = await require('business', {
        sectionId: electiveId,
        position: 1,
        after: [],
      });
      setup = ok('setup', await readSetup());
      assert.equal(setup.learnersMissing, 1);
      const give = () =>
        client.POST(
          '/api/v1/deployments/{deploymentId}/learning-requirement-provisions',
          deployment,
        );
      assert.deepEqual(ok('give', await give()), { updated: 1, remaining: 0 });
      assert.deepEqual(ok('again', await give()), { updated: 0, remaining: 0 });
      assert.ok(business);

      // Fern finishes before the certificate is approved, by the other elective.
      for (const course of ['air', 'prepare', 'business'] as const) {
        ok(`fern joins ${course}`, await join(fern, course));
        await finish(fern, course);
      }
      const third = await pathwayOf(fern);
      assert.deepEqual([third.met, third.needed], [3, 4]);
      assert.equal(third.steps[3]?.status, 'not_needed');
      assert.equal(third.steps[4]?.status, 'completed');
      ok('fern joins teach', await join(fern, 'teach'));
      await finish(fern, 'teach');
      assert.equal((await pathwayOf(fern)).complete, true);

      ok('approve', await approve());
      mine = await pathwayOf(dana);
      assert.deepEqual(
        mine.credentials.map((item) => [
          item.title,
          item.followsPathway,
          item.automatic,
          item.earnedOn,
        ]),
        [['Community Health Volunteer Certificate', true, true, null]],
      );

      // -- Staff see who is on track --------------------------------------------
      ok('eli joins air', await join(eli, 'air'));
      const progress = async (query: object = {}) => {
        await api.signIn('staff-a');
        return ok(
          'progress',
          await client.GET(
            '/api/v1/deployments/{deploymentId}/program-progress',
            { params: { path: { deploymentId }, query } },
          ),
        );
      };
      let everyone = await progress();
      assert.deepEqual(
        everyone.items.map((item) => [
          item.familyName,
          item.status,
          item.met,
          item.needed,
        ]),
        [
          ['Abbot', 'completed', 4, 4],
          ['Moss', 'on_track', 0, 4],
          ['Reyes', 'on_track', 2, 4],
        ],
      );
      assert.equal(everyone.items[1]?.currentTitle, courses.air);
      const firstPage = await progress({ limit: 1 });
      assert.equal(firstPage.items[0]?.familyName, 'Abbot');
      assert.equal(firstPage.counts.on_track, 2);
      const secondPage = await progress({
        limit: 1,
        cursor: firstPage.nextCursor ?? '',
      });
      assert.equal(secondPage.items[0]?.familyName, 'Moss');
      const nobody = await progress({ status: 'stalled' });
      assert.deepEqual([nobody.items, nobody.counts.on_track], [[], 2]);

      // -- Finishing earns the certificate --------------------------------------
      ok('dana joins teach', await join(dana, 'teach'));
      await finish(dana, 'teach');
      assert.equal((await pathwayOf(dana)).credentials[0]?.earnedOn, null);
      ok('dana joins ai', await join(dana, 'ai'));
      const last = await finish(dana, 'ai');
      mine = await pathwayOf(dana);
      assert.deepEqual([mine.met, mine.needed, mine.complete], [4, 4, true]);
      assert.equal(mine.steps[4]?.status, 'not_needed');
      assert.match(mine.credentials[0]?.earnedOn ?? '', /^\d{4}-\d\d-\d\d$/);
      const held = ok(
        'my credentials',
        await client.GET('/api/v1/my-learning/credentials', {
          params: { query: {} },
        }),
      );
      const certificate = held.items.find(
        (item) => item.title === 'Community Health Volunteer Certificate',
      );
      assert.equal(certificate?.status, 'current');
      const learned = ok(
        'my learning',
        await client.GET('/api/v1/me/learning'),
      );
      assert.equal(learned.totals.awards, 1);
      assert.equal(
        learned.awards[0]?.title,
        'Community Health Volunteer Certificate',
      );
      assert.deepEqual(
        [learned.totals.completed, learned.totals.active],
        [learned.totals.classes, 0],
      );
      api.credentials.replace('');
      const checked = ok(
        'public check',
        await client.GET('/api/v1/public/credentials/{code}', {
          params: { path: { code: certificate?.verificationCode ?? '' } },
        }),
      );
      assert.equal(checked.status, 'current');
      everyone = await progress({ status: 'completed' });
      assert.equal(everyone.items.length, 2);

      // A completion behind a certificate is not undone under it.
      await api.signIn('staff-a');
      refused(
        'reversal',
        await client.POST(
          '/api/v1/class-enrollments/{classEnrollmentId}/completion-reversal',
          {
            params: {
              path: {
                classEnrollmentId: placements.get(`${dana.personId}:ai`) ?? '',
              },
            },
            body: {
              outcomeId: last,
              reason: 'Recorded by mistake',
              idempotencyKey: 'dana-ai-undo',
            },
          },
        ),
        422,
      );

      // Fern finished before it was approved, so approving gave her the
      // certificate, and a person cannot issue it a second time.
      for (const course of ['air', 'prepare', 'business', 'teach'] as const)
        ok(
          `issuer authority ${course}`,
          await client.POST(
            '/api/v1/organizations/{organizationId}/operations/{operationId}/learner-credential-grants',
            {
              params: { path: { organizationId, operationId } },
              body: {
                classEnrollmentId:
                  placements.get(`${fern.personId}:${course}`) ?? '',
                granteeId: issuer.personId,
                roleAssignmentId: issuing,
                permission: 'issue_learning_credential',
                evidenceVersionId: evidence.versionId,
                validTo: new Date(Date.now() + 30 * 86_400_000).toISOString(),
                attestation: 'Appointed to issue the program certificate.',
                idempotencyKey: `fern-${course}-issue`,
              },
            },
          ),
        );
      const { enrollmentId: fernProgram } = await pathwayOf(fern);
      as(issuer);
      const eligible = ok(
        'eligible',
        await client.GET(
          '/api/v1/deployments/{deploymentId}/credential-eligible-enrollments',
          {
            params: {
              path: { deploymentId },
              query: { versionId: award.versionId },
            },
          },
        ),
      );
      assert.deepEqual(
        eligible.items.map((item) => item.learnerId),
        [fern.personId],
      );
      refused(
        'issue again',
        await client.POST(
          '/api/v1/deployments/{deploymentId}/credential-issuances',
          {
            ...deployment,
            body: {
              versionId: award.versionId,
              enrollmentId: fernProgram,
              idempotencyKey: 'fern-certificate',
            },
          },
        ),
        409,
      );
      assert.match(
        (await pathwayOf(fern)).credentials[0]?.earnedOn ?? '',
        /^\d{4}/,
      );

      // A waived last requirement finishes the program too.
      for (const course of ['prepare', 'business'] as const)
        ok(`eli joins ${course}`, await join(eli, course));
      for (const course of ['air', 'prepare', 'business'] as const)
        await finish(eli, course);
      const open4 = (await pathwayOf(eli)).steps.find(
        (step) => step.requirementId === teach,
      );
      await api.signIn('staff-a');
      ok(
        'waive',
        await client.POST(
          '/api/v1/learner-requirement-assignments/{assignmentId}/transitions',
          {
            params: { path: { assignmentId: open4?.assignmentId ?? '' } },
            body: { expectedState: 'assigned', nextState: 'waived' },
          },
        ),
      );
      const waived = await pathwayOf(eli);
      assert.equal(waived.complete, true);
      assert.match(waived.credentials[0]?.earnedOn ?? '', /^\d{4}/);

      // -- The order of classes also holds for places staff give and hold ------
      const gus = await person('Gus', 'Hale');
      const hana = await person('Hana', 'Ito');
      const plainReason = /earlier classes of this program first/;
      const queue = (learner: Person) => {
        as(learner);
        return client.POST('/api/v1/waitlist-entries', {
          body: {
            personId: learner.personId,
            classId: classes.teach,
            creditMode: 'noncredit',
            idempotencyKey: `${learner.personId}-waits`,
          },
        });
      };
      refused('waiting for it', await queue(gus), 422, plainReason);
      await api.signIn('staff-a');
      const byStaff = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId: gus.personId,
          classId: classes.teach,
          creditMode: 'noncredit',
          idempotencyKey: 'gus-by-staff',
        },
      });
      refused('staff placing him', byStaff, 422, plainReason);
      const leavePrepare = async (learner: Person) => {
        as(learner);
        ok(
          'leave prepare',
          await client.POST(
            '/api/v1/class-enrollments/{classEnrollmentId}/withdrawal',
            {
              params: {
                path: {
                  classEnrollmentId:
                    placements.get(`${learner.personId}:prepare`) ?? '',
                },
              },
            },
          ),
        );
      };
      for (const learner of [gus, hana]) {
        ok('joins prepare', await join(learner, 'prepare'));
        ok('waits for teach', await queue(learner));
      }
      await leavePrepare(gus);
      await api.signIn('staff-a');
      const line = ok(
        'line',
        await client.GET('/api/v1/operations/{operationId}/class-waitlists', {
          params: { path, query: { classId: classes.teach } },
        }),
      );
      assert.deepEqual(
        line.items.map((item) => [item.personId, item.waitsForEarlier]),
        [
          [gus.personId, true],
          [hana.personId, false],
        ],
      );
      // A seat goes to the first person who could take it.
      const seat = ok(
        'seat offer',
        await client.POST('/api/v1/classes/{classId}/seat-offers', {
          params: { path: { classId: classes.teach } },
          body: { days: 3, idempotencyKey: 'teach-seat' },
        }),
      );
      assert.equal(seat.personId, hana.personId);
      const claim = () =>
        client.POST('/api/v1/seat-reservations/{reservationId}/claim', {
          params: { path: { reservationId: seat.reservationId } },
          body: {
            personId: hana.personId,
            creditMode: 'noncredit',
            idempotencyKey: 'hana-claims',
          },
        });
      await leavePrepare(hana);
      refused('claiming too soon', await claim(), 422, plainReason);
      // Staff let her go ahead, and the seat held for her is still hers.
      const earlier = (await pathwayOf(hana)).steps.find(
        (step) => step.requirementId === prepare,
      );
      await api.signIn('staff-a');
      ok(
        'waive the earlier one',
        await client.POST(
          '/api/v1/learner-requirement-assignments/{assignmentId}/transitions',
          {
            params: { path: { assignmentId: earlier?.assignmentId ?? '' } },
            body: { expectedState: 'assigned', nextState: 'waived' },
          },
        ),
      );
      as(hana);
      ok('claims the held seat', await claim());

      // -- Back from a deferral, the order of classes still holds -------------
      const iris = await person('Iris', 'Lund');
      ok('iris joins prepare', await join(iris, 'prepare'));
      const { enrollmentId: irisEnrollment } = await pathwayOf(iris);
      await api.signIn('staff-a');
      const deferral = ok(
        'deferral',
        await client.POST('/api/v1/enrollment-deferrals', {
          body: {
            enrollmentId: irisEnrollment,
            returnOn: new Date(Date.now() + 20 * 86_400_000)
              .toISOString()
              .slice(0, 10),
            reason: 'Caring for a parent.',
            idempotencyKey: 'iris-defers',
          },
        }),
      );
      assert.equal(deferral.classesEnded, 1);
      const joinTeach = (key: string) =>
        client.POST('/api/v1/class-enrollments', {
          body: {
            personId: iris.personId,
            classId: classes.teach,
            creditMode: 'noncredit',
            idempotencyKey: key,
          },
        });
      as(iris);
      refused(
        'back by joining the later class',
        await joinTeach('iris-back-early'),
        422,
        plainReason,
      );
      await api.signIn('staff-a');
      ok(
        'the deferral ends',
        await client.POST('/api/v1/enrollment-deferrals/{deferralId}/end', {
          params: { path: { deferralId: deferral.deferralId } },
        }),
      );
      refused(
        'placed by staff',
        await joinTeach('iris-by-staff'),
        422,
        plainReason,
      );
      const waitingStep = (await pathwayOf(iris)).steps.find(
        (step) => step.requirementId === prepare,
      );
      await api.signIn('staff-a');
      ok(
        'waive it',
        await client.POST(
          '/api/v1/learner-requirement-assignments/{assignmentId}/transitions',
          {
            params: { path: { assignmentId: waitingStep?.assignmentId ?? '' } },
            body: { expectedState: 'assigned', nextState: 'waived' },
          },
        ),
      );
      as(iris);
      ok('iris is back', await joinTeach('iris-is-back'));
    } finally {
      await api.close();
    }
  },
);
