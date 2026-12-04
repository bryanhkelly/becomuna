import {
  collectionSchemaOf,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';

const text = { type: 'string' } as const;
const integer = { type: 'integer' } as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const nullableInstant = {
  type: 'string',
  format: 'date-time',
  nullable: true,
} as const;
const nullableText = { ...text, nullable: true } as const;

export const learningProjections = {
  assignments: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      assignmentId: uuidSchema,
      title: text,
      revisionId: uuidSchema,
      instructions: text,
      dueAt: nullableInstant,
    }),
  ),
  progress: recordSchemaOf({
    classEnrollmentId: uuidSchema,
    completedActivityCount: integer,
    activityCount: integer,
    activeStudySeconds: integer,
    verifiedLearningMinutes: text,
  }),
  privateNotes: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      lessonId: uuidSchema,
      body: text,
      revision: integer,
      updatedAt: nullableInstant,
    }),
  ),
  submissions: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      revisionId: uuidSchema,
      recipientId: uuidSchema,
      assignmentId: uuidSchema,
      evaluationId: nullableUuid,
      learnerPersonId: uuidSchema,
      givenName: text,
      familyName: text,
      state: text,
      revision: integer,
      expectedHead: integer,
      points: nullableText,
      feedback: nullableText,
      releasedAt: nullableInstant,
    }),
  ),
  releasedGradebook: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      itemId: uuidSchema,
      title: text,
      maxPoints: nullableText,
      revisionId: uuidSchema,
      points: nullableText,
      feedback: nullableText,
      releasedAt: nullableInstant,
    }),
  ),
} as const;
