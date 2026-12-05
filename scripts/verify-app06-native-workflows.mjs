import assert from 'node:assert/strict';
import process from 'node:process';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { openSyntheticNativeSession } from './synthetic-native-session.mjs';

const HARBOR_ORGANIZATION = '10000000-0000-4000-8000-000000000013';
const HARBOR_OPERATION = '10000000-0000-4000-8000-000000003001';
const HARBOR_CALENDAR = '1000000a-0000-4000-8000-000000003001';
const ADA = '10000000-0000-4000-8000-000000001001';
const RUTH = '10000000-0000-4000-8000-000000001005';
const baseUrl = process.env.BECOMUNA_SYNTHETIC_API_URL;
const accessCode = process.env.BECOMUNA_SYNTHETIC_ACCESS_CODE;
const databaseUrl = process.env.MIGRATION_DATABASE_URL;
if (!baseUrl || !accessCode || !databaseUrl) {
  throw new Error(
    'BECOMUNA_SYNTHETIC_API_URL, BECOMUNA_SYNTHETIC_ACCESS_CODE, and MIGRATION_DATABASE_URL are required.',
  );
}

const db = new pg.Client({ connectionString: databaseUrl });
await db.connect();
const opened = [];
const output = [];

function headers(session) {
  const operationId =
    session.workspace.operationId ||
    (session.workspace.organizationId === HARBOR_ORGANIZATION
      ? HARBOR_OPERATION
      : '');
  return {
    'x-becomuna-organization': session.workspace.organizationId,
    ...(operationId ? { 'x-becomuna-operation': operationId } : {}),
    ...(session.workspace.siteId
      ? { 'x-becomuna-site': session.workspace.siteId }
      : {}),
  };
}

async function persona(key, organizationId = HARBOR_ORGANIZATION) {
  const value = await openSyntheticNativeSession({
    personaKey: key,
    baseUrl,
    accessCode,
    organizationId,
  });
  opened.push(value);
  return value;
}

function idempotencyKey(label) {
  return `${label}-${randomUUID()}`;
}

try {
  const platform = await persona('platform-administrator');
  const authorityId = randomUUID();
  const authority = await platform.client.POST(
    '/api/v1/organizations/{organizationId}/guardian-authorities',
    {
      headers: { 'x-becomuna-organization': HARBOR_ORGANIZATION },
      params: { path: { organizationId: HARBOR_ORGANIZATION } },
      body: {
        authorityId,
        guardianId: RUTH,
        dependentId: ADA,
        scope: { learning: true, conference: true },
      },
    },
  );
  assert.equal(authority.response.status, 201);
  output.push(`guardian authority ${authorityId} established`);

  const guardian = await persona('guardian');
  const dependentRead = await guardian.client.GET('/api/v1/dependents', {
    headers: { 'x-becomuna-organization': HARBOR_ORGANIZATION },
    params: { query: { limit: 20 } },
  });
  assert.equal(dependentRead.response.status, 200);
  assert.ok(dependentRead.data?.items.some((item) => item.personId === ADA));
  const guardianAuthorityRead = await guardian.client.GET(
    '/api/v1/guardian-authorities',
    {
      headers: { 'x-becomuna-organization': HARBOR_ORGANIZATION },
      params: { query: { limit: 20 } },
    },
  );
  assert.equal(guardianAuthorityRead.response.status, 200);
  assert.ok(
    guardianAuthorityRead.data?.items.some(
      (item) => item.authorityId === authorityId,
    ),
  );
  output.push('guardian dependent and authority readback verified');

  const registrar = await persona('registrar');
  const registrarHeaders = headers(registrar.session);
  const academicStudents = await registrar.client.GET(
    '/api/v1/academic-students',
    {
      headers: registrarHeaders,
      params: { query: { operationId: HARBOR_OPERATION, limit: 20 } },
    },
  );
  assert.equal(academicStudents.response.status, 200);
  const year = await registrar.client.POST('/api/v1/academic-years', {
    headers: registrarHeaders,
    body: {
      operationId: HARBOR_OPERATION,
      name: `APP-06 native ${new Date().toISOString()}`,
      startsOn: '2026-08-15',
      endsOn: '2027-06-15',
      idempotencyKey: idempotencyKey('app06-year'),
    },
  });
  assert.equal(year.response.status, 200);
  const academicYearId = year.data?.academicYearId;
  assert.ok(academicYearId);
  const term = await registrar.client.POST('/api/v1/academic-terms', {
    headers: registrarHeaders,
    body: {
      academicYearId,
      name: 'APP-06 native verification term',
      startsOn: '2026-08-15',
      endsOn: '2026-12-18',
      idempotencyKey: idempotencyKey('app06-term'),
    },
  });
  assert.equal(term.response.status, 200);
  const student = await registrar.client.POST('/api/v1/academic-students', {
    headers: registrarHeaders,
    body: {
      operationId: HARBOR_OPERATION,
      personId: ADA,
      studentNumber: `APP06-${Date.now()}`,
      idempotencyKey: idempotencyKey('app06-student'),
    },
  });
  assert.equal(student.response.status, 200);
  const studentRecordId = student.data?.studentRecordId;
  assert.ok(studentRecordId);
  const persistedStudent = await db.query(
    `SELECT person_id, status FROM academic_students WHERE id=$1`,
    [studentRecordId],
  );
  assert.equal(persistedStudent.rowCount, 1);
  assert.equal(persistedStudent.rows[0].person_id, ADA);
  assert.equal(persistedStudent.rows[0].status, 'active');
  output.push(`academic year, term, and student ${studentRecordId} persisted`);

  const transcriptRead = await registrar.client.GET(
    '/api/v1/academic-transcripts',
    {
      headers: registrarHeaders,
      params: { query: { operationId: HARBOR_OPERATION, limit: 20 } },
    },
  );
  assert.equal(transcriptRead.response.status, 200);
  const attendanceRead = await registrar.client.GET(
    '/api/v1/daily-attendance',
    {
      headers: registrarHeaders,
      params: { query: { operationId: HARBOR_OPERATION, limit: 20 } },
    },
  );
  assert.ok([200, 403, 404].includes(attendanceRead.response.status));
  output.push(
    `registrar attendance read status ${attendanceRead.response.status}`,
  );

  const support = await registrar.client.POST('/api/v1/student-support-plans', {
    headers: registrarHeaders,
    body: {
      operationId: HARBOR_OPERATION,
      personId: ADA,
      goals: { focus: 'native acceptance verification' },
      idempotencyKey: idempotencyKey('app06-support'),
    },
  });
  assert.equal(support.response.status, 200);
  const health = await registrar.client.POST('/api/v1/student-health-visits', {
    headers: registrarHeaders,
    body: {
      operationId: HARBOR_OPERATION,
      personId: ADA,
      occurredAt: new Date().toISOString(),
      details: { purpose: 'synthetic acceptance only' },
      idempotencyKey: idempotencyKey('app06-health'),
    },
  });
  assert.equal(health.response.status, 200);
  const custody = await registrar.client.POST('/api/v1/student-custody-holds', {
    headers: registrarHeaders,
    body: {
      operationId: HARBOR_OPERATION,
      personId: ADA,
      reason: 'Synthetic restricted-record acceptance.',
      validFrom: new Date(Date.now() - 60_000).toISOString(),
      idempotencyKey: idempotencyKey('app06-custody'),
    },
  });
  assert.equal(custody.response.status, 200);
  const safeguarding = await registrar.client.POST(
    '/api/v1/student-safeguarding-cases',
    {
      headers: registrarHeaders,
      body: {
        operationId: HARBOR_OPERATION,
        personId: ADA,
        details: { category: 'synthetic acceptance only' },
        idempotencyKey: idempotencyKey('app06-safeguarding'),
      },
    },
  );
  assert.equal(safeguarding.response.status, 200);
  const restricted = await registrar.client.GET(
    '/api/v1/restricted-student-records',
    {
      headers: registrarHeaders,
      params: { query: { operationId: HARBOR_OPERATION, personId: ADA } },
    },
  );
  assert.equal(restricted.response.status, 200);
  assert.ok(
    restricted.data?.records.some((item) => item.recordType === 'support_plan'),
  );
  assert.ok(
    restricted.data?.records.some((item) => item.recordType === 'health_visit'),
  );
  assert.ok(
    restricted.data?.records.some((item) => item.recordType === 'custody_hold'),
  );
  assert.ok(
    restricted.data?.records.some(
      (item) => item.recordType === 'safeguarding_case',
    ),
  );
  output.push('registrar restricted records verified by exact subject');

  const guardianRestricted = await guardian.client.GET(
    '/api/v1/restricted-student-records',
    {
      headers: headers(guardian.session),
      params: { query: { operationId: HARBOR_OPERATION, personId: ADA } },
    },
  );
  assert.ok([200, 403].includes(guardianRestricted.response.status));
  if (guardianRestricted.response.status === 200) {
    assert.equal(guardianRestricted.data?.records.length, 0);
  }
  output.push(
    `guardian sensitive read denied without disclosure (${guardianRestricted.response.status})`,
  );

  const teacher = await persona('teacher');
  const teacherHeaders = headers(teacher.session);
  const series = await teacher.client.POST('/api/v1/conference-series', {
    headers: teacherHeaders,
    body: {
      operationId: HARBOR_OPERATION,
      title: `APP-06 native conference ${Date.now()}`,
      idempotencyKey: idempotencyKey('app06-series'),
    },
  });
  assert.equal(series.response.status, 201);
  assert.ok(series.data?.seriesId);
  const startsAt = new Date(Date.now() + 86_400_000).toISOString();
  const endsAt = new Date(Date.now() + 87_600_000).toISOString();
  const slot = await teacher.client.POST(
    '/api/v1/conference-series/{seriesId}/slots',
    {
      headers: teacherHeaders,
      params: { path: { seriesId: series.data.seriesId } },
      body: {
        calendarId: HARBOR_CALENDAR,
        title: 'Synthetic APP-06 conference slot',
        startsAt,
        endsAt,
        capacity: 1,
        idempotencyKey: idempotencyKey('app06-slot'),
      },
    },
  );
  assert.equal(slot.response.status, 201);
  const publish = await teacher.client.POST(
    '/api/v1/conference-series/{seriesId}/publication',
    {
      headers: teacherHeaders,
      params: { path: { seriesId: series.data.seriesId } },
    },
  );
  assert.equal(publish.response.status, 200);
  const conferenceRead = await teacher.client.GET('/api/v1/conference-series', {
    headers: teacherHeaders,
    params: { query: { operationId: HARBOR_OPERATION, limit: 20 } },
  });
  assert.equal(conferenceRead.response.status, 200);
  assert.ok(
    conferenceRead.data?.items.some((item) => item.id === series.data.seriesId),
  );
  output.push(`conference ${series.data.seriesId} published and read back`);

  const deniedBooking = await guardian.client.POST(
    '/api/v1/conference-bookings',
    {
      headers: headers(guardian.session),
      body: {
        slotId: slot.data?.slotId,
        learnerId: ADA,
        idempotencyKey: idempotencyKey('app06-booking'),
      },
    },
  );
  assert.ok([403, 409, 422].includes(deniedBooking.response.status));
  output.push(
    `guardian booking failed closed without enrollment (${deniedBooking.response.status})`,
  );

  const partner = await persona('partner-operator');
  const foreignRegistrarRead = await partner.client.GET(
    '/api/v1/academic-students',
    {
      headers: {
        'x-becomuna-organization': partner.session.workspace.organizationId,
        'x-becomuna-operation': HARBOR_OPERATION,
      },
      params: { query: { operationId: HARBOR_OPERATION, limit: 20 } },
    },
  );
  assert.ok([403, 404].includes(foreignRegistrarRead.response.status));
  output.push(
    `foreign operation academic read denied (${foreignRegistrarRead.response.status})`,
  );

  const revoked = await platform.client.POST(
    '/api/v1/guardian-authorities/{authorityId}/revocation',
    {
      headers: { 'x-becomuna-organization': HARBOR_ORGANIZATION },
      params: { path: { authorityId } },
    },
  );
  assert.equal(revoked.response.status, 200);
  const freshGuardian = await persona('guardian');
  const afterRevoke = await freshGuardian.client.GET('/api/v1/dependents', {
    headers: { 'x-becomuna-organization': HARBOR_ORGANIZATION },
    params: { query: { limit: 20 } },
  });
  assert.equal(afterRevoke.response.status, 200);
  assert.equal(
    afterRevoke.data?.items.some((item) => item.personId === ADA),
    false,
  );
  const persistedAuthority = await db.query(
    `SELECT revoked_at IS NOT NULL AS revoked FROM guardian_authorities WHERE id=$1`,
    [authorityId],
  );
  assert.equal(persistedAuthority.rowCount, 1);
  assert.equal(persistedAuthority.rows[0].revoked, true);
  output.push(
    'guardian revocation persisted and fresh dependent access removed',
  );

  process.stdout.write(`${output.join('\n')}\n`);
} finally {
  for (const item of opened.reverse()) {
    try {
      await item.logout();
    } catch {
      // Continue closing other independent sessions.
    }
  }
  await db.end();
}
