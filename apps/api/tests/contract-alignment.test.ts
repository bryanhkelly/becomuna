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

const inventorySchema = z.array(
  z.object({
    operationId: z.string().min(1),
    fields: z.array(z.string().min(1)),
    disposition: z.enum(['strict', 'versioned', 'intentional', 'restricted']),
    owner: z.string().min(1),
    rationale: z.string().min(1),
    status: z.enum(['merged', 'candidate']),
  }),
);

const flexibleInventory = inventorySchema.parse(
  JSON.parse(
    readFileSync(
      new URL(
        '../../../docs/api/phases/04-flexible-contract-inventory.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ),
);

const schemaNode = z.record(z.string(), z.unknown());

function flexiblePaths(value: unknown, location: string): string[] {
  if (value === undefined) return [];
  const node = schemaNode.parse(value);
  assert.ok(
    !Object.hasOwn(node, '$ref'),
    'Resolve referenced schemas before updating the flexible inventory: ' +
      location,
  );
  const shape = schemaShape.parse(node);
  const found: string[] = [];
  if (
    Object.keys(node).length === 0 ||
    shape.additionalProperties === true ||
    (shape.type === 'object' &&
      shape.properties === undefined &&
      shape.additionalProperties === undefined)
  ) {
    found.push(location);
  }
  for (const [key, child] of Object.entries(shape.properties ?? {})) {
    found.push(...flexiblePaths(child, location + '.' + key));
  }
  if (shape.items !== undefined) {
    found.push(...flexiblePaths(shape.items, location + '[]'));
  }
  for (const keyword of ['anyOf', 'oneOf', 'allOf']) {
    const children = node[keyword];
    if (children === undefined) continue;
    for (const [index, child] of z
      .array(z.unknown())
      .parse(children)
      .entries()) {
      found.push(
        ...flexiblePaths(child, location + '.' + keyword + '[' + index + ']'),
      );
    }
  }
  return found;
}

void test('every flexible JSON request and success response path is dispositioned', () => {
  const operations = operationsById();
  const expected = new Map<string, string[]>();
  for (const item of flexibleInventory) {
    assert.ok(operations.has(item.operationId), item.operationId);
    assert.ok(!expected.has(item.operationId), item.operationId);
    expected.set(item.operationId, [...item.fields].sort());
  }

  for (const [id, operation] of operations) {
    const actual = flexiblePaths(
      operation.requestBody?.content['application/json']?.schema,
      'body',
    );
    for (const [status, value] of Object.entries(operation.responses)) {
      if (!/^2\d\d$/.test(status)) continue;
      actual.push(
        ...flexiblePaths(value.content?.['application/json']?.schema, status),
      );
    }
    assert.deepEqual(actual.sort(), expected.get(id) ?? [], id);
  }
});

void test('guardian authority uses one strict purpose vocabulary', () => {
  const operations = operationsById();
  const schemaAt = (value: unknown, ...path: string[]) => {
    let node = value;
    for (const key of path) node = schemaNode.parse(node)[key];
    return schemaNode.parse(node);
  };
  const created = operations.get('establishGuardianAuthority');
  assert.ok(created);
  const scope = schemaAt(
    created.requestBody?.content['application/json']?.schema,
    'properties',
    'scope',
  );
  assert.equal(scope['type'], 'object');
  assert.equal(scope['additionalProperties'], false);
  const flags = schemaNode.parse(scope['properties']);
  assert.deepEqual(Object.keys(flags).sort(), [
    'academic_records',
    'attendance',
    'conference',
    'credentials',
    'custody',
    'enrollment',
    'gradebook',
    'health',
    'instruction',
    'learning',
    'purchase',
    'support',
  ]);
  for (const flag of Object.values(flags)) {
    assert.deepEqual(flag, { type: 'boolean' });
  }
  assert.deepEqual(
    schemaAt(
      response(operations, 'establishGuardianAuthority', '201'),
      'properties',
      'scope',
    ),
    scope,
  );
  assert.deepEqual(
    schemaAt(
      response(operations, 'listGuardianAuthorities', '200'),
      'properties',
      'items',
      'items',
      'properties',
      'scope',
    ),
    scope,
  );
  assert.deepEqual(
    schemaAt(
      response(operations, 'getMyWorkspace', '200'),
      'properties',
      'sections',
      'properties',
      'dependents',
      'items',
      'properties',
      'details',
      'properties',
      'scope',
    ),
    scope,
  );
});

void test('transcript snapshot types the stable identity and credit envelope', () => {
  const operations = operationsById();
  const collection = schemaShape.parse(
    response(operations, 'listAcademicTranscripts', '200'),
  );
  const items = schemaShape.parse(collection.properties?.['items']);
  const record = schemaShape.parse(items.items);
  const snapshot = closedRecord(
    record.properties?.['snapshot'],
    'student_number grades',
    'transcript snapshot',
  );
  const grades = schemaShape.parse(snapshot['grades']);
  assert.equal(grades.type, 'array');
  const grade = schemaShape.parse(grades.items);
  assert.equal(grade.additionalProperties, false);
  assert.deepEqual(grade.required, [
    'grade_id',
    'class_id',
    'result',
    'credits',
  ]);
  assert.equal(
    schemaShape.parse(grade.properties?.['grade_id']).type,
    'string',
  );
  assert.equal(
    schemaShape.parse(grade.properties?.['class_id']).type,
    'string',
  );
  assert.equal(schemaShape.parse(grade.properties?.['credits']).type, 'number');
  assert.deepEqual(grade.properties?.['result'], {});
  const identity = closedRecord(
    snapshot['metadata'],
    'version student_name issuer_id issuer_name operation_id',
    'versioned transcript identity',
  );
  assert.equal(schemaShape.parse(identity['version']).type, 'integer');
  const detail = closedRecord(
    grade.properties?.['metadata'],
    'class_title checkpoint_title checkpoint_kind term_id term_name year_name recorded_credit_units credit_awards',
    'versioned transcript coursework',
  );
  const awards = schemaShape.parse(detail['credit_awards']);
  assert.equal(awards.type, 'array');
  closedRecord(
    awards.items,
    'award_id grade_id subject credit_units',
    'transcript credit provenance',
  );
  assert.ok(
    !schemaShape
      .parse(record.properties?.['snapshot'])
      .required?.includes('metadata'),
  );
  assert.ok(!grade.required?.includes('metadata'));
});
