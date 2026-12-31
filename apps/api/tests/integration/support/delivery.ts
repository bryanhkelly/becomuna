import { randomUUID } from 'node:crypto';
import {
  approveRoomSupervisor,
  contextHeaders,
  expectOk,
  giveSiteAddress,
  grantAndAcceptRoles,
  openClass,
} from './builders.js';
import type { DisposableApi } from './disposable-api.js';

const HOUR = 3_600_000;
const at = (offset: number) => new Date(Date.now() + offset).toISOString();

/** Who does what, by the subject they sign in with. */
export type DeliveryPeople = {
  /** An administrator, who is also a room supervisor. */
  office: { subject: string; personId: string };
  /** Becomes a second administrator and registrar: nobody approves themself. */
  secondOffice: { subject: string; personId: string };
  teacher: { subject: string; personId: string };
  guardian: { subject: string; personId: string };
  learnerId: string;
};

/**
 * Readies a site to teach in person, as its office would: people hold the
 * roles the product gives them, the room supervisors are approved, the learner
 * is in the classes and their guardian says who may collect them.
 */
export async function prepareDelivery(
  api: DisposableApi,
  input: {
    organizationId: string;
    operationId: string;
    siteId: string;
    deploymentId: string;
    people: DeliveryPeople;
  },
) {
  const { client } = api;
  const { organizationId, operationId, siteId, deploymentId, people } = input;
  const headers = contextHeaders(organizationId, operationId);
  const as = async (person: { subject: string }) => {
    await api.signIn(person.subject);
    api.selectOrganization(undefined);
  };
  const operationRole = (
    roleCode: 'teacher' | 'room_facilitator' | 'registrar',
  ) => ({
    assignmentId: randomUUID(),
    roleCode,
    scopeKind: 'operation' as const,
    scopeId: operationId,
  });
  const grant = (
    person: { subject: string; personId: string },
    grants: Parameters<typeof grantAndAcceptRoles>[1]['grants'],
  ) =>
    grantAndAcceptRoles(api, {
      organizationId,
      operationId,
      grantor: people.office.subject,
      grantee: person.subject,
      personId: person.personId,
      grants,
    });
  await grant(people.teacher, [
    operationRole('teacher'),
    operationRole('room_facilitator'),
  ]);
  await grant(people.secondOffice, [
    {
      assignmentId: randomUUID(),
      roleCode: 'organization_administrator',
      scopeKind: 'organization',
      scopeId: organizationId,
    },
    operationRole('registrar'),
  ]);

  await as(people.office);
  expectOk(
    'room role',
    await client.POST(
      '/api/v1/organizations/{organizationId}/role-assignments',
      {
        headers,
        params: { path: { organizationId } },
        body: {
          ...operationRole('room_facilitator'),
          personId: people.office.personId,
        },
      },
    ),
  );
  await giveSiteAddress(api, { organizationId, siteId });
  const room = async (name: string, capacity: number) => {
    const id = randomUUID();
    expectOk(
      'room',
      await client.POST('/api/v1/organizations/{organizationId}/spaces', {
        headers,
        params: { path: { organizationId } },
        body: { id, siteId, name, kind: 'classroom', capacity },
      }),
    );
    return id;
  };
  const spaceId = await room('Facilitated room', 2);
  const fullSpaceId = await room('Zero-capacity room', 0);

  const enter = async (
    title: string,
    key: string,
    deliveryMode?: 'facilitated',
  ) => {
    const { classId } = await openClass(api, {
      deploymentId,
      title,
      key,
      ...(deliveryMode ? { deliveryMode } : {}),
    });
    const { classEnrollmentId } = expectOk(
      'class enrollment',
      await client.POST('/api/v1/class-enrollments', {
        headers,
        body: {
          personId: people.learnerId,
          classId,
          creditMode: 'noncredit',
          idempotencyKey: `${key}-learner`,
        },
      }),
    );
    return { classId, classEnrollmentId };
  };
  const lab = await enter('Facilitated lab', 'delivery-lab', 'facilitated');
  const conflict = await enter(
    'Conflict lab',
    'delivery-conflict',
    'facilitated',
  );
  const selfPaced = await enter('Self-paced lab', 'delivery-self-paced');

  const place = async (personId: string, role: 'teacher' | 'facilitator') => {
    const assignmentId = randomUUID();
    expectOk(
      'staff placement',
      await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments',
        {
          headers,
          params: { path: { organizationId, operationId } },
          body: { assignmentId, personId, role, validFrom: at(-24 * HOUR) },
        },
      ),
    );
    return assignmentId;
  };
  const teacherPlacementId = await place(people.teacher.personId, 'teacher');
  const officePlacementId = await place(people.office.personId, 'facilitator');
  for (const { classId } of [lab, conflict]) {
    expectOk(
      'class staff',
      await client.POST('/api/v1/classes/{classId}/staff-assignments', {
        headers,
        params: { path: { classId } },
        body: {
          assignmentId: randomUUID(),
          personId: people.teacher.personId,
          role: 'teacher',
          validFrom: at(-24 * HOUR),
        },
      }),
    );
  }
  await approveRoomSupervisor(api, {
    organizationId,
    operationId,
    personId: people.teacher.personId,
    placementId: teacherPlacementId,
  });
  await as(people.secondOffice);
  await approveRoomSupervisor(api, {
    organizationId,
    operationId,
    personId: people.office.personId,
    placementId: officePlacementId,
  });

  await as(people.office);
  expectOk(
    'device policy',
    await client.PUT('/api/v1/sites/{siteId}/device-policy', {
      headers,
      params: { path: { siteId } },
      body: {
        policyId: randomUUID(),
        expectedRevision: 0,
        sharedDeviceRequired: true,
        managedAssessmentsRequired: true,
        idleTimeoutMinutes: 10,
        allowedCategories: ['tablet'],
      },
    }),
  );
  return {
    spaceId,
    fullSpaceId,
    lab,
    conflict,
    selfPaced,
    teacherPlacementId,
    officePlacementId,
  };
}

/**
 * The guardian may collect the learner, and names another adult under a second
 * custody record of their own, so that either record can end by itself.
 */
export async function authorizePickup(
  api: DisposableApi,
  input: {
    organizationId: string;
    operationId: string;
    people: Pick<DeliveryPeople, 'office' | 'guardian' | 'learnerId'>;
  },
) {
  const { client } = api;
  const { organizationId, people } = input;
  const headers = contextHeaders(organizationId, input.operationId);
  const establish = async () => {
    await api.signIn(people.office.subject);
    const authorityId = randomUUID();
    expectOk(
      'guardian authority',
      await client.POST(
        '/api/v1/organizations/{organizationId}/guardian-authorities',
        {
          headers,
          params: { path: { organizationId } },
          body: {
            authorityId,
            guardianId: people.guardian.personId,
            dependentId: people.learnerId,
            scope: { custody: true },
          },
        },
      ),
    );
    await api.signIn(people.guardian.subject);
    api.selectOrganization(undefined);
    return authorityId;
  };
  await establish();
  const own = expectOk(
    'collector',
    await client.POST('/api/v1/me/pickup-collectors', {
      body: {
        learnerId: people.learnerId,
        self: true,
        idempotencyKey: randomUUID(),
      },
    }),
  );
  const secondAuthorityId = await establish();
  const named = expectOk(
    'second collector',
    await client.POST('/api/v1/me/pickup-collectors', {
      body: {
        learnerId: people.learnerId,
        self: false,
        givenName: 'Pat',
        familyName: 'Neighbor',
        relationship: 'Neighbor',
        idempotencyKey: randomUUID(),
      },
    }),
  );
  return {
    authorizationId: own.authorizationId,
    namedAuthorizationId: named.authorizationId,
    namedAuthorityId: secondAuthorityId,
  };
}
