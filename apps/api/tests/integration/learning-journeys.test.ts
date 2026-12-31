import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  createBecomunaClient,
  loadDependentGrades,
  loadLearnerClasswork,
  loadTeacherReviewQueue,
} from '../../../../packages/sdk/src/index.js';
import { validateCurriculumPlan } from '../../src/modules/programs/curriculum-plan.js';
import {
  accountMailbox,
  allowGrading,
  appointTeacher,
  approveLaunch,
  createAccount,
  createTeenager,
  enrollTeenager,
  foundSite,
  giveOrganizationRole,
  joinClass,
  offerProgram,
  openClass,
  platformOperator,
  replaceGuardianAuthority,
} from './support/builders.js';
import {
  curriculumAuthor,
  curriculumStore,
} from './support/curriculum-package.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';
import { exerciseReturnsAndKeys } from './support/returns-and-keys-journey.js';

const DATABASE = 'becomuna_test_ws04_api';
const CLASS_TITLE = 'WS-04 self-paced writing';

/** One reading, and the quiz that gives the school a question bank. */
const WRITING_PLAN = validateCurriculumPlan({
  schemaVersion: 'curriculum-plan/v1',
  packageKey: 'self-paced-writing',
  revision: 1,
  title: 'Self-paced writing',
  modules: [{ key: 'start', title: 'Start', lessonKeys: ['paragraph'] }],
  lessons: [
    {
      key: 'paragraph',
      title: 'Useful paragraph',
      objectives: ['Support one claim with one detail'],
      assetKeys: [],
      activities: [
        {
          key: 'read',
          title: 'Read and practice',
          kind: 'reading',
          assetKeys: [],
        },
      ],
      assessments: [
        {
          key: 'warm-up',
          title: 'Warm-up',
          purpose: 'formative',
          questions: [
            {
              key: 'one-claim',
              kind: 'true_false',
              prompt: 'A paragraph makes one main claim.',
              answer: true,
              points: 1,
            },
          ],
        },
      ],
    },
  ],
  assets: [],
  courses: [
    {
      key: 'writing',
      title: 'Self-paced writing',
      moduleKeys: ['start'],
      deliveryPlans: [
        {
          key: 'self-paced',
          mode: 'self_paced',
          sessions: [],
          requiredAssetKeys: [],
          optionalAssetKeys: [],
        },
      ],
    },
  ],
});

function text(row: { [key: string]: unknown }, key: string): string {
  const value = row[key];
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new Error(`Expected ${key} in ${JSON.stringify(row)}`);
  }
  return String(value);
}

void test(
  'WS04 self-paced assignment, study, release, and guardian journey',
  disposableRun,
  async () => {
    const fileBytes = Buffer.from('PLAT-03 controlled provider file');
    const store = curriculumStore();
    const fileDigest = store.hold(fileBytes, 'application/pdf');
    assert.equal(
      fileDigest,
      createHash('sha256').update(fileBytes).digest('hex'),
    );
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: DATABASE,
      poolMax: 2,
      app: { ...store.options, ...mailbox.options },
    });
    store.start();
    const { client, credentials, database } = api;
    const sdkOptions = {
      baseUrl: api.baseUrl,
      accessToken: credentials.accessToken,
    };
    let operationId = '';

    const uploadFile = async (
      idempotencyKey: string,
      purpose: { assignmentRevisionId: string } | { recipientId: string },
    ) => {
      const body = {
        operationId,
        contentType: 'application/pdf',
        size: fileBytes.length,
        sha256: fileDigest,
        idempotencyKey,
        ...purpose,
      };
      const begun = await client.POST('/api/v1/files/uploads', { body });
      assert.equal(begun.response.status, 200, JSON.stringify(begun.error));
      const uploadId = text(begun.data ?? {}, 'uploadId');
      assert.ok(begun.data?.upload);
      const replay = await client.POST('/api/v1/files/uploads', { body });
      assert.equal(replay.data?.uploadId, uploadId);
      const params = { path: { operationId, uploadId } };
      const completed = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
        { params },
      );
      assert.equal(completed.response.status, 200);
      assert.equal(completed.data?.state, 'verified');
      assert.equal(completed.data?.assetId, null);
      const activated = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
        { params },
      );
      assert.equal(
        activated.response.status,
        200,
        JSON.stringify(activated.error),
      );
      assert.equal(activated.data?.assetId, uploadId);
      return uploadId;
    };

    try {
      const school = await foundSite(api, mailbox, {
        email: 'office@example.test',
        siteName: 'Harbor Site',
      });
      const { organizationId } = school;
      operationId = school.operationId;
      const operator = await platformOperator(api);
      api.selectOrganization(undefined);
      await approveLaunch(api, school, operator);
      await giveOrganizationRole(api, {
        organizationId,
        roleCode: 'registrar',
        administrator: school,
        person: school,
      });
      const account = async (email: string, givenName: string) => {
        const made = await createAccount(api, mailbox, {
          email,
          purpose: 'personal',
          givenName,
          familyName: 'Hopper',
        });
        return { personId: made.personId, credential: made.credential ?? '' };
      };
      const grace = await account('grace@example.test', 'Grace');
      const family = await createTeenager(api, mailbox, {
        familyName: 'Lovelace',
        teenager: { email: 'ada@example.test', givenName: 'Ada' },
        parent: { email: 'ruth@example.test', givenName: 'Ruth' },
      });
      const ada = family.teenager;
      /** Signs a person in; staff work inside their organization. */
      const as = (person: { credential: string }) => {
        credentials.replace(person.credential);
        api.selectOrganization(
          person === school || person === grace ? organizationId : undefined,
        );
      };

      // The school publishes its course, which also opens its question bank.
      as(school);
      const author = curriculumAuthor(api, store, school);
      const imported = await author.importPlan(
        await author.uploadJson(WRITING_PLAN),
      );
      assert.ok(imported.data, JSON.stringify(imported.error));
      const { courseVersionId } = await author.release(imported.data.importId);
      // No operation lists question banks, so its id is read back.
      const bankId = database.read(
        `SELECT id FROM item_banks WHERE owner_id='${organizationId}'`,
      );
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Self-paced writing',
        key: 'ws04-program',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: CLASS_TITLE,
        key: 'ws04-class',
      });
      const adoption = await client.POST(
        '/api/v1/classes/{classId}/curriculum-adoptions',
        {
          params: { path: { classId } },
          body: { courseVersionId, idempotencyKey: 'ws04-adoption' },
        },
      );
      assert.equal(
        adoption.response.status,
        200,
        JSON.stringify(adoption.error),
      );
      const appointment = {
        organizationId,
        operationId,
        classId,
        administrator: school,
        teacher: grace,
      };
      const roleAssignmentId = await appointTeacher(api, appointment);
      const { classEnrollmentId: enrollmentId } = await enrollTeenager(api, {
        family,
        administrator: school,
        organizationId,
        deploymentId,
        classId,
        key: 'ws04-learner',
        scope: { enrollment: true, gradebook: true },
      });
      await allowGrading(api, store, {
        organizationId,
        operationId,
        classEnrollmentId: enrollmentId,
        administrator: school,
        teacherId: grace.personId,
        roleAssignmentId,
        key: 'ws04-grading',
      });
      const guardianCovers = (
        scope: Parameters<typeof replaceGuardianAuthority>[1]['scope'],
      ) => {
        api.selectOrganization(undefined);
        return replaceGuardianAuthority(api, {
          family,
          administrator: school,
          organizationId,
          scope,
        });
      };

      as(grace);
      const created = await client.POST(
        '/api/v1/classes/{classId}/assignments',
        {
          params: { path: { classId } },
          body: {
            title: 'Write a useful paragraph',
            instructions: 'Draft one evidence-based paragraph.',
            idempotencyKey: 'ws04-assignment-create',
          },
        },
      );
      assert.equal(created.response.status, 201);
      const assignmentId = text(created.data ?? {}, 'assignmentId');
      const revisionId = text(created.data ?? {}, 'revisionId');
      const edited = await client.PATCH('/api/v1/assignments/{assignmentId}', {
        params: { path: { assignmentId } },
        body: {
          expectedRevision: 1,
          title: 'Write a concise paragraph',
          instructions: 'Use one claim and one supporting detail.',
        },
      });
      assert.equal(edited.response.status, 200);
      const drafts = await client.GET(
        '/api/v1/classes/{classId}/staff-assignments',
        { params: { path: { classId } } },
      );
      assert.equal(drafts.response.status, 200);
      const reopened = drafts.data?.items.find(
        (item) => item.assignmentId === assignmentId,
      );
      assert.ok(reopened);
      assert.equal(reopened.state, 'draft');
      assert.equal(reopened.title, 'Write a concise paragraph');
      assert.equal(reopened.revisionId, revisionId);
      assert.equal(
        reopened.instructions,
        'Use one claim and one supporting detail.',
      );
      // PLAT-03 authenticated SDK attachment journey with persisted readback.
      const teacherUploadId = await uploadFile('ws04-teacher-upload', {
        assignmentRevisionId: revisionId,
      });
      const assignmentFileParams = {
        path: { classId, assignmentId },
      };
      const attached = await client.PUT(
        '/api/v1/classes/{classId}/assignments/{assignmentId}/files',
        {
          params: assignmentFileParams,
          body: {
            revisionId,
            expectedAssetIds: [],
            uploadIds: [teacherUploadId],
          },
        },
      );
      assert.equal(attached.response.status, 200);
      assert.deepEqual(attached.data?.items, [
        { assetId: teacherUploadId, position: 1 },
      ]);
      // Reopening the draft shows the file, which the next change must name.
      const withFile = await client.GET(
        '/api/v1/classes/{classId}/staff-assignments',
        { params: { path: { classId } } },
      );
      const draftWithFile = withFile.data?.items.find(
        (item) => item.assignmentId === assignmentId,
      );
      assert.equal(draftWithFile?.operationId, operationId);
      assert.deepEqual(draftWithFile.files, [
        {
          assetId: teacherUploadId,
          contentType: 'application/pdf',
          size: fileBytes.length,
          fileName: null,
          own: true,
        },
      ]);
      as(ada);
      const learnerAttaches = await client.PUT(
        '/api/v1/classes/{classId}/assignments/{assignmentId}/files',
        {
          params: assignmentFileParams,
          body: {
            revisionId,
            expectedAssetIds: [teacherUploadId],
            uploadIds: [],
          },
        },
      );
      assert.ok([403, 404].includes(learnerAttaches.response.status));
      as(grace);
      const published = await client.POST(
        '/api/v1/assignments/{assignmentId}/publish',
        {
          params: { path: { assignmentId } },
          body: {
            revisionId,
            maxPoints: '100',
            recipientEnrollmentIds: [enrollmentId],
            idempotencyKey: 'ws04-assignment-publish',
          },
        },
      );
      assert.equal(published.response.status, 200);
      const afterPublishing = await client.PUT(
        '/api/v1/classes/{classId}/assignments/{assignmentId}/files',
        {
          params: assignmentFileParams,
          body: {
            revisionId,
            expectedAssetIds: [teacherUploadId],
            uploadIds: [],
          },
        },
      );
      assert.equal(afterPublishing.response.status, 422);

      as(ada);
      const resources = await client.GET(
        '/api/v1/classes/{classId}/assignments/{assignmentId}/files',
        { params: assignmentFileParams },
      );
      assert.equal(resources.response.status, 200);
      assert.deepEqual(resources.data?.items, [
        {
          assetId: teacherUploadId,
          position: 1,
          contentType: 'application/pdf',
          size: fileBytes.length,
          fileName: null,
        },
      ]);
      const curriculum = await client.GET(
        '/api/v1/classes/{classId}/curriculum/activities',
        { params: { path: { classId } } },
      );
      assert.equal(curriculum.response.status, 200);
      assert.equal(curriculum.data?.items.length, 1);
      assert.deepEqual(curriculum.data?.items[0]?.configuration, {});
      const activityId = text(curriculum.data?.items[0] ?? {}, 'activityId');
      const lessonId = text(curriculum.data?.items[0] ?? {}, 'lessonId');
      const study = await client.POST(
        '/api/v1/class-enrollments/{enrollmentId}/study-sessions',
        {
          params: { path: { enrollmentId } },
          body: {
            clientId: randomUUID(),
            idempotencyKey: 'ws04-study-01',
          },
        },
      );
      assert.equal(study.response.status, 201);
      const studyId = text(study.data ?? {}, 'studyId');
      await new Promise((resolve) => setTimeout(resolve, 20));
      const completedAt = new Date().toISOString();
      const activity = await client.POST(
        '/api/v1/study-sessions/{studyId}/activities',
        {
          params: { path: { studyId } },
          body: {
            activityId,
            eventKey: 'ws04-complete-01',
            kind: 'completed',
            occurredAt: completedAt,
            payload: { source: 'authenticated-client' },
          },
        },
      );
      assert.equal(activity.response.status, 201);
      const backward = await client.POST(
        '/api/v1/study-sessions/{studyId}/activities',
        {
          params: { path: { studyId } },
          body: {
            activityId,
            eventKey: 'ws04-backward-01',
            kind: 'completed',
            occurredAt: new Date(Date.now() - 60_000).toISOString(),
            payload: {},
          },
        },
      );
      assert.equal(backward.response.status, 422);
      const completion = await client.POST(
        '/api/v1/study-sessions/{studyId}/activities/{activityId}/completion',
        {
          params: { path: { studyId, activityId } },
          body: { idempotencyKey: 'ws04-completion-01' },
        },
      );
      assert.equal(completion.response.status, 201);
      const note = await client.PUT(
        '/api/v1/class-enrollments/{enrollmentId}/lessons/{lessonId}/note',
        {
          params: { path: { enrollmentId, lessonId } },
          body: {
            expectedRevision: 0,
            body: 'Private learning note.',
            idempotencyKey: 'ws04-note-01',
          },
        },
      );
      assert.equal(note.response.status, 200);
      const progress = await client.GET(
        '/api/v1/classes/{classId}/learning-progress',
        { params: { path: { classId } } },
      );
      assert.equal(progress.response.status, 200);
      assert.equal(progress.data?.completedActivityCount, 1);
      const learning = await client.GET('/api/v1/me/learning');
      assert.equal(learning.response.status, 200);
      const myClass = learning.data?.classes.find(
        (entry) => entry.classId === classId,
      );
      assert.equal(
        myClass?.completedActivityCount,
        progress.data?.completedActivityCount,
      );
      assert.equal(myClass?.activityCount, progress.data?.activityCount);
      assert.equal(myClass?.nextActivity, null);
      assert.equal(myClass?.lastActivity?.activityId, activityId);
      const ended = await client.POST('/api/v1/study-sessions/{studyId}/end', {
        params: { path: { studyId } },
      });
      assert.equal(ended.response.status, 200);

      const submissionBody = {
        response: { text: 'A concise paragraph.' },
        idempotencyKey: 'ws04-submit-01',
      };
      const submitted = await client.POST(
        '/api/v1/assignments/{assignmentId}/submissions',
        {
          params: { path: { assignmentId } },
          body: submissionBody,
        },
      );
      assert.equal(submitted.response.status, 201);
      const firstSubmissionId = text(submitted.data ?? {}, 'submissionId');
      // The learner's assignment read carries the recipient that a
      // submission attachment is bound to.
      const learnerAssignments = await client.GET(
        '/api/v1/classes/{classId}/assignments',
        { params: { path: { classId } } },
      );
      assert.equal(learnerAssignments.response.status, 200);
      const learnerAssignment = learnerAssignments.data?.items.find(
        (item) => item.assignmentId === assignmentId,
      );
      assert.ok(learnerAssignment);
      const recipientId = learnerAssignment.id;
      assert.equal(recipientId, text(submitted.data ?? {}, 'recipientId'));
      assert.equal(learnerAssignment.revisionId, revisionId);
      const learnerFile = {
        contentType: 'application/pdf',
        size: fileBytes.length,
        sha256: fileDigest,
      };
      // An assignment-revision upload is a staff authoring purpose: a learner
      // is refused, so a submission attachment cannot begin that way.
      const staffPurpose = await client.POST('/api/v1/files/uploads/batch', {
        body: {
          operationId,
          files: [
            {
              ...learnerFile,
              idempotencyKey: 'ws04-learner-staff-purpose',
              assignmentRevisionId: revisionId,
            },
          ],
        },
      });
      assert.equal(staffPurpose.response.status, 404);
      // The learner path the web uses: batch begin bound to the recipient,
      // complete, activate (malware scan), then submit.
      const learnerBegun = await client.POST('/api/v1/files/uploads/batch', {
        body: {
          operationId,
          files: [
            {
              ...learnerFile,
              idempotencyKey: 'ws04-learner-upload',
              recipientId,
            },
          ],
        },
      });
      assert.equal(
        learnerBegun.response.status,
        200,
        JSON.stringify(learnerBegun.error),
      );
      const learnerUploadId = text(
        learnerBegun.data?.items[0] ?? {},
        'uploadId',
      );
      assert.ok(learnerBegun.data?.items[0]?.upload);
      const learnerUploadParams = {
        path: { operationId, uploadId: learnerUploadId },
      };
      const learnerCompleted = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
        { params: learnerUploadParams },
      );
      assert.equal(learnerCompleted.response.status, 200);
      assert.equal(learnerCompleted.data?.state, 'verified');
      // A verified upload that was never scanned cannot be submitted.
      const unscanned = await client.POST(
        '/api/v1/assignments/{assignmentId}/submissions',
        {
          params: { path: { assignmentId } },
          body: {
            response: { text: 'A revised paragraph.' },
            uploadIds: [learnerUploadId],
            idempotencyKey: 'ws04-submit-02',
          },
        },
      );
      assert.equal(unscanned.response.status, 404);
      const learnerActivated = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
        { params: learnerUploadParams },
      );
      assert.equal(
        learnerActivated.response.status,
        200,
        JSON.stringify(learnerActivated.error),
      );
      assert.equal(learnerActivated.data?.assetId, learnerUploadId);
      const resubmitted = await client.POST(
        '/api/v1/assignments/{assignmentId}/submissions',
        {
          params: { path: { assignmentId } },
          body: {
            response: { text: 'A revised paragraph.' },
            uploadIds: [learnerUploadId],
            idempotencyKey: 'ws04-submit-02',
          },
        },
      );
      assert.equal(resubmitted.response.status, 201);
      const submissionId = text(resubmitted.data ?? {}, 'submissionId');
      assert.notEqual(submissionId, firstSubmissionId);
      // The learner sees the file with the work that carried it and opens it;
      // submitted_file_names.sql proves the same after the due date.
      const myWork = await client.GET(
        '/api/v1/assignments/{assignmentId}/my-work',
        { params: { path: { assignmentId } } },
      );
      assert.equal(myWork.response.status, 200);
      assert.deepEqual(
        Object.fromEntries(
          (myWork.data?.items ?? []).map((item) => [
            item.submissionId,
            item.files,
          ]),
        ),
        {
          [firstSubmissionId]: [],
          [submissionId]: [
            {
              operationId,
              assetId: learnerUploadId,
              contentType: 'application/pdf',
              size: fileBytes.length,
              fileName: null,
            },
          ],
        },
      );
      const openOwn = () =>
        client.POST(
          '/api/v1/operations/{operationId}/files/uploads/{uploadId}/download',
          { params: learnerUploadParams },
        );
      const ownFile = await openOwn();
      assert.equal(ownFile.response.status, 200, JSON.stringify(ownFile.error));
      assert.equal(ownFile.data?.assetId, learnerUploadId);
      assert.match(ownFile.data.url, /^https:/);
      for (const [person, session] of [
        ['guardian', family.parent],
        ['teacher', grace],
      ] as const) {
        as(session);
        const notTheirs = await openOwn();
        assert.ok([403, 404].includes(notTheirs.response.status), person);
      }

      as(grace);
      const submissions = await client.GET(
        '/api/v1/classes/{classId}/submissions',
        { params: { path: { classId } } },
      );
      assert.equal(submissions.response.status, 200);
      const visible = submissions.data?.items.find(
        (row) => text(row, 'id') === submissionId,
      );
      assert.ok(visible);
      assert.equal(visible.responseText, 'A revised paragraph.');
      assert.deepEqual(visible.attachments, [
        {
          assetId: learnerUploadId,
          contentType: 'application/pdf',
          fileName: null,
        },
      ]);
      const teacherQueue = await loadTeacherReviewQueue(sdkOptions, {
        organizationId,
        classId,
      });
      assert.ok(
        teacherQueue.awaitingGrade.some((row) => row.id === submissionId),
      );
      const submissionRevisionId = text(resubmitted.data ?? {}, 'revisionId');
      const download = await client.POST(
        '/api/v1/classes/{classId}/submission-revisions/{revisionId}/files/{assetId}/download',
        {
          params: {
            path: {
              classId,
              revisionId: submissionRevisionId,
              assetId: learnerUploadId,
            },
          },
        },
      );
      assert.equal(download.response.status, 200);
      assert.equal(download.data?.assetId, learnerUploadId);
      const persistedFiles = database.read(`SELECT
          (SELECT count(*) FROM file_upload_intents
            WHERE id IN ('${teacherUploadId}','${learnerUploadId}')
              AND state='verified' AND activated_asset_id=id),
          (SELECT count(*) FROM assignment_revision_assets
            WHERE revision_id='${revisionId}' AND asset_id='${teacherUploadId}'),
          (SELECT count(*) FROM submission_assets
            WHERE revision_id='${submissionRevisionId}' AND asset_id='${learnerUploadId}')`);
      assert.equal(persistedFiles, '2|1|1');
      const grade = await client.POST(
        '/api/v1/submissions/{submissionId}/grades',
        {
          params: { path: { submissionId } },
          body: {
            points: '80',
            feedback: 'Good supporting evidence.',
            expectedHead: 0,
            idempotencyKey: 'ws04-grade-01',
          },
        },
      );
      assert.equal(grade.response.status, 200);
      const stale = await client.POST(
        '/api/v1/submissions/{submissionId}/grades',
        {
          params: { path: { submissionId } },
          body: {
            points: '81',
            feedback: 'Stale.',
            expectedHead: 0,
            idempotencyKey: 'ws04-grade-stale',
          },
        },
      );
      assert.equal(stale.response.status, 409);
      const corrected = await client.POST(
        '/api/v1/submissions/{submissionId}/grades',
        {
          params: { path: { submissionId } },
          body: {
            points: '85',
            feedback: 'Correction after reviewing the revision.',
            reason: 'Learner resubmission review',
            expectedHead: 1,
            idempotencyKey: 'ws04-grade-02',
          },
        },
      );
      assert.equal(corrected.response.status, 200);
      const correctedRevision = text(corrected.data ?? {}, 'revisionId');

      as(ada);
      const hidden = await client.GET('/api/v1/classes/{classId}/gradebook', {
        params: { path: { classId } },
      });
      assert.equal(hidden.response.status, 200);
      assert.equal(hidden.data?.items.length, 0);

      as(grace);
      const released = await client.POST(
        '/api/v1/grade-revisions/{revisionId}/release',
        { params: { path: { revisionId: correctedRevision } } },
      );
      assert.equal(released.response.status, 200);

      as(ada);
      const gradebook = await client.GET(
        '/api/v1/classes/{classId}/gradebook',
        {
          params: { path: { classId } },
        },
      );
      assert.equal(gradebook.response.status, 200);
      assert.equal(gradebook.data?.items.length, 1);
      assert.equal(gradebook.data?.items[0]?.points, '85.000000');
      const gradeContext = async () =>
        (
          await client.GET('/api/v1/me/notifications', {
            params: { query: { limit: 50 } },
          })
        ).data?.items.find(
          (item) =>
            item.payload['source'] === 'grade' &&
            item.payload['evaluationId'] === gradebook.data?.items[0]?.id,
        )?.context;
      const ownGrade = await gradeContext();
      assert.equal(ownGrade?.title, gradebook.data?.items[0]?.title);
      assert.ok(ownGrade?.className);
      assert.equal(ownGrade?.learnerName, undefined);
      const classwork = await loadLearnerClasswork(sdkOptions, {
        organizationId,
        classId,
      });
      assert.deepEqual(classwork.grades, gradebook.data?.items);

      as(family.parent);
      const guardianView = await client.GET(
        '/api/v1/learners/{learnerId}/classes/{classId}/gradebook',
        {
          params: {
            path: { learnerId: ada.personId, classId },
          },
        },
      );
      assert.equal(guardianView.response.status, 200);
      assert.equal(guardianView.data?.items.length, 1);
      const familyGrade = await gradeContext();
      assert.equal(familyGrade?.title, ownGrade?.title);
      assert.equal(familyGrade?.learnerName, 'Ada');
      const dependentGrades = await loadDependentGrades(sdkOptions, {
        organizationId,
        learnerId: ada.personId,
        classId,
      });
      assert.deepEqual(dependentGrades.items, guardianView.data?.items);
      const privateNotes = await client.GET(
        '/api/v1/classes/{classId}/lesson-notes',
        { params: { path: { classId } } },
      );
      assert.equal(privateNotes.response.status, 200);
      assert.equal(
        (privateNotes.data as { items?: unknown[] } | undefined)?.items?.length,
        0,
      );

      // People circles and contact sharing (0150).
      as(ada);
      const learnerPeople = await client.GET('/api/v1/me/people');
      assert.equal(learnerPeople.response.status, 200);
      const learnerClass = learnerPeople.data?.circles.find(
        (circle) => circle.kind === 'class' && circle.id === classId,
      );
      assert.ok(learnerClass, JSON.stringify(learnerPeople.data));
      assert.equal(
        learnerPeople.data?.circles.some(
          (circle) => circle.kind === 'organization',
        ),
        false,
      );
      assert.deepEqual(
        learnerClass.people.map((person) => [
          person.personId,
          person.relationship,
        ]),
        [[grace.personId, 'teacher']],
      );
      const sharingFor = (personId: string) => ({
        params: { path: { classId, personId } },
      });
      const choiceFor = async () => {
        const choices = await client.GET('/api/v1/me/contact-sharing');
        assert.equal(choices.response.status, 200);
        return choices.data?.items.find((choice) => choice.classId === classId);
      };
      const minorChoice = await choiceFor();
      assert.deepEqual(
        [minorChoice?.isSelf, minorChoice?.canDecide, minorChoice?.shared],
        [true, false, false],
      );
      const minorShare = await client.PUT(
        '/api/v1/me/contact-sharing/{classId}/{personId}',
        sharingFor(ada.personId),
      );
      assert.equal(minorShare.response.status, 422);
      // Someone who may enroll a child also decides for them.
      as(family.parent);
      const childChoice = await choiceFor();
      assert.deepEqual(
        [childChoice?.isSelf, childChoice?.canDecide, childChoice?.shared],
        [false, true, false],
      );
      const childCircle = (await client.GET('/api/v1/me/people')).data;
      assert.ok(childCircle?.circles.some(({ kind }) => kind === 'dependent'));

      // An adult classmate decides for themselves.
      const sam = await account('sam@example.test', 'Sam');
      as(sam);
      await joinClass(api, {
        classId,
        personId: sam.personId,
        key: 'ws04-classmate',
      });
      for (const attempt of [1, 2]) {
        const shared = await client.PUT(
          '/api/v1/me/contact-sharing/{classId}/{personId}',
          sharingFor(sam.personId),
        );
        assert.equal(shared.response.status, 200, `share ${attempt}`);
        assert.equal(shared.data?.shared, true);
      }
      const adultChoice = await choiceFor();
      assert.equal(adultChoice?.canDecide, true);
      assert.equal(adultChoice?.shared, true);
      assert.ok(adultChoice?.sharedBy);
      assert.ok(adultChoice?.decidedAt);
      as(ada);
      const sharedBySam = async () =>
        (await client.GET('/api/v1/me/people')).data?.circles
          .find((circle) => circle.kind === 'class' && circle.id === classId)
          ?.people.find((person) => person.personId === sam.personId)?.shared;
      assert.match(JSON.stringify(await sharedBySam()), /sam@example\.test/);

      as(grace);
      const teacherPeople = await client.GET('/api/v1/me/people');
      assert.equal(teacherPeople.response.status, 200);
      const teaching = teacherPeople.data?.circles.find(
        (circle) => circle.kind === 'teaching' && circle.id === classId,
      );
      const taught = teaching?.people.find(
        (person) => person.personId === ada.personId,
      );
      assert.equal(taught?.relationship, 'learner');
      // Staff read their directory for contact details; circles share them
      // only between learners.
      assert.equal(taught?.shared, null);
      // The other staff of the teacher's organization, by name and role (0200).
      const staff = teacherPeople.data?.circles.find(
        (circle) =>
          circle.kind === 'organization' && circle.id === organizationId,
      );
      assert.ok(staff?.people.length, JSON.stringify(teacherPeople.data));
      assert.ok(
        staff.people.every(
          (person) =>
            person.personId !== grace.personId &&
            !['learner', 'guardian'].includes(person.relationship) &&
            person.shared === null,
        ),
      );
      const teacherShare = await client.PUT(
        '/api/v1/me/contact-sharing/{classId}/{personId}',
        sharingFor(ada.personId),
      );
      assert.equal(teacherShare.response.status, 404);

      // A gradebook-only guardian authority does not open a child's circle.
      await guardianCovers({ gradebook: true });
      as(family.parent);
      const guardianPeople = await client.GET('/api/v1/me/people');
      assert.equal(guardianPeople.response.status, 200);
      assert.equal(
        guardianPeople.data?.circles.some(
          (circle) => circle.kind === 'dependent',
        ),
        false,
      );
      const guardianShare = await client.DELETE(
        '/api/v1/me/contact-sharing/{classId}/{personId}',
        sharingFor(ada.personId),
      );
      assert.equal(guardianShare.response.status, 404);

      as(sam);
      for (const attempt of [1, 2]) {
        const withdrawn = await client.DELETE(
          '/api/v1/me/contact-sharing/{classId}/{personId}',
          sharingFor(sam.personId),
        );
        assert.equal(withdrawn.response.status, 200, `withdraw ${attempt}`);
        assert.equal(withdrawn.data?.shared, false);
      }
      assert.equal(
        database.read(`SELECT string_agg(decision || ':' || is_current, ',' ORDER BY recorded_at, is_current)
           FROM consents WHERE subject_id='${sam.personId}' AND purpose='contact_sharing'`),
        'granted:false,revoked:true',
      );
      as(ada);
      assert.equal(await sharedBySam(), null);

      // People destinations and platform account search (0152).
      const learnerDestinations = await client.GET(
        '/api/v1/me/people/destinations',
      );
      assert.equal(learnerDestinations.response.status, 200);
      assert.equal(learnerDestinations.data?.platformAccounts, false);
      const learnerSearch = await client.GET('/api/v1/platform/accounts', {
        params: { query: { query: 'ada' } },
      });
      assert.equal(learnerSearch.response.status, 404);
      // A teacher has no organization directory: staff appear as a circle of
      // names and roles instead.
      as(grace);
      const teacherDestinations = await client.GET(
        '/api/v1/me/people/destinations',
      );
      assert.equal(teacherDestinations.data?.platformAccounts, false);
      assert.deepEqual(teacherDestinations.data?.organizations, []);
      as(operator);
      const operatorDestinations = await client.GET(
        '/api/v1/me/people/destinations',
      );
      assert.equal(operatorDestinations.response.status, 200);
      assert.equal(operatorDestinations.data?.platformAccounts, true);
      const shortSearch = await client.GET('/api/v1/platform/accounts', {
        params: { query: { query: 'a' } },
      });
      assert.equal(shortSearch.response.status, 400);
      const found = await client.GET('/api/v1/platform/accounts', {
        params: { query: { query: 'ADA' } },
      });
      assert.equal(found.response.status, 200, JSON.stringify(found.error));
      const adaAccount = found.data?.items.find(
        (account) => account.personId === ada.personId,
      );
      assert.ok(adaAccount, JSON.stringify(found.data));
      assert.ok(
        adaAccount.organizations.some(
          (organization) => organization.organizationId === organizationId,
        ),
      );
      assert.equal(
        database.read(`SELECT details->>'query' || ':' || ((details->>'found')::int > 0)
           FROM audit_events
           WHERE action='platform.accounts.searched' AND actor_id='${operator.personId}'
           ORDER BY occurred_at DESC LIMIT 1`),
        'ada:true',
      );
      // My contacts (0153): private to their owner.
      as(ada);
      const contactId = 'c1530000-0000-4000-8000-000000000001';
      const contactPath = { params: { path: { contactId } } };
      const noContacts = await client.GET('/api/v1/me/contacts');
      assert.equal(noContacts.response.status, 200);
      assert.deepEqual(noContacts.data?.items, []);
      const added = await client.PUT('/api/v1/me/contacts/{contactId}', {
        ...contactPath,
        body: {
          name: ' Sam Tutor ',
          email: ' Sam@Example.org ',
          phone: '',
          organization: 'Harbor library',
        },
      });
      assert.equal(added.response.status, 200, JSON.stringify(added.error));
      assert.deepEqual(
        [added.data?.name, added.data?.email, added.data?.phone],
        ['Sam Tutor', 'sam@example.org', null],
      );
      const badEmail = await client.PUT('/api/v1/me/contacts/{contactId}', {
        ...contactPath,
        body: { name: 'Sam Tutor', email: 'not an email' },
      });
      assert.ok(
        badEmail.response.status >= 400 && badEmail.response.status < 500,
      );
      const listed = await client.GET('/api/v1/me/contacts');
      assert.deepEqual(
        listed.data?.items.map((item) => [item.contactId, item.organization]),
        [[contactId, 'Harbor library']],
      );
      assert.equal(
        database.read(`SELECT count(*) FROM audit_events
           WHERE action='personal_contact.saved' AND object_id='${contactId}'
             AND NOT (details ? 'name') AND NOT (details ? 'email')`),
        '1',
      );
      as(grace);
      const othersContacts = await client.GET('/api/v1/me/contacts');
      assert.deepEqual(othersContacts.data?.items, []);
      const takeOver = await client.PUT('/api/v1/me/contacts/{contactId}', {
        ...contactPath,
        body: { name: 'Taken' },
      });
      assert.equal(takeOver.response.status, 404);
      const notDeleted = await client.DELETE(
        '/api/v1/me/contacts/{contactId}',
        contactPath,
      );
      assert.equal(notDeleted.data?.deleted, false);
      as(ada);
      const deleted = await client.DELETE(
        '/api/v1/me/contacts/{contactId}',
        contactPath,
      );
      assert.equal(deleted.data?.deleted, true);
      assert.deepEqual(
        (await client.GET('/api/v1/me/contacts')).data?.items,
        [],
      );

      // Saved views, favorites and names are private and open nothing.
      const viewId = 'c2800000-0000-4000-8000-000000000001';
      const viewPath = { params: { path: { viewId } } };
      const saveView = (name: string, filters: Record<string, string>) =>
        client.PUT('/api/v1/me/saved-views/{viewId}', {
          ...viewPath,
          body: { list: 'documents', name, filters },
        });
      const savedView = await saveView(' Certificates ', {
        group: 'certificate',
      });
      assert.equal(savedView.response.status, 200, JSON.stringify(savedView));
      assert.deepEqual(savedView.data, {
        viewId,
        list: 'documents',
        name: 'Certificates',
        filters: { group: 'certificate' },
      });
      const renamedView = await saveView('Awards', { group: 'certificate' });
      assert.equal(renamedView.data?.name, 'Awards');
      const typedWords = await saveView('Ada', { name: 'Ada Lovelace' });
      assert.equal(typedWords.response.status, 422);
      const recordId = classId;
      const starPath = {
        params: { path: { kind: 'class' as const, recordId } },
      };
      const starred = await client.PUT(
        '/api/v1/me/favorites/{kind}/{recordId}',
        { ...starPath, body: { favorite: true } },
      );
      assert.equal(starred.response.status, 200, JSON.stringify(starred));
      const favorites = await client.GET('/api/v1/me/favorites');
      assert.equal(favorites.response.status, 200);
      assert.deepEqual(
        favorites.data?.items.map((item) => [item.kind, item.id, item.title]),
        [['class', recordId, CLASS_TITLE]],
      );
      const nameQuery = {
        params: {
          query: {
            records: `class.${recordId},class.c2800000-0000-4000-8000-000000000009`,
          },
        },
      };
      const names = await client.GET('/api/v1/me/record-names', nameQuery);
      assert.equal(names.response.status, 200, JSON.stringify(names.error));
      assert.deepEqual(
        names.data?.items.map((item) => [item.id, item.favorite]),
        [[recordId, true]],
      );
      as(grace);
      assert.deepEqual(
        (await client.GET('/api/v1/me/saved-views')).data?.items,
        [],
      );
      assert.deepEqual(
        (await client.GET('/api/v1/me/favorites')).data?.items,
        [],
      );
      assert.equal(
        (await saveView('Taken', { group: 'certificate' })).response.status,
        404,
      );
      const unknownRecord = await client.PUT(
        '/api/v1/me/favorites/{kind}/{recordId}',
        {
          params: {
            path: {
              kind: 'class',
              recordId: 'c2800000-0000-4000-8000-000000000009',
            },
          },
          body: { favorite: true },
        },
      );
      assert.equal(unknownRecord.response.status, 404);
      const signedOut = createBecomunaClient({ baseUrl: api.baseUrl });
      for (const refused of [
        await signedOut.GET('/api/v1/me/saved-views'),
        await signedOut.GET('/api/v1/me/favorites'),
        await signedOut.GET('/api/v1/me/record-names', nameQuery),
        await signedOut.DELETE('/api/v1/me/saved-views/{viewId}', viewPath),
      ])
        assert.equal(refused.response.status, 401);
      as(ada);
      assert.equal(
        (await client.GET('/api/v1/me/saved-views')).data?.items.length,
        1,
      );
      const removedView = await client.DELETE(
        '/api/v1/me/saved-views/{viewId}',
        viewPath,
      );
      assert.equal(removedView.data?.deleted, true);

      as(school);
      const item = await client.POST(
        '/api/v1/assessment-item-banks/{bankId}/items',
        {
          params: {
            path: {
              bankId,
            },
          },
          body: {
            kind: 'single_choice',
            prompt: { text: 'Which detail supports the main claim?' },
            maxPoints: '10',
            scoringKey: { correctChoice: 'evidence' },
            idempotencyKey: 'ws04-item-01',
          },
        },
      );
      assert.equal(item.response.status, 201);
      const itemVersionId = text(item.data ?? {}, 'versionId');
      const itemPublished = await client.POST(
        '/api/v1/assessment-item-versions/{versionId}/publish',
        { params: { path: { versionId: itemVersionId } } },
      );
      assert.equal(itemPublished.response.status, 200);
      const form = await client.POST('/api/v1/assessments', {
        body: {
          ownerId: organizationId,
          title: 'Self-paced evidence check',
          configuration: {
            title: 'Self-paced evidence check',
            max_attempts: 1,
          },
          itemVersionIds: [itemVersionId],
          idempotencyKey: 'ws04-form-01',
        },
      });
      assert.equal(form.response.status, 201);
      const formVersionId = text(form.data ?? {}, 'versionId');
      const formPublished = await client.POST(
        '/api/v1/assessment-versions/{versionId}/publish',
        { params: { path: { versionId: formVersionId } } },
      );
      assert.equal(formPublished.response.status, 200);
      as(grace);
      const administration = await client.POST(
        '/api/v1/classes/{classId}/assessment-administrations',
        {
          params: { path: { classId } },
          body: {
            assessmentVersionId: formVersionId,
            opensAt: new Date(Date.now() - 60_000).toISOString(),
            closesAt: new Date(Date.now() + 3_600_000).toISOString(),
            purpose: 'assessed',
            requiresAccessGrant: false,
            requiresResultReview: true,
            idempotencyKey: 'ws04-administration-01',
          },
        },
      );
      assert.equal(administration.response.status, 201);
      const administrationId = text(
        administration.data ?? {},
        'administrationId',
      );
      const opened = await client.POST(
        '/api/v1/assessment-administrations/{administrationId}/open',
        { params: { path: { administrationId } } },
      );
      assert.equal(opened.response.status, 200);
      // Before anyone takes it, the gradebook lists the assessment and a
      // learner can be excused from it. A later result replaces that.
      const gradedWork = async () =>
        (
          await client.GET('/api/v1/classes/{classId}/gradebook-items', {
            params: { path: { classId } },
          })
        ).data?.items.filter((row) => row.source === 'assessment');
      const untaken = await gradedWork();
      assert.equal(untaken?.length, 1);
      assert.equal(untaken?.[0]?.id, administrationId);
      assert.equal(Number(untaken?.[0]?.maxPoints), 10);
      assert.equal(untaken?.[0]?.recordedCount, 0);
      const recordAssessment = (
        disposition: 'excused' | 'missing' | 'scored',
        points?: string,
      ) =>
        client.POST(
          '/api/v1/classes/{classId}/gradebook-items/{itemId}/results',
          {
            params: {
              path: { classId, itemId: administrationId },
            },
            body: {
              classEnrollmentId: enrollmentId,
              disposition,
              ...(points ? { points } : {}),
              reason: 'Away that week',
              expectedHead: 0,
              idempotencyKey: `ws04-assessment-${disposition}`,
            },
          },
        );
      assert.equal(
        (await recordAssessment('scored', '10')).response.status,
        422,
      );
      assert.equal((await recordAssessment('missing')).response.status, 422);
      const excusedAssessment = await recordAssessment('excused');
      assert.equal(
        excusedAssessment.response.status,
        200,
        JSON.stringify(excusedAssessment.error),
      );
      const scorer = await client.POST(
        '/api/v1/assessment-administrations/{administrationId}/scorers',
        {
          params: { path: { administrationId } },
          body: {
            scorerId: grace.personId,
            roleAssignmentId,
            validFrom: new Date(Date.now() - 60_000).toISOString(),
            validTo: new Date(Date.now() + 3_600_000).toISOString(),
            idempotencyKey: 'ws04-scorer-01',
          },
        },
      );
      assert.equal(scorer.response.status, 201);
      const scoringAssignmentId = text(
        scorer.data ?? {},
        'scoringAssignmentId',
      );

      as(ada);
      const attempt = await client.POST(
        '/api/v1/assessment-administrations/{administrationId}/attempts',
        {
          params: { path: { administrationId } },
          body: {
            enrollmentId,
            idempotencyKey: 'ws04-assessment-attempt-01',
          },
        },
      );
      assert.equal(attempt.response.status, 201);
      const attemptId = text(attempt.data ?? {}, 'attemptId');
      const attemptItems = await client.GET(
        '/api/v1/assessment-attempts/{attemptId}/items',
        { params: { path: { attemptId } } },
      );
      assert.equal(attemptItems.response.status, 200);
      assert.equal(attemptItems.data?.items.length, 1);
      assert.equal('scoringKey' in (attemptItems.data?.items[0] ?? {}), false);
      assert.deepEqual(attemptItems.data?.items[0]?.prompt, {
        text: 'Which detail supports the main claim?',
      });
      assert.equal(attemptItems.data?.items[0]?.responseRevision, 0);
      assert.equal(attemptItems.data?.items[0]?.response, null);
      const attemptItemId = text(attemptItems.data?.items[0] ?? {}, 'itemId');
      const assessmentResponse = await client.POST(
        '/api/v1/assessment-attempts/{attemptId}/items/{itemId}/responses',
        {
          params: { path: { attemptId, itemId: attemptItemId } },
          body: {
            expectedRevision: 0,
            response: { choice: 'evidence' },
            idempotencyKey: 'ws04-assessment-response-01',
          },
        },
      );
      assert.equal(assessmentResponse.response.status, 201);
      const answeredItems = await client.GET(
        '/api/v1/assessment-attempts/{attemptId}/items',
        { params: { path: { attemptId } } },
      );
      assert.equal(answeredItems.response.status, 200);
      assert.equal(answeredItems.data?.items[0]?.responseRevision, 1);
      assert.deepEqual(answeredItems.data?.items[0]?.response, {
        choice: 'evidence',
      });
      assert.equal('scoringKey' in (answeredItems.data?.items[0] ?? {}), false);
      const submittedAssessment = await client.POST(
        '/api/v1/assessment-attempts/{attemptId}/submit',
        { params: { path: { attemptId } } },
      );
      assert.equal(submittedAssessment.response.status, 200);
      const learnerScoringQueue = await client.GET(
        '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/responses',
        { params: { path: { scoringAssignmentId } } },
      );
      assert.equal(learnerScoringQueue.response.status, 200);
      assert.deepEqual(learnerScoringQueue.data, {
        items: [],
        nextCursor: null,
      });

      as(grace);
      const scoringQueue = await client.GET(
        '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/responses',
        { params: { path: { scoringAssignmentId } } },
      );
      assert.equal(scoringQueue.response.status, 200);
      assert.equal(scoringQueue.data?.items.length, 1);
      assert.deepEqual(scoringQueue.data?.items[0]?.scoringKey, {
        correctChoice: 'evidence',
      });
      assert.deepEqual(scoringQueue.data?.items[0]?.prompt, {
        text: 'Which detail supports the main claim?',
      });
      assert.deepEqual(scoringQueue.data?.items[0]?.response, {
        choice: 'evidence',
      });
      assert.equal(scoringQueue.data?.items[0]?.responseRevision, 1);
      const responseId = text(scoringQueue.data?.items[0] ?? {}, 'responseId');
      const score = await client.POST(
        '/api/v1/assessment-responses/{responseId}/scores',
        {
          params: { path: { responseId } },
          body: {
            scoringAssignmentId,
            expectedRevision: 0,
            points: '9',
            idempotencyKey: 'ws04-score-01',
          },
        },
      );
      assert.equal(score.response.status, 201);
      const result = await client.POST(
        '/api/v1/assessment-attempts/{attemptId}/results',
        {
          params: { path: { attemptId } },
          body: {
            expectedRevision: 0,
            idempotencyKey: 'ws04-result-01',
          },
        },
      );
      assert.equal(result.response.status, 201);
      const resultId = text(result.data ?? {}, 'resultId');
      const review = await client.POST(
        '/api/v1/assessment-results/{resultId}/reviews',
        {
          params: { path: { resultId } },
          body: {
            roleAssignmentId,
            decision: 'accepted',
            reason: 'Verified assessed evidence.',
            idempotencyKey: 'ws04-review-01',
          },
        },
      );
      assert.equal(review.response.status, 201);
      const reviewId = text(review.data ?? {}, 'reviewId');
      const adopted = await client.POST(
        '/api/v1/assessment-results/{resultId}/adopt',
        {
          params: { path: { resultId } },
          body: {
            reviewId,
            expectedHead: 1,
            feedback: 'Nine of ten points.',
            idempotencyKey: 'ws04-adopt-01',
          },
        },
      );
      assert.equal(adopted.response.status, 200, JSON.stringify(adopted.error));
      const taken = await gradedWork();
      assert.equal(taken?.length, 1);
      assert.equal(taken?.[0]?.id, administrationId);
      assert.equal(taken?.[0]?.recordedCount, 1);
      const assessmentGradeRevisionId = text(adopted.data ?? {}, 'revisionId');
      const releasedAssessment = await client.POST(
        '/api/v1/grade-revisions/{revisionId}/release',
        { params: { path: { revisionId: assessmentGradeRevisionId } } },
      );
      assert.equal(releasedAssessment.response.status, 200);

      await exerciseReturnsAndKeys({
        client,
        school: () => as(school),
        teacher: () => as(grace),
        learner: () => as(ada),
        guardian: () => as(family.parent),
        guardianCovers,
        offboardTeacher: async () => {
          as(school);
          const left = await client.POST(
            '/api/v1/organizations/{organizationId}/people/{personId}/offboarding',
            {
              params: { path: { organizationId, personId: grace.personId } },
              body: { reason: 'Left the school.' },
            },
          );
          assert.equal(left.data?.endedClassStaffing, 1, JSON.stringify(left));
        },
        reappointTeacher: () => {
          api.selectOrganization(undefined);
          return appointTeacher(api, {
            ...appointment,
            from: new Date().toISOString(),
          });
        },
        database,
        ids: {
          classId,
          enrollmentId,
          learnerId: ada.personId,
          teacherId: grace.personId,
          ownerId: organizationId,
          bankId,
        },
      });

      const persisted = database
        .read(
          `SELECT
           (SELECT count(*) FROM learner_activity_events e
            JOIN learner_study_sessions s ON s.id=e.study_session_id
            WHERE s.id='${studyId}'),
           (SELECT count(*) FROM activity_completions
            WHERE class_enrollment_id='${enrollmentId}' AND activity_id='${activityId}'),
           (SELECT count(*) FROM submission_revisions sr
            JOIN submissions s ON s.id=sr.submission_id
            WHERE s.id IN ('${firstSubmissionId}','${submissionId}')),
           (SELECT count(*) FROM evaluation_revisions
            WHERE id='${correctedRevision}' AND released_at IS NOT NULL AND points=85),
           (SELECT count(*) FROM class_sessions WHERE class_id='${classId}'),
           (SELECT count(*) FROM credit_awards ca
            JOIN official_academic_grades g ON g.id=ca.grade_id
            JOIN class_enrollments ce ON ce.id=g.class_enrollment_id
             WHERE ce.class_id='${classId}'),
            (SELECT count(*) FROM assessment_result_score_pins
             WHERE result_id='${resultId}'),
            (SELECT count(*) FROM evaluation_revisions
             WHERE id='${assessmentGradeRevisionId}' AND assessment_result_id='${resultId}'
               AND assessment_attempt_id='${attemptId}' AND review_id='${reviewId}'
               AND released_at IS NOT NULL)`,
        )
        .trim()
        .split('|');
      assert.deepEqual(persisted, ['1', '1', '2', '1', '0', '0', '1', '1']);
    } finally {
      store.stop();
      await api.close();
    }
  },
);
