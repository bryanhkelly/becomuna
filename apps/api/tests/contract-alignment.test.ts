import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { z } from 'zod';

const contentSchema = z.object({
  content: z.record(z.string(), z.object({ schema: z.unknown() })),
});

const operationSchema = z.object({
  operationId: z.string().min(1),
  responses: z.record(z.string(), contentSchema.partial()),
  requestBody: contentSchema.optional(),
});

const schemaShape = z.object({
  type: z.union([z.string(), z.array(z.string())]).optional(),
  additionalProperties: z.unknown().optional(),
  required: z.array(z.string()).optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  items: z.unknown().optional(),
  pattern: z.string().optional(),
});

const document = z
  .object({
    paths: z.record(z.string(), z.record(z.string(), z.unknown())),
  })
  .parse(
    JSON.parse(
      readFileSync(
        new URL(
          '../../../packages/contracts/openapi/openapi.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );

const methods = new Set([
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'head',
  'options',
  'trace',
]);

type Operation = z.infer<typeof operationSchema>;

function operationsById(): Map<string, Operation> {
  const operations = new Map<string, Operation>();
  for (const path of Object.values(document.paths)) {
    for (const [method, value] of Object.entries(path)) {
      if (!methods.has(method)) continue;
      const operation = operationSchema.parse(value);
      assert.ok(
        !operations.has(operation.operationId),
        'Duplicate operation ID: ' + operation.operationId,
      );
      operations.set(operation.operationId, operation);
    }
  }
  return operations;
}

/** Guard stable envelopes without restricting flexible nested payloads. */
function closedRecord(value: unknown, fields: string, label: string) {
  const schema = schemaShape.parse(value);
  assert.equal(schema.type, 'object', label);
  assert.equal(schema.additionalProperties, false, label);
  assert.ok(schema.properties, label);
  for (const field of fields.split(' ')) {
    assert.ok(Object.hasOwn(schema.properties, field), label + ': ' + field);
    assert.ok(schema.required?.includes(field), label + ': ' + field);
    const child = schemaShape.parse(schema.properties[field]);
    assert.ok(child.type !== undefined, label + ': untyped ' + field);
  }
  return schema.properties;
}

const alignedReceipts = [
  ['createConferenceBooking', '201', 'bookingId slotId learnerId state'],
  [
    'replaceConferenceBooking',
    '200',
    'bookingId slotId learnerId state replacedBookingId',
  ],
  ['cancelConferenceBooking', '200', 'bookingId state'],
  ['createConferenceSeries', '201', 'seriesId state'],
  ['publishConferenceSeries', '200', 'seriesId state'],
  [
    'createConferenceSlot',
    '201',
    'slotId eventId seriesId startsAt endsAt capacity',
  ],
  ['prepareConference', '200', 'bookingId noteId visibility state'],
  ['completeConference', '200', 'bookingId noteId outcome state visibility'],
  ['createAcademicYear', '200', 'academicYearId'],
  ['createAcademicTerm', '200', 'academicTermId academicYearId'],
  ['createAcademicStudent', '200', 'studentRecordId status'],
  ['placeAcademicStudent', '200', 'academicPlacementId studentRecordId'],
  ['recordDailyAttendance', '200', 'attendanceId state isCurrent'],
  ['adoptOfficialAcademicGrade', '200', 'officialGradeId isCurrent'],
  ['awardAcademicCredit', '200', 'creditAwardId credits officialGradeId'],
  [
    'issueAcademicTranscript',
    '200',
    'issuanceId studentRecordId kind supersedesId',
  ],
  [
    'recordGraduationDecision',
    '200',
    'graduationDecisionId decision isCurrent',
  ],
  ['recordStudentCustodyHold', '200', 'custodyHoldId state'],
  ['recordStudentHealthVisit', '200', 'healthVisitId state'],
  ['createStudentSupportPlan', '200', 'supportPlanId state'],
  ['openStudentSafeguardingCase', '200', 'safeguardingCaseId state'],
  ['recordPickupDecision', '200', 'pickupId decision'],
] as const;

const alignedCollections = [
  ['listDependents', 'id personId givenName familyName validFrom validTo'],
  [
    'listConferenceSlots',
    'id seriesId title startsAt endsAt capacity booked remaining',
  ],
  [
    'listConferenceBookings',
    'id seriesId title state learnerId startsAt endsAt',
  ],
  ['listConferenceSeries', 'id operationId organizerId title state slotCount'],
  ['listConferenceNotes', 'id bookingId authorId body visibility createdAt'],
] as const;

function response(
  operations: Map<string, Operation>,
  id: string,
  status: string,
): unknown {
  const operation = operations.get(id);
  assert.ok(operation, 'Missing operation: ' + id);
  const value = operation.responses[status]?.content?.['application/json'];
  assert.ok(value, 'Missing response: ' + id + ' ' + status);
  return value.schema;
}

void test('aligned stable response envelopes remain explicit', () => {
  const operations = operationsById();
  for (const [id, status, fields] of alignedReceipts) {
    closedRecord(response(operations, id, status), fields, id);
  }
  for (const [id, fields] of alignedCollections) {
    const properties = closedRecord(
      response(operations, id, '200'),
      'items nextCursor',
      id,
    );
    const items = schemaShape.parse(properties['items']);
    assert.equal(items.type, 'array', id);
    closedRecord(items.items, fields, id + '.items[]');
  }

  const id = 'listRestrictedStudentRecords';
  const properties = closedRecord(
    response(operations, id, '200'),
    'personId records',
    id,
  );
  const records = schemaShape.parse(properties['records']);
  assert.equal(records.type, 'array', id);
  closedRecord(
    records.items,
    'recordType recordId state details',
    id + '.records[]',
  );
});

void test('commerce keys preserve UUID and canonical text callers', () => {
  const operations = operationsById();
  const ids = [
    'submitPersonalPurchase',
    'submitGuardianPurchase',
    'submitInstitutionalPurchase',
    'fulfillFreePersonalPurchase',
    'fulfillPaidPersonalPurchase',
    'allocatePersonalPurchasePayment',
    'reconcilePersonalPurchaseRefund',
    'reserveOrReleaseLearnerBenefit',
  ];
  for (const id of ids) {
    const operation = operations.get(id);
    assert.ok(operation, id);
    const body = schemaShape.parse(
      operation.requestBody?.content['application/json']?.schema,
    );
    assert.ok(body.required?.includes('idempotencyKey'), id);
    const key = schemaShape.parse(body.properties?.['idempotencyKey']);
    assert.equal(key.type, 'string', id);
    assert.equal(key.pattern, '^[A-Za-z0-9._:-]{8,128}$', id);
    const pattern = new RegExp(key.pattern);
    assert.ok(pattern.test('purchase:learner-a-paid-030'), id);
    assert.ok(pattern.test('f8000000-0000-4000-8000-000000000030'), id);
    assert.ok(!pattern.test('short'), id);
    assert.ok(!pattern.test('a'.repeat(129)), id);
  }
});

void test('stable record guard rejects free-form and untyped fields', () => {
  assert.throws(() => closedRecord({}, 'id', 'empty schema'));
  assert.throws(() =>
    closedRecord(
      { type: 'object', additionalProperties: true },
      'id',
      'open object',
    ),
  );
  assert.throws(() =>
    closedRecord(
      {
        type: 'object',
        additionalProperties: false,
        required: ['id'],
        properties: { id: {} },
      },
      'id',
      'untyped field',
    ),
  );
});
