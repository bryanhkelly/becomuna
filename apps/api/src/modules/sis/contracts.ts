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
const boolean = { type: 'boolean' } as const;

export const sisProjections = {
  students: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      personId: uuidSchema,
      institutionId: uuidSchema,
      studentNumber: text,
      status: text,
    }),
  ),
  attendance: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      enrollmentId: uuidSchema,
      learnerId: uuidSchema,
      attendanceDate: { type: 'string', format: 'date' },
      state: text,
      recordedBy: uuidSchema,
      isCurrent: boolean,
      supersedesId: nullableUuid,
    }),
  ),
  transcripts: collectionSchemaOf(
    recordSchemaOf({
      id: uuidSchema,
      studentRecordId: uuidSchema,
      learnerId: uuidSchema,
      snapshot: { type: 'object', additionalProperties: true },
      issuedAt: nullableInstant,
      supersedesId: nullableUuid,
    }),
  ),
  eligibility: recordSchemaOf({
    studentRecordId: uuidSchema,
    requirementId: uuidSchema,
    requiredCount: integer,
    fulfilledCount: integer,
    eligible: boolean,
  }),
} as const;
