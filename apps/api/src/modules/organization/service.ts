import { awardTimeZones } from '../../foundation/award-time-zones.js';
import type { Database, Sql } from '../../foundation/database.js';
import {
  type RequestSelection,
  requireOperationWorkspace,
  withAttributedPrincipal,
  withCommandAttributionBoundary,
  withOrganizationCommand,
  withSessionSql,
  withWorkspacePrincipal,
} from '../../foundation/context.js';
import {
  ApiError,
  requireMutationResult,
  requireVisibleResult as one,
} from '../../foundation/errors.js';
import { newId, type IdentityVerifier } from '../../foundation/identity.js';
import {
  createInvitationCode,
  digestInvitationCode,
} from '../../foundation/native-access.js';
import {
  assertOrganization,
  instant,
  isTimeZone,
  pageInput,
  pageOf,
} from '../../foundation/http.js';
import * as repository from './repository.js';
import type { ChallengeDelivery } from '../../foundation/email-delivery.js';

/** How an emailed invitation says when its code ends: the reader may be in any
 * time zone, so the zone is named. */
const codeExpiry = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'UTC',
});

export type InvitationDelivery = {
  delivery: ChallengeDelivery;
  origin: string;
};

async function readStructure(sql: Sql, organizationId: string) {
  const row = one(
    (await repository.organizationStructure(sql, organizationId)).rows,
  );
  return {
    organizationId,
    multipleSites: row.multiple_sites,
    multipleOperations: row.multiple_operations,
    siteCount: row.site_count,
    operationCount: row.operation_count,
    onlySiteId: row.only_site_id,
    onlyOperationId: row.only_operation_id,
    answeredAt: row.answered_at ? instant(row.answered_at) : null,
  };
}

function validateOrganizationEventTimes(
  start: string,
  end: string,
  options: { previousStart?: string } = {},
) {
  const from = Date.parse(start);
  const until = Date.parse(end);
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(until) ||
    until <= from ||
    until - from > 31 * 24 * 60 * 60 * 1000
  ) {
    throw new ApiError(
      400,
      'invalid_request',
      'Choose an end after the start, within 31 days.',
      { fields: { end: ['Choose an end after the start.'] } },
    );
  }
  const moved =
    options.previousStart === undefined ||
    Date.parse(options.previousStart) !== from;
  if (moved && from <= Date.now()) {
    throw new ApiError(
      400,
      'invalid_request',
      'Choose a start that is still ahead.',
      { fields: { start: ['Choose a start that is still ahead.'] } },
    );
  }
}

type PersonRecordItem = Record<string, unknown>;

const personRecordInstants = new Set([
  'createdAt',
  'validFrom',
  'validTo',
  'revokedAt',
  'startsAt',
  'endsAt',
  'classStartsAt',
  'classEndsAt',
]);

/** Normalize jsonb timestamps to the canonical ISO instant format. */
function personRecordItems(items: PersonRecordItem[] | null | undefined) {
  return (items ?? []).map((item) =>
    Object.fromEntries(
      Object.entries(item).map(([key, value]) => [
        key,
        personRecordInstants.has(key) ? instant(value) : (value ?? null),
      ]),
    ),
  );
}

const detailInstants = new Set([
  ...personRecordInstants,
  'occurredAt',
  'submittedAt',
  'issuedAt',
  'expiresAt',
  'verifiedAt',
]);

/** Normalize the jsonb timestamps of one person-details section. */
function detailItems(items: PersonRecordItem[] | null | undefined) {
  return (items ?? []).map((item) =>
    Object.fromEntries(
      Object.entries(item).map(([key, value]) => [
        key,
        detailInstants.has(key) ? instant(value) : (value ?? null),
      ]),
    ),
  );
}

type PersonActivity = {
  occurredAt: string;
  kind: string;
  recordId: string;
  summary: string;
};

function readable(code: unknown) {
  return (typeof code === 'string' ? code : '').replaceAll('_', ' ');
}

/**
 * The person's lifecycle history, derived only from the persisted timestamps of
 * the records this read already returns. Newest first.
 */
function personActivity(record: {
  personCreatedAt: string | null;
  accountDisabledAt: string | null;
  accountId: string | null;
  personId: string;
  roles: PersonRecordItem[];
  guardians: PersonRecordItem[];
  dependents: PersonRecordItem[];
  operationStaff: PersonRecordItem[];
  classStaff: PersonRecordItem[];
  programEnrollments: PersonRecordItem[];
  classEnrollments: PersonRecordItem[];
}): PersonActivity[] {
  const events: PersonActivity[] = [];
  const add = (
    occurredAt: unknown,
    kind: string,
    recordId: unknown,
    summary: string,
  ) => {
    if (typeof occurredAt === 'string' && typeof recordId === 'string')
      events.push({ occurredAt, kind, recordId, summary });
  };
  const now = Date.now();
  const past = (value: unknown) =>
    typeof value === 'string' && Date.parse(value) <= now ? value : null;
  add(
    record.personCreatedAt,
    'person_created',
    record.personId,
    'Person record created',
  );
  if (record.accountId)
    add(
      record.accountDisabledAt,
      'account_disabled',
      record.accountId,
      'Account disabled',
    );
  for (const role of record.roles) {
    const name = readable(role['roleCode']);
    add(
      role['createdAt'],
      'role_assigned',
      role['assignmentId'],
      `Assigned ${name} role`,
    );
    if (role['validFrom'] && role['validFrom'] !== role['createdAt'])
      add(
        past(role['validFrom']),
        'role_accepted',
        role['assignmentId'],
        `${name} role became effective`,
      );
    add(
      role['revokedAt'],
      'role_revoked',
      role['assignmentId'],
      `${name} role revoked`,
    );
  }
  for (const authority of record.guardians) {
    const name = `${String(authority['givenName'])} ${String(authority['familyName'])}`;
    add(
      authority['validFrom'],
      'guardian_established',
      authority['authorityId'],
      `Guardian authority established for ${name}`,
    );
    add(
      authority['revokedAt'],
      'guardian_revoked',
      authority['authorityId'],
      `Guardian authority revoked for ${name}`,
    );
  }
  for (const authority of record.dependents) {
    const name = `${String(authority['givenName'])} ${String(authority['familyName'])}`;
    add(
      authority['validFrom'],
      'dependent_established',
      authority['authorityId'],
      `Became guardian of ${name}`,
    );
    add(
      authority['revokedAt'],
      'dependent_revoked',
      authority['authorityId'],
      `Guardian authority for ${name} revoked`,
    );
  }
  for (const staff of record.operationStaff) {
    add(
      staff['validFrom'],
      'operation_placed',
      staff['assignmentId'],
      `Placed as ${readable(staff['role'])} in ${String(staff['operationName'])}`,
    );
    add(
      past(staff['validTo']),
      'operation_placement_ended',
      staff['assignmentId'],
      `Placement in ${String(staff['operationName'])} ended`,
    );
  }
  for (const staff of record.classStaff) {
    add(
      staff['validFrom'],
      'class_staffed',
      staff['assignmentId'],
      `Assigned as ${readable(staff['role'])} for ${String(staff['classTitle'])}`,
    );
    add(
      past(staff['validTo']),
      'class_staffing_ended',
      staff['assignmentId'],
      `Stopped teaching ${String(staff['classTitle'])}`,
    );
  }
  for (const enrollment of record.programEnrollments) {
    add(
      enrollment['createdAt'],
      'program_enrolled',
      enrollment['enrollmentId'],
      `Enrolled in ${String(enrollment['deploymentName'])}`,
    );
  }
  for (const placement of record.classEnrollments) {
    add(
      placement['createdAt'],
      'class_enrolled',
      placement['classEnrollmentId'],
      `Placed in ${String(placement['classTitle'])}`,
    );
  }
  return events.sort((a, b) =>
    a.occurredAt === b.occurredAt
      ? a.recordId.localeCompare(b.recordId)
      : b.occurredAt.localeCompare(a.occurredAt),
  );
}

export function createOrganizationService(
  database: Database,
  verifier: IdentityVerifier | undefined,
  invitationDelivery?: InvitationDelivery,
) {
  return {
    async createOrganization(
      credential: string,
      header: string | undefined,
      body: { id: string; name: string; legalName?: string | null },
    ) {
      assertOrganization(header, body.id);
      // Establishing an organization precedes any workspace selection.
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const created = await repository.establishOrganization(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId: body.id,
            name: body.name,
            legalName: body.legalName ?? null,
          });
          const row = one(created.rows);
          return {
            id: row.id,
            name: row.name,
            legalName: row.legal_name,
            status: row.status,
            entityRefId: row.entity_ref_id,
          };
        },
      );
    },

    /** Any signed-in person creates a site in a new organization they
     * administer; it needs no existing authority. */
    async createOwnSite(
      credential: string,
      body: {
        organizationId: string;
        operationId: string;
        siteId: string;
        siteName: string;
        organizationName?: string | null;
        timezone: string;
        siteKind: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const row = one(
            (
              await repository.establishOwnSite(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                organizationId: body.organizationId,
                operationId: body.operationId,
                siteId: body.siteId,
                siteName: body.siteName,
                organizationName: body.organizationName ?? null,
                timezone: body.timezone,
                siteKind: body.siteKind,
              })
            ).rows,
          );
          return {
            organizationId: row.organization_id,
            operationId: row.operation_id,
            siteId: row.site_id,
            siteName: row.site_name,
            organizationName: row.organization_name,
          };
        },
      );
    },

    listOrganizations(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listOrganizations(
            sql,
            paging.fetchLimit,
            paging.after,
          );
          const page = pageOf(rows.rows, paging.limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              name: row.name,
              status: row.status,
              entityRefId: row.entity_ref_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    getOrganization(
      credential: string,
      organizationId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.getOrganization(sql, organizationId);
          const row = one(rows.rows);
          return {
            id: row.id,
            name: row.name,
            legalName: row.legal_name,
            status: row.status,
            entityRefId: row.entity_ref_id,
          };
        },
      );
    },

    getOrganizationSettings(
      credential: string,
      organizationId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.getOrganizationSettings(
            sql,
            organizationId,
          );
          const row = one(rows.rows);
          return {
            email: row.contact_email ?? '',
            timezone: row.settings_timezone,
          };
        },
      );
    },

    updateOrganizationSettings(
      credential: string,
      organizationId: string,
      header: string | undefined,
      body: { id: string; email: string; timezone: string },
    ) {
      assertOrganization(header, organizationId);
      const email = body.email.trim().toLowerCase();
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        !isTimeZone(body.timezone)
      ) {
        throw new ApiError(
          422,
          'invalid_request',
          'Enter an organization contact email and a supported time zone.',
          {
            fields: {
              email: ['Enter an email address like office@example.org.'],
              timezone: ['Choose a time zone from the list.'],
            },
          },
        );
      }
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const rows = await repository.updateOrganizationSettings(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            eventId: body.id,
            email,
            timezone: body.timezone,
          });
          const row = one(rows.rows);
          return {
            email: row.contact_email ?? '',
            timezone: row.settings_timezone,
          };
        },
      );
    },

    async createOperation(
      credential: string,
      organizationId: string,
      header: string | undefined,
      body: { id: string; name: string; kind: string },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const created = await repository.establishOperation(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            operationId: body.id,
            organizationId,
            name: body.name,
            kind: body.kind,
          });
          const row = one(created.rows);
          return {
            id: row.id,
            organizationId: row.organization_id,
            name: row.name,
            kind: row.kind,
            status: row.status,
            entityRefId: row.entity_ref_id,
          };
        },
      );
    },

    listOperations(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: { limit?: number; cursor?: string },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listOperations(
            sql,
            organizationId,
            paging.fetchLimit,
            paging.after,
          );
          const page = pageOf(rows.rows, paging.limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              organizationId: row.organization_id,
              name: row.name,
              kind: row.kind,
              status: row.status,
              entityRefId: row.entity_ref_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    async createSite(
      credential: string,
      organizationId: string,
      header: string | undefined,
      body: {
        id: string;
        operationId: string;
        name: string;
        kind: string;
        timezone: string;
      },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const created = await repository.establishSite(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            siteId: body.id,
            organizationId,
            operationId: body.operationId,
            name: body.name,
            kind: body.kind,
            timezone: body.timezone,
          });
          const row = one(created.rows);
          return {
            id: row.id,
            organizationId: row.organization_id,
            operationId: row.operation_id,
            name: row.name,
            kind: row.kind,
            timezone: row.timezone,
            status: row.status,
            entityRefId: row.entity_ref_id,
          };
        },
      );
    },

    getSite(
      credential: string,
      organizationId: string,
      siteId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const row = one(
            (await repository.getSite(sql, organizationId, siteId)).rows,
          );
          return {
            id: row.id,
            organizationId: row.organization_id,
            operationId: row.operation_id,
            name: row.name,
            kind: row.kind,
            timezone: row.timezone,
            status: row.status,
            entityRefId: row.entity_ref_id,
            revision: row.revision,
          };
        },
      );
    },

    getSiteProfile(
      credential: string,
      organizationId: string,
      siteId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) =>
          one(
            (await repository.getSiteProfile(sql, organizationId, siteId)).rows,
          ).profile,
        organizationId,
      );
    },

    updateSiteProfile(
      credential: string,
      organizationId: string,
      siteId: string,
      header: string | undefined,
      body: repository.ProfileChange,
    ) {
      assertOrganization(header, organizationId);
      if (
        body.expected.siteId !== siteId ||
        body.expected.organizationId !== organizationId
      )
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) =>
          one(
            (
              await repository.updateSiteProfile(
                sql,
                principal.sessionId,
                principal.digest,
                organizationId,
                siteId,
                body,
              )
            ).rows,
          ).profile,
        organizationId,
      );
    },

    updateSiteSetupDetails(
      credential: string,
      organizationId: string,
      siteId: string,
      header: string | undefined,
      body: repository.SetupDetailsChange,
    ) {
      assertOrganization(header, organizationId);
      if (
        body.expected.siteId !== siteId ||
        body.expected.organizationId !== organizationId
      )
        throw new ApiError(404, 'not_found', 'The resource was not found.');
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) =>
          one(
            (
              await repository.updateSiteSetupDetails(
                sql,
                principal.sessionId,
                principal.digest,
                organizationId,
                siteId,
                body,
              )
            ).rows,
          ).profile,
        organizationId,
      );
    },

    listSiteComplianceDocuments(
      credential: string,
      organizationId: string,
      siteId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) =>
          one(
            (
              await repository.listSiteComplianceDocuments(
                sql,
                organizationId,
                siteId,
              )
            ).rows,
          ).register,
        organizationId,
      );
    },

    recordSiteComplianceDocument(
      credential: string,
      organizationId: string,
      siteId: string,
      documentId: string,
      header: string | undefined,
      body: repository.ComplianceDocumentChange,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) =>
          one(
            (
              await repository.recordSiteComplianceDocument(
                sql,
                principal.sessionId,
                principal.digest,
                organizationId,
                siteId,
                documentId,
                body,
              )
            ).rows,
          ).document,
        organizationId,
      );
    },

    archiveSiteComplianceDocument(
      credential: string,
      organizationId: string,
      siteId: string,
      documentId: string,
      header: string | undefined,
      expectedRevision: number,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await repository.archiveSiteComplianceDocument(
            sql,
            principal.sessionId,
            principal.digest,
            organizationId,
            siteId,
            documentId,
            expectedRevision,
          );
          return { archived: true as const };
        },
        organizationId,
      );
    },

    listPendingRoles(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const result = await repository.listPendingRoles(
            sql,
            principal.sessionId,
            principal.digest,
            paging.fetchLimit,
            paging.after,
          );
          const page = pageOf(
            result.rows,
            paging.limit,
            (row) => row.assignment_id,
          );
          return {
            items: page.items.map((row) => ({
              assignmentId: row.assignment_id,
              roleCode: row.role_code,
              roleName: row.role_name,
              organizationId: row.organization_id,
              organizationName: row.organization_name,
              scopeKind: row.scope_kind,
              scopeId: row.scope_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    transitionSite(
      credential: string,
      organizationId: string,
      siteId: string,
      header: string | undefined,
      body: {
        id: string;
        expectedRevision: number;
        action: 'close' | 'reopen';
      },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const row = one(
            (
              await repository.transitionSite(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                organizationId,
                siteId,
                eventId: body.id,
                expectedRevision: body.expectedRevision,
                action: body.action,
              })
            ).rows,
          );
          return {
            id: row.id,
            organizationId: row.organization_id,
            operationId: row.operation_id,
            name: row.name,
            kind: row.kind,
            timezone: row.timezone,
            status: row.status,
            entityRefId: row.entity_ref_id,
            revision: row.revision,
          };
        },
      );
    },

    claimFriendlySiteIdentity(
      credential: string,
      organizationId: string,
      siteId: string,
      body: { organizationSlug: string; siteSlug: string },
    ) {
      return withOrganizationCommand(
        database,
        credential,
        organizationId,
        false,
        async (sql, command) => {
          const row = one(
            (
              await repository.claimFriendlySiteIdentity(sql, {
                ...command,
                siteId,
                ...body,
              })
            ).rows,
          );
          return {
            organizationId: row.organization_id,
            siteId: row.site_id,
            organizationSlug: row.organization_slug,
            siteSlug: row.site_slug,
          };
        },
      );
    },

    resolveFriendlySiteIdentity(
      credential: string,
      organizationSlug: string,
      siteSlug: string,
      selection: RequestSelection,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const row = one(
            (
              await repository.resolveFriendlySiteIdentity(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                organizationSlug,
                siteSlug,
                organizationId: selection.organizationId ?? null,
                operationId: selection.operationId ?? null,
                siteId: selection.siteId ?? null,
              })
            ).rows,
          );
          return {
            organizationId: row.organization_id,
            siteId: row.site_id,
            organizationSlug: row.organization_slug,
            siteSlug: row.site_slug,
          };
        },
      );
    },

    listSites(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: { limit?: number; cursor?: string },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listSites(
            sql,
            organizationId,
            paging.fetchLimit,
            paging.after,
          );
          const page = pageOf(rows.rows, paging.limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              organizationId: row.organization_id,
              name: row.name,
              kind: row.kind,
              timezone: row.timezone,
              status: row.status,
              entityRefId: row.entity_ref_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    listSpaces(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: { limit?: number; cursor?: string },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listSpaces(
            sql,
            organizationId,
            paging.fetchLimit,
            paging.after,
          );
          const page = pageOf(rows.rows, paging.limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              siteId: row.site_id,
              name: row.name,
              kind: row.kind,
              status: row.status,
              capacity: row.capacity,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    async createSpace(
      credential: string,
      organizationId: string,
      header: string | undefined,
      body: {
        id: string;
        siteId: string;
        name: string;
        kind: string;
        capacity?: number | null;
      },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const created = await repository.establishSpace(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            spaceId: body.id,
            organizationId,
            siteId: body.siteId,
            name: body.name,
            kind: body.kind,
            capacity: body.capacity ?? null,
          });
          const row = one(created.rows);
          return {
            id: row.id,
            siteId: row.site_id,
            name: row.name,
            kind: row.kind,
            status: row.status,
            capacity: row.capacity,
          };
        },
      );
    },

    async retireSpace(
      credential: string,
      organizationId: string,
      spaceId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const retired = await repository.retireSpace(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            spaceId,
          });
          const row = one(retired.rows);
          return {
            id: row.id,
            siteId: row.site_id,
            name: row.name,
            kind: row.kind,
            status: row.status,
            capacity: row.capacity,
          };
        },
      );
    },

    async invite(
      credential: string,
      organizationId: string,
      header: string | undefined,
      body: {
        assignmentId: string;
        personId: string;
        accountId: string;
        grantId: string;
        contactId: string;
        givenName: string;
        familyName: string;
        email: string;
        roleCode: string;
        scopeKind: string;
        scopeId: string;
        emailInvitation?: boolean;
      },
    ) {
      assertOrganization(header, organizationId);
      const invitationCode = createInvitationCode();
      const invitationId = newId();
      const invitationExpiresAt = new Date(
        Date.now() + 7 * 24 * 60 * 60 * 1000,
      );
      const receipt = await withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          // One person, one identity: someone already in this organization under
          // this email gets the role on their existing record, not a new person.
          const existing = await repository.organizationPersonByEmail(
            sql,
            organizationId,
            body.email,
          );
          if (
            existing.rows.some(
              (row) => row.established && row.person_id !== body.personId,
            )
          ) {
            throw new ApiError(
              409,
              'person_exists',
              'A person with this email is already in this organization. Assign the role on their record instead.',
              { fields: { email: ['already belongs to a person here'] } },
            );
          }
          const created = await repository.inviteStaff(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            assignmentId: body.assignmentId,
            personId: body.personId,
            accountId: body.accountId,
            grantId: body.grantId,
            contactId: body.contactId,
            organizationId,
            givenName: body.givenName,
            familyName: body.familyName,
            email: body.email,
            roleCode: body.roleCode,
            scopeKind: body.scopeKind,
            scopeId: body.scopeId,
          });
          const row = one(created.rows);
          const issued = await repository.issueNativeInvitation(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            invitationId,
            assignmentId: row.assignment_id,
            organizationId,
            personId: row.person_id,
            email: row.email,
            tokenDigest: digestInvitationCode(invitationCode),
            expiresAt: invitationExpiresAt,
          });
          const invitation = one(issued.rows);
          return {
            invitationId: invitation.invitation_id,
            assignmentId: row.assignment_id,
            personId: row.person_id,
            accountId: row.account_id,
            organizationId: row.organization_id,
            roleCode: row.role_code,
            scopeKind: row.scope_kind,
            scopeId: row.scope_id,
            email: row.email,
            state: row.state,
            invitationCode,
            invitationExpiresAt: instant(invitation.expires_at),
          };
        },
      );
      // The digest and membership are committed before external delivery.
      // Provider acceptance does not mean delivered. Preserve the one-time
      // code in the response for manual delivery if the provider is down.
      let emailDelivery:
        'not_requested' | 'accepted' | 'unconfirmed' | 'unavailable' =
        'not_requested';
      if (body.emailInvitation) {
        emailDelivery = 'unavailable';
        if (invitationDelivery) {
          const { delivery, origin } = invitationDelivery;
          try {
            const result = await delivery.provider.send({
              from: delivery.from,
              to: receipt.email,
              deliveryId: receipt.invitationId,
              idempotencyKey: `staff-invitation:${receipt.invitationId}`,
              subject: 'Your invitation to Becomuna',
              text: [
                'You have been invited to join Becomuna.',
                `Go to ${origin}, choose Accept an invitation, and use your email address and this private code:`,
                receipt.invitationCode,
                `This code works until ${codeExpiry.format(invitationExpiresAt)} UTC.`,
                'If you were not expecting this invitation, you can ignore it.',
              ].join('\n\n'),
            });
            emailDelivery =
              result.state === 'accepted' ? 'accepted' : 'unconfirmed';
          } catch {
            emailDelivery = 'unconfirmed';
          }
          delivery.log?.info(
            { invitationId: receipt.invitationId, state: emailDelivery },
            'Invitation email submission outcome.',
          );
        }
      }
      return { ...receipt, emailDelivery };
    },

    listInvitations(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: { limit?: number; cursor?: string },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listStaffInvitations(
            sql,
            organizationId,
            paging.fetchLimit,
            paging.after,
          );
          const page = pageOf(
            rows.rows,
            paging.limit,
            (row) => row.invitation_id,
          );
          return {
            items: page.items.map((row) => ({
              invitationId: row.invitation_id,
              assignmentId: row.assignment_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              email: row.email,
              roleCode: row.role_code,
              scopeKind: row.scope_kind,
              scopeId: row.scope_id,
              state: row.state,
              createdAt: instant(row.created_at),
              expiresAt: instant(row.expires_at),
              acceptedAt: instant(row.accepted_at),
              withdrawnAt: instant(row.withdrawn_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    async withdrawInvitation(
      credential: string,
      organizationId: string,
      header: string | undefined,
      invitationId: string,
      body: { assignmentId: string },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const withdrawn = await repository.withdrawNativeInvitation(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            invitationId,
            assignmentId: body.assignmentId,
          });
          const row = one(withdrawn.rows);
          return {
            invitationId: row.invitation_id,
            assignmentId: row.assignment_id,
            state: row.state,
            withdrawnAt: instant(row.withdrawn_at),
          };
        },
      );
    },

    async bindIdentity(
      credential: string,
      organizationId: string,
      header: string | undefined,
      body: { id: string; personId: string; idToken: string },
    ) {
      if (!verifier) {
        throw new ApiError(
          503,
          'unavailable',
          'Identity verification is unavailable.',
        );
      }
      assertOrganization(header, organizationId);
      const identity = await verifier.verify(body.idToken);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const bound = await repository.bindIdentity(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            identityId: body.id,
            organizationId,
            personId: body.personId,
            issuer: identity.issuer,
            subject: identity.subject,
            verifiedEmail: identity.emailVerified
              ? (identity.email ?? null)
              : null,
          });
          const row = one(bound.rows);
          return {
            id: row.identity_id,
            personId: row.person_id,
            issuer: row.issuer,
            accountStatus: row.account_status,
          };
        },
      );
    },

    async acceptRole(credential: string, assignmentId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const accepted = await repository.acceptRole(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            assignmentId,
          });
          const row = one(accepted.rows);
          return {
            assignmentId: row.assignment_id,
            state: row.state,
            validFrom: instant(row.valid_from),
          };
        },
      );
    },

    async revokeRole(
      credential: string,
      assignmentId: string,
      header: string | undefined,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          if (header) {
            // The directory is keyset-paginated by assignment UUID. Check
            // subsequent pages rather than treating the first page as complete.
            const target = assignmentId.toLowerCase();
            let after: string | null = null;
            let found = false;
            for (;;) {
              const visible = await repository.listRoleAssignments(
                sql,
                header,
                100,
                after,
              );
              if (visible.rows.some((row) => row.assignment_id === target)) {
                found = true;
                break;
              }
              const last = visible.rows[visible.rows.length - 1];
              if (
                visible.rows.length < 100 ||
                !last ||
                last.assignment_id >= target
              ) {
                break;
              }
              after = last.assignment_id;
            }
            if (!found) {
              throw new ApiError(
                404,
                'not_found',
                'The resource was not found.',
              );
            }
          }
          const revoked = await repository.revokeRole(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            assignmentId,
          });
          const row = one(revoked.rows);
          return {
            assignmentId: row.assignment_id,
            state: row.state,
            revokedAt: instant(row.revoked_at),
          };
        },
      );
    },

    async assignRole(
      credential: string,
      organizationId: string,
      header: string | undefined,
      body: {
        assignmentId: string;
        personId: string;
        roleCode: string;
        scopeKind: string;
        scopeId: string;
      },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const assigned = await repository.assignRole(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            assignmentId: body.assignmentId,
            organizationId,
            personId: body.personId,
            roleCode: body.roleCode,
            scopeKind: body.scopeKind,
            scopeId: body.scopeId,
          });
          const row = one(assigned.rows);
          return {
            assignmentId: row.assignment_id,
            personId: row.person_id,
            roleCode: row.role_code,
            scopeKind: row.scope_kind,
            scopeId: row.scope_id,
            state: row.state,
            validFrom: instant(row.valid_from),
          };
        },
      );
    },

    listPeople(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: {
        limit?: number;
        cursor?: string;
        roleCode?: string;
        name?: string;
      },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listPeople(
            sql,
            organizationId,
            paging.fetchLimit,
            paging.after,
            query.roleCode ?? null,
            query.name ?? null,
          );
          const page = pageOf(
            rows.rows,
            paging.limit,
            (row) => row.assignment_id,
          );
          return {
            items: page.items.map((row) => ({
              assignmentId: row.assignment_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              roleCode: row.role_code,
              scopeKind: row.scope_kind,
              scopeId: row.scope_id,
              validFrom: instant(row.valid_from),
              validTo: instant(row.valid_to),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    personDirectory(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: {
        limit?: number;
        cursor?: string;
        roleCode?: string;
        name?: string;
        siteId?: string;
        state?: 'active' | 'pending' | 'former';
      },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.personDirectory(
            sql,
            organizationId,
            paging.fetchLimit,
            paging.after,
            {
              roleCode: query.roleCode ?? null,
              name: query.name ?? null,
              siteId: query.siteId ?? null,
              state: query.state ?? null,
            },
          );
          const page = pageOf(rows.rows, paging.limit, (row) => row.person_id);
          return {
            items: page.items.map((row) => ({
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              preferredName: row.preferred_name,
              roles: row.roles,
              enrollmentState: row.enrollment_state,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    guardianChoices(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: { limit?: number; cursor?: string },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.guardianChoices(
            sql,
            organizationId,
            paging.fetchLimit,
            paging.after,
          );
          const page = pageOf(rows.rows, paging.limit, (row) => row.person_id);
          return {
            items: page.items.map((row) => ({
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    peopleView(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: {
        limit?: number;
        cursor?: string;
        roleCode?: string;
        name?: string;
        siteId?: string;
        state?: 'active' | 'pending' | 'former';
        tagId?: string;
        listId?: string;
        favorites?: boolean;
      },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.peopleView(
            sql,
            organizationId,
            paging.fetchLimit,
            paging.after,
            {
              roleCode: query.roleCode ?? null,
              name: query.name ?? null,
              siteId: query.siteId ?? null,
              state: query.state ?? null,
              tagId: query.tagId ?? null,
              listId: query.listId ?? null,
              favorites: query.favorites ?? false,
            },
          );
          const page = pageOf(rows.rows, paging.limit, (row) => row.person_id);
          return {
            items: page.items.map((row) => ({
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              preferredName: row.preferred_name,
              roles: row.roles,
              enrollmentState: row.enrollment_state,
              tags: row.tags,
              favorite: row.favorite,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    peopleFacets(
      credential: string,
      organizationId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.peopleFacets(sql, organizationId);
          return {
            items: rows.rows.map((row) => ({
              facet: row.facet,
              key: row.key,
              count: Number(row.person_count),
            })),
          };
        },
      );
    },

    tagCatalog(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: { includeArchived?: boolean },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.tagCatalog(
            sql,
            organizationId,
            query.includeArchived ?? false,
          );
          return {
            items: rows.rows.map((row) => ({
              id: row.id,
              label: row.label,
              audience: row.audience,
              archivedAt: row.archived_at?.toISOString() ?? null,
              personCount: Number(row.person_count),
            })),
          };
        },
      );
    },

    updateTag(
      credential: string,
      organizationId: string,
      tagId: string,
      header: string | undefined,
      body: { label: string; audience: 'staff' | 'admin'; archived: boolean },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const updated = await repository.updateTag(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            tagId,
            ...body,
          });
          const row = one(updated.rows);
          return {
            id: row.id,
            label: row.label,
            audience: row.audience,
            archivedAt: row.archived_at?.toISOString() ?? null,
          };
        },
      );
    },

    setPersonTag(
      credential: string,
      organizationId: string,
      personId: string,
      tagId: string,
      header: string | undefined,
      tagged: boolean,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.setPersonTag(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            personId,
            tagId,
            tagged,
          });
          return { personId, tagId, tagged: one(result.rows).tagged };
        },
      );
    },

    setPersonFavorite(
      credential: string,
      organizationId: string,
      personId: string,
      header: string | undefined,
      favorite: boolean,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.setPersonFavorite(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            personId,
            favorite,
          });
          return { personId, favorite: one(result.rows).favorite };
        },
      );
    },

    personLists(
      credential: string,
      organizationId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.personLists(sql, organizationId);
          return {
            items: rows.rows.map((row) => ({
              id: row.id,
              name: row.name,
              createdAt: row.created_at.toISOString(),
              memberCount: Number(row.member_count),
            })),
          };
        },
      );
    },

    savePersonList(
      credential: string,
      organizationId: string,
      listId: string,
      header: string | undefined,
      body: { name: string },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.savePersonList(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            listId,
            name: body.name,
          });
          return { id: one(result.rows).id, name: body.name.trim() };
        },
      );
    },

    archivePersonList(
      credential: string,
      organizationId: string,
      listId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.archivePersonList(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            listId,
          });
          return { id: one(result.rows).id };
        },
      );
    },

    setPersonListMember(
      credential: string,
      organizationId: string,
      listId: string,
      personId: string,
      header: string | undefined,
      member: boolean,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.setPersonListMember(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            listId,
            personId,
            member,
          });
          return { listId, personId, member: one(result.rows).member };
        },
      );
    },

    listRoleAssignments(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: { limit?: number; cursor?: string },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listRoleAssignments(
            sql,
            organizationId,
            paging.fetchLimit,
            paging.after,
          );
          const page = pageOf(
            rows.rows,
            paging.limit,
            (row) => row.assignment_id,
          );
          return {
            items: page.items.map((row) => ({
              assignmentId: row.assignment_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              roleCode: row.role_code,
              scopeKind: row.scope_kind,
              scopeId: row.scope_id,
              state: row.state,
              validFrom: instant(row.valid_from),
              validTo: instant(row.valid_to),
              revokedAt: instant(row.revoked_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    async createNetwork(
      credential: string,
      organizationId: string,
      header: string | undefined,
      body: { id: string; name: string },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const created = await repository.establishNetwork(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            networkId: body.id,
            organizationId,
            name: body.name,
          });
          const row = one(created.rows);
          return {
            id: row.id,
            organizationId: row.organization_id,
            name: row.name,
            status: row.status,
            entityRefId: row.entity_ref_id,
          };
        },
      );
    },

    async proposeAffiliation(
      credential: string,
      header: string | undefined,
      body: {
        id: string;
        typeCode: string;
        sourceOrganizationId: string;
        targetKind: string;
        targetId: string;
      },
    ) {
      assertOrganization(header, body.sourceOrganizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const created = await repository.proposeAffiliation(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            relationshipId: body.id,
            typeCode: body.typeCode,
            sourceOrganizationId: body.sourceOrganizationId,
            targetKind: body.targetKind,
            targetId: body.targetId,
          });
          const row = one(created.rows);
          return affiliation(row);
        },
      );
    },

    async acceptAffiliation(credential: string, relationshipId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const accepted = await repository.acceptAffiliation(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            relationshipId,
          });
          const row = one(accepted.rows);
          return {
            id: row.id,
            state: row.state,
            acceptedBy: row.accepted_by,
            validFrom: instant(row.valid_from),
          };
        },
      );
    },

    async revokeAffiliation(credential: string, relationshipId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const revoked = await repository.revokeAffiliation(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            relationshipId,
          });
          const row = one(revoked.rows);
          return {
            id: row.id,
            state: row.state,
            validTo: instant(row.valid_to),
          };
        },
      );
    },

    listAffiliations(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: { limit?: number; cursor?: string },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listAffiliations(
            sql,
            organizationId,
            paging.fetchLimit,
            paging.after,
          );
          const page = pageOf(rows.rows, paging.limit, (row) => row.id);
          return {
            items: page.items.map((row) => affiliation(row)),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    async createTag(
      credential: string,
      organizationId: string,
      header: string | undefined,
      body: { id: string; label: string },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const created = await repository.establishTag(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            tagId: body.id,
            organizationId,
            label: body.label,
          });
          const row = one(created.rows);
          return {
            id: row.id,
            organizationId: row.organization_id,
            label: row.label,
          };
        },
      );
    },

    async assignTag(
      credential: string,
      organizationId: string,
      header: string | undefined,
      body: { id: string; tagId: string; kind: string; entityId: string },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const created = await repository.assignTag(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            entityTagId: body.id,
            organizationId,
            tagId: body.tagId,
            kind: body.kind,
            entityId: body.entityId,
          });
          const row = one(created.rows);
          return {
            id: row.id,
            tagId: row.tag_id,
            entityRefId: row.entity_ref_id,
            entityKind: row.entity_kind,
            entityId: row.entity_id,
          };
        },
      );
    },

    async removeTag(
      credential: string,
      organizationId: string,
      entityTagId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const removed = await repository.removeTag(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            entityTagId,
          });
          return { id: one(removed.rows).id };
        },
      );
    },

    /** Records of one kind, offered by name to the command that uses them. */
    listRecordChoices(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: {
        kind: string;
        relatedId?: string;
        search?: string;
        limit?: number;
        cursor?: string;
      },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listRecordChoices(sql, {
            organizationId,
            kind: query.kind,
            relatedId: query.relatedId ?? null,
            search: query.search ?? null,
            limit: paging.fetchLimit,
            after: paging.after,
          });
          const page = pageOf(rows.rows, paging.limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              label: row.label,
              detail: row.detail,
              state: row.state,
              relatedId: row.related_id,
              reference: row.reference,
              occursAt: row.occurs_at?.toISOString() ?? null,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    listRecords(
      credential: string,
      organizationId: string,
      header: string | undefined,
      query: { limit?: number; cursor?: string; tagId?: string },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listRecords(
            sql,
            organizationId,
            query.tagId ?? null,
            paging.fetchLimit,
            paging.after,
          );
          const page = pageOf(
            rows.rows,
            paging.limit,
            (row) => row.entity_ref_id,
          );
          return {
            items: page.items.map((row) => ({
              entityRefId: row.entity_ref_id,
              kind: row.kind,
              entityId: row.entity_id,
              name: row.name,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    async setChannelChoice(
      credential: string,
      body: { id: string; channel: string; purpose: string; state: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const saved = await repository.setChannelChoice(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            choiceId: body.id,
            channel: body.channel,
            purpose: body.purpose,
            state: body.state,
          });
          const row = one(saved.rows);
          return {
            id: row.id,
            channel: row.channel,
            purpose: row.purpose,
            state: row.state,
          };
        },
      );
    },

    listChannelChoices(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.listChannelChoices(
            sql,
            paging.fetchLimit,
            paging.after,
          );
          const page = pageOf(rows.rows, paging.limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              channel: row.channel,
              purpose: row.purpose,
              state: row.state,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    /** Why a person did or did not receive notification email. */
    personNotificationDeliveries(
      credential: string,
      organizationId: string,
      personId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = (
            await repository.organizationPersonNotificationDeliveries(
              sql,
              organizationId,
              personId,
            )
          ).rows;
          return {
            emailStatus: (rows[0]?.email_status ?? 'none') as
              'usable' | 'none' | 'blocked',
            items: rows.map((row) => ({
              deliveryId: row.delivery_id,
              createdAt: instant(row.created_at) ?? '',
              title: row.title,
              messageClass: row.message_class,
              state: row.state,
              attempts: row.attempts,
              lastReason: row.last_reason,
            })),
          };
        },
      );
    },

    person(
      credential: string,
      organizationId: string,
      personId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const row = one(
            (await repository.organizationPerson(sql, organizationId, personId))
              .rows,
          );
          const sections = {
            roles: personRecordItems(row.roles),
            guardians: personRecordItems(row.guardians),
            dependents: personRecordItems(row.dependents),
            operationStaff: personRecordItems(row.operation_staff),
            classStaff: personRecordItems(row.class_staff),
            programEnrollments: personRecordItems(row.program_enrollments),
            classEnrollments: personRecordItems(row.class_enrollments),
            academicRecords: personRecordItems(row.academic_records),
            operationProfiles: personRecordItems(row.operation_profiles),
          };
          const personCreatedAt = instant(row.person_created_at);
          const accountDisabledAt = instant(row.account_disabled_at);
          return {
            personId: row.person_id,
            organizationId,
            givenName: row.given_name,
            familyName: row.family_name,
            preferredName: row.preferred_name,
            status: row.person_status,
            createdAt: personCreatedAt,
            canManage: row.can_manage,
            email: row.email,
            account: row.account_id
              ? {
                  accountId: row.account_id,
                  status: row.account_status,
                  disabledAt: accountDisabledAt,
                }
              : null,
            ...sections,
            activity: personActivity({
              personId: row.person_id,
              personCreatedAt,
              accountId: row.account_id,
              accountDisabledAt,
              ...sections,
            }),
          };
        },
      );
    },

    personMatches(
      credential: string,
      organizationId: string,
      header: string | undefined,
      email: string,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.organizationPersonByEmail(
            sql,
            organizationId,
            email,
          );
          return {
            items: rows.rows.map((row) => ({
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              established: row.established,
            })),
          };
        },
      );
    },

    personSchedule(
      credential: string,
      organizationId: string,
      personId: string,
      header: string | undefined,
      range: { start: string; end: string },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.organizationPersonSchedule(
            sql,
            organizationId,
            personId,
            range.start,
            range.end,
          );
          return {
            items: rows.rows.map((row) => ({
              eventId: row.event_id,
              sourceKind: row.source_kind,
              sourceId: row.source_id,
              classId: row.class_id,
              title: row.title,
              state: row.event_state,
              operationId: row.operation_id,
              startsAt: instant(row.starts_at),
              endsAt: instant(row.ends_at),
              timezone: row.timezone,
            })),
          };
        },
      );
    },

    /** The record's deeper sections. A null section is one the actor may not read. */
    personDetails(
      credential: string,
      organizationId: string,
      personId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const row = one(
            (
              await repository.organizationPersonDetails(
                sql,
                organizationId,
                personId,
              )
            ).rows,
          );
          const section = (items: PersonRecordItem[] | null) =>
            items === null ? null : detailItems(items);
          const awards = section(row.credentials);
          const zones = await awardTimeZones(
            sql,
            (awards ?? []).map((item) => item['issuanceId'] as string),
          );
          return {
            adult: row.adult,
            teachingLoad: detailItems(row.teaching_load),
            classAge: detailItems(row.class_age),
            collectors: section(row.collectors),
            custodyHold: row.custody_hold,
            communication: row.communication,
            audit: section(row.audit),
            admissions: section(row.admissions),
            purchases: section(row.purchases),
            invoices: section(row.invoices),
            credentials:
              awards?.map((item) => ({
                ...item,
                timeZone: zones.get(item['issuanceId'] as string) ?? null,
              })) ?? null,
            qualifications: section(row.qualifications),
            canOffboard: row.can_offboard,
            canRecordQualifications: row.can_record_qualifications,
            canAddGuardian: row.can_add_guardian,
          };
        },
      );
    },

    async setRoleEnd(
      credential: string,
      organizationId: string,
      assignmentId: string,
      header: string | undefined,
      validTo: string | null,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const row = one(
            (
              await repository.setRoleAssignmentEnd(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                organizationId,
                assignmentId,
                validTo,
              })
            ).rows,
          );
          return {
            assignmentId: row.assignment_id,
            validTo: instant(row.valid_to),
          };
        },
      );
    },

    /** Ends staffing, placements and roles in the organization, with a reason. */
    async offboardPerson(
      credential: string,
      organizationId: string,
      personId: string,
      header: string | undefined,
      reason: string,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const row = one(
            (
              await repository.offboardOrganizationPerson(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                organizationId,
                personId,
                reason,
              })
            ).rows,
          );
          return {
            personId: row.person_id,
            organizationId,
            endedClassStaffing: row.ended_class_staffing,
            endedPlacements: row.ended_placements,
            revokedRoles: row.revoked_roles,
          };
        },
      );
    },

    async recordQualification(
      credential: string,
      organizationId: string,
      personId: string,
      qualificationId: string,
      header: string | undefined,
      body: {
        kind: string;
        title: string;
        issuer: string;
        identifier?: string | null;
        validFrom: string;
        validTo?: string | null;
        verified: boolean;
      },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const row = one(
            (
              await repository.recordProfessionalQualification(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                qualificationId,
                organizationId,
                personId,
                kind: body.kind,
                title: body.title,
                issuer: body.issuer,
                identifier: body.identifier ?? null,
                validFrom: body.validFrom,
                validTo: body.validTo ?? null,
                verified: body.verified,
              })
            ).rows,
          );
          return { qualificationId: row.qualification_id, state: row.state };
        },
      );
    },

    async decideQualification(
      credential: string,
      organizationId: string,
      qualificationId: string,
      header: string | undefined,
      body: { decision: 'verify' | 'revoke'; reason?: string | null },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const row = one(
            (
              await repository.decideProfessionalQualification(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                organizationId,
                qualificationId,
                decision: body.decision,
                reason: body.reason ?? null,
              })
            ).rows,
          );
          return { qualificationId: row.qualification_id, state: row.state };
        },
      );
    },

    expiringQualifications(
      credential: string,
      organizationId: string,
      header: string | undefined,
      withinDays: number,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.expiringQualifications(
            sql,
            organizationId,
            withinDays,
          );
          return {
            items: rows.rows.map((row) => ({
              qualificationId: row.qualification_id,
              personId: row.person_id,
              givenName: row.given_name,
              familyName: row.family_name,
              kind: row.kind,
              title: row.title,
              validTo: instant(row.valid_to),
              expired: row.expired,
            })),
          };
        },
      );
    },

    account(
      credential: string,
      organizationId: string,
      personId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const rows = await repository.organizationAccount(
            sql,
            organizationId,
            personId,
          );
          const row = one(rows.rows);
          return {
            personId: row.person_id,
            accountId: row.account_id,
            status: row.status,
          };
        },
      );
    },

    async suspendAccess(
      credential: string,
      organizationId: string,
      personId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const rows = await repository.suspendOrganizationAccess(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            personId,
          });
          const row = one(rows.rows);
          return {
            personId: row.person_id,
            organizationId: row.organization_id,
            access: row.access,
            accountStatus: row.account_status,
          };
        },
      );
    },

    /** Ends every session of a person the caller manages in this
     * organization. The person is notified; each session is audited. */
    async signOutPerson(
      credential: string,
      organizationId: string,
      personId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.signOutOrganizationPerson(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            personId,
          });
          const revoked = result.rows[0]?.revoked;
          if (typeof revoked !== 'number') {
            throw new ApiError(
              500,
              'internal_error',
              'The sign-out could not be confirmed.',
            );
          }
          return { personId, organizationId, revokedCount: revoked };
        },
      );
    },

    /** Account security events an administrator of this organization may
     * read: idle limit changes, administrator sign-outs and the security
     * events of people they manage here. Newest first. */
    async securityEvents(
      credential: string,
      organizationId: string,
      query: { limit?: number; cursor?: string },
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const rows = await repository.listOrganizationSecurityEvents(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            before: paging.after,
            limit: paging.fetchLimit,
          });
          const page = pageOf(rows.rows, paging.limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              action: row.action,
              occurredAt: row.occurred_at.toISOString(),
              actor: row.actor_person_id
                ? { personId: row.actor_person_id, name: row.actor_name ?? '' }
                : null,
              subject: row.subject_person_id
                ? {
                    personId: row.subject_person_id,
                    name: row.subject_name ?? '',
                  }
                : null,
              revokedCount: row.revoked_count,
              idleTimeoutMinutes: row.idle_timeout_minutes,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    async sessionPolicy(
      credential: string,
      organizationId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const row = (
            await repository.organizationSessionPolicy(sql, organizationId)
          ).rows[0];
          return {
            organizationId,
            idleTimeoutMinutes: row?.idle_timeout_minutes ?? null,
            updatedAt: row ? row.updated_at.toISOString() : null,
          };
        },
      );
    },

    async setSessionPolicy(
      credential: string,
      organizationId: string,
      idleTimeoutMinutes: number | null,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await repository.setOrganizationSessionPolicy(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            idleTimeoutMinutes,
          });
          const row = (
            await repository.organizationSessionPolicy(sql, organizationId)
          ).rows[0];
          if ((row?.idle_timeout_minutes ?? null) !== idleTimeoutMinutes) {
            throw new ApiError(
              500,
              'internal_error',
              'The idle limit could not be confirmed.',
            );
          }
          return {
            organizationId,
            idleTimeoutMinutes,
            updatedAt: row ? row.updated_at.toISOString() : null,
          };
        },
      );
    },

    async structure(
      credential: string,
      organizationId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => readStructure(sql, organizationId),
      );
    },

    async setStructure(
      credential: string,
      organizationId: string,
      answers: { multipleSites: boolean; multipleOperations: boolean },
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          await repository.setOrganizationStructure(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            ...answers,
          });
          return readStructure(sql, organizationId);
        },
      );
    },

    async restoreAccess(
      credential: string,
      organizationId: string,
      personId: string,
      header: string | undefined,
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const rows = await repository.restoreOrganizationAccess(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            personId,
          });
          const row = one(rows.rows);
          return {
            personId: row.person_id,
            organizationId: row.organization_id,
            access: row.access,
          };
        },
      );
    },

    async setGlobalAccountStatus(
      credential: string,
      personId: string,
      status: 'active' | 'disabled',
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const rows = await repository.setAccountStatus(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId: personId,
            personId,
            status,
          });
          const row = one(rows.rows);
          return {
            personId: row.person_id,
            accountId: row.account_id,
            status: row.status,
          };
        },
      );
    },

    async establishGuardian(
      credential: string,
      organizationId: string,
      header: string | undefined,
      body: {
        authorityId: string;
        guardianId: string;
        dependentId: string;
        scope: Record<string, unknown>;
      },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const rows = await repository.establishGuardianAuthority(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            authorityId: body.authorityId,
            organizationId,
            guardianId: body.guardianId,
            dependentId: body.dependentId,
            scope: body.scope,
          });
          const row = one(rows.rows);
          return {
            authorityId: row.authority_id,
            guardianId: row.guardian_id,
            dependentId: row.dependent_id,
            scope: row.scope,
          };
        },
      );
    },

    async upsertProfile(
      credential: string,
      organizationId: string,
      operationId: string,
      profileId: string,
      header: string | undefined,
      body: {
        personId: string;
        displayName: string;
        birthDate?: string;
        localIdentifier?: string;
      },
    ) {
      assertOrganization(header, organizationId);
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const rows = await repository.upsertPersonOperationProfile(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            profileId,
            organizationId,
            operationId,
            personId: body.personId,
            displayName: body.displayName,
            birthDate: body.birthDate ?? null,
            localIdentifier: body.localIdentifier ?? null,
          });
          const row = one(rows.rows);
          return {
            id: row.id,
            personId: row.person_id,
            operationId: row.operation_id,
            displayName: row.display_name,
            localIdentifier: row.local_identifier,
          };
        },
      );
    },

    async listProfiles(
      credential: string,
      organizationId: string,
      operationId: string,
      header: string | undefined,
      query: { limit?: number; cursor?: string },
    ) {
      assertOrganization(header, organizationId);
      const paging = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.listPersonOperationProfiles(
          sql,
          organizationId,
          operationId,
          paging.fetchLimit,
          paging.after,
        );
        const page = pageOf(rows.rows, paging.limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            personId: row.person_id,
            operationId: row.operation_id,
            displayName: row.display_name,
            birthDate: row.birth_date
              ? new Date(row.birth_date).toISOString().slice(0, 10)
              : null,
            localIdentifier: row.local_identifier,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
  };
}

function affiliation(row: repository.AffiliationRow) {
  return {
    id: row.id,
    typeCode: row.type_code,
    state: row.state,
    sourceKind: row.source_kind,
    sourceId: row.source_id,
    targetKind: row.target_kind,
    targetId: row.target_id,
    validFrom: instant(row.valid_from),
    validTo: instant(row.valid_to),
    acceptedBy: row.accepted_by,
  };
}
export type {
  ComplianceDocumentChange,
  ProfileChange,
  SetupDetailsChange,
} from './repository.js';

export interface OrganizationEventCommand {
  operationId: string;
  purpose: 'recruitment' | 'community' | 'organization';
  visibility: 'public' | 'members' | 'invited';
  title: string;
  description?: string | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
  siteId?: string | null;
  spaceId?: string | null;
  /** Who hosts the online meeting; the creating organizer when absent. */
  meetingHostId?: string | null;
  /** Publish it in the same step; a draft when absent. */
  publish?: boolean;
}

function meetingHost(row: repository.OrganizationEventMeetingHostRow) {
  return {
    personId: row.person_id,
    displayName: row.display_name,
    assigned: row.assigned,
  };
}

export interface OrganizationEventRevision {
  expectedRevision: number;
  title: string;
  description?: string | null;
  visibility: 'public' | 'members' | 'invited';
}

export interface OrganizationEventReschedule {
  expectedStart: string;
  expectedEnd: string;
  startsAt: string;
  endsAt: string;
  spaceId: string | null;
}

export function organizationEventRecord(row: repository.OrganizationEventRow) {
  return {
    id: row.event_id,
    calendarEventId: row.calendar_event_id,
    operationId: row.operation_id,
    organizationId: row.organization_id,
    calendarId: row.calendar_id,
    purpose: row.purpose,
    visibility: row.visibility,
    publicationState: row.publication_state,
    state: row.event_state,
    title: row.title,
    description: row.description,
    startsAt: instant(row.starts_at),
    endsAt: instant(row.ends_at),
    timezone: row.timezone,
    siteId: row.site_id,
    spaceId: row.space_id,
    organizerPersonId: row.organizer_person_id,
    revision: row.revision,
    createdAt: instant(row.created_at),
  };
}

function organizationEventInvitees(
  rows: repository.OrganizationEventInviteeRow[],
) {
  return {
    items: rows.map((row) => ({
      participantId: row.participant_id,
      personId: row.person_id,
      displayName: row.display_name,
      responseState: row.response_state,
      respondedAt: row.responded_at ? instant(row.responded_at) : null,
    })),
  };
}

export function createOrganizationEventService(database: Database) {
  /**
   * Publishes an event in the transaction that created it. Nothing happens to
   * one a repeated request finds published or cancelled already.
   */
  async function publishCreated(
    sql: Sql,
    principal: { sessionId: string; digest: string },
    eventId: string,
  ) {
    const current = organizationEventRecord(
      requireMutationResult(
        (await repository.getOrganizationEvent(sql, eventId)).rows,
      ),
    );
    if (current.publicationState !== 'draft' || current.state !== 'scheduled')
      return current;
    const result = await repository.publishOrganizationEvent(sql, {
      sessionId: principal.sessionId,
      digest: principal.digest,
      eventId,
      expectedRevision: current.revision,
    });
    return organizationEventRecord(requireMutationResult(result.rows));
  }

  return {
    inviteeCandidates(
      credential: string,
      query: { operationId: string; query: string; limit?: number },
    ) {
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, query.operationId);
          const rows = await repository.searchOrganizationEventInvitees(
            sql,
            query.operationId,
            query.query,
            query.limit ?? 10,
          );
          return {
            items: rows.rows.map((row) => ({
              personId: row.person_id,
              displayName: row.display_name,
            })),
          };
        },
      );
    },

    invitees(credential: string, eventId: string) {
      return withWorkspacePrincipal(database, credential, true, async (sql) => {
        one((await repository.getOrganizationEvent(sql, eventId)).rows);
        return organizationEventInvitees(
          (await repository.listOrganizationEventInvitees(sql, eventId)).rows,
        );
      });
    },

    registration(credential: string, eventId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const row = one(
            (await repository.getMyOrganizationEventRegistration(sql, eventId))
              .rows,
          );
          return {
            eventId: row.event_id,
            state: row.state,
            registeredAt: row.registered_at ? instant(row.registered_at) : null,
            canRegister: row.can_register,
          };
        },
      );
    },

    changeRegistration(
      credential: string,
      eventId: string,
      action: 'register' | 'cancel',
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const row = one(
            (
              await repository.changeMyOrganizationEventRegistration(
                sql,
                action,
                {
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                  eventId,
                },
              )
            ).rows,
          );
          return {
            eventId: row.event_id,
            state: row.state,
            registeredAt: row.registered_at ? instant(row.registered_at) : null,
            canRegister: row.can_register,
          };
        },
      );
    },

    registrations(credential: string, eventId: string) {
      return withWorkspacePrincipal(database, credential, true, async (sql) => {
        one((await repository.getOrganizationEvent(sql, eventId)).rows);
        return organizationEventInvitees(
          (await repository.listOrganizationEventRegistrations(sql, eventId))
            .rows,
        );
      });
    },

    changeInvitee(
      credential: string,
      eventId: string,
      personId: string,
      action: 'invite' | 'remove',
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) =>
          organizationEventInvitees(
            (
              await repository.changeOrganizationEventInvitee(sql, action, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                eventId,
                personId,
              })
            ).rows,
          ),
      );
    },

    rooms(
      credential: string,
      query: {
        operationId: string;
        startsAt: string;
        endsAt: string;
        eventId?: string;
      },
    ) {
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, query.operationId);
          const rows = await repository.listOrganizationEventRooms(sql, {
            operationId: query.operationId,
            startsAt: query.startsAt,
            endsAt: query.endsAt,
            eventId: query.eventId ?? null,
          });
          return {
            items: rows.rows.map((row) => ({
              spaceId: row.space_id,
              name: row.space_name,
              kind: row.space_kind,
              capacity: row.capacity,
              siteId: row.site_id,
              siteName: row.site_name,
              available: row.available,
            })),
          };
        },
      );
    },
    list(
      credential: string,
      query: { operationId: string; limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperationWorkspace(principal, query.operationId);
          const rows = await repository.listOrganizationEvents(
            sql,
            query.operationId,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.event_id);
          return {
            items: page.items.map(organizationEventRecord),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    get(credential: string, eventId: string) {
      return withWorkspacePrincipal(database, credential, true, async (sql) =>
        organizationEventRecord(
          one((await repository.getOrganizationEvent(sql, eventId)).rows),
        ),
      );
    },

    create(
      credential: string,
      eventId: string,
      body: OrganizationEventCommand,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperationWorkspace(principal, body.operationId);
          validateOrganizationEventTimes(body.startsAt, body.endsAt);
          const result = await repository.createOrganizationEvent(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            operationId: body.operationId,
            eventId,
            purpose: body.purpose,
            visibility: body.visibility,
            title: body.title,
            description: body.description ?? null,
            startsAt: body.startsAt,
            endsAt: body.endsAt,
            timezone: body.timezone,
            siteId: body.siteId ?? null,
            spaceId: body.spaceId ?? null,
          });
          const record = organizationEventRecord(
            requireMutationResult(result.rows),
          );
          if (body.meetingHostId) {
            requireMutationResult(
              (
                await repository.setOrganizationEventMeetingHost(
                  sql,
                  principal,
                  eventId,
                  body.meetingHostId,
                )
              ).rows,
            );
          }
          return body.publish
            ? publishCreated(sql, principal, eventId)
            : record;
        },
      );
    },

    meetingHost(credential: string, eventId: string) {
      return withWorkspacePrincipal(database, credential, true, async (sql) =>
        meetingHost(
          one(
            (await repository.organizationEventMeetingHost(sql, eventId)).rows,
          ),
        ),
      );
    },

    setMeetingHost(credential: string, eventId: string, personId: string) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) =>
          meetingHost(
            requireMutationResult(
              (
                await repository.setOrganizationEventMeetingHost(
                  sql,
                  principal,
                  eventId,
                  personId,
                )
              ).rows,
            ),
          ),
      );
    },

    revise(
      credential: string,
      eventId: string,
      body: OrganizationEventRevision,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.reviseOrganizationEvent(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
            expectedRevision: body.expectedRevision,
            title: body.title,
            description: body.description ?? null,
            visibility: body.visibility,
          });
          return organizationEventRecord(requireMutationResult(result.rows));
        },
      );
    },

    reschedule(
      credential: string,
      eventId: string,
      body: OrganizationEventReschedule,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const current = one(
            (await repository.getOrganizationEvent(sql, eventId)).rows,
          );
          validateOrganizationEventTimes(body.startsAt, body.endsAt, {
            previousStart: current.starts_at.toISOString(),
          });
          const result = await repository.rescheduleOrganizationEvent(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
            ...body,
          });
          return organizationEventRecord(requireMutationResult(result.rows));
        },
      );
    },

    createSeries(
      credential: string,
      seriesId: string,
      body: OrganizationEventCommand & {
        frequency: 'daily' | 'weekly' | 'monthly';
        interval: number;
        count: number;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperationWorkspace(principal, body.operationId);
          validateOrganizationEventTimes(body.startsAt, body.endsAt);
          const rows = await repository.createOrganizationEventSeries(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            operationId: body.operationId,
            eventId: seriesId,
            seriesId,
            purpose: body.purpose,
            visibility: body.visibility,
            title: body.title,
            description: body.description ?? null,
            startsAt: body.startsAt,
            endsAt: body.endsAt,
            timezone: body.timezone,
            siteId: body.siteId ?? null,
            spaceId: body.spaceId ?? null,
            frequency: body.frequency,
            interval: body.interval,
            count: body.count,
          });
          if (body.meetingHostId) {
            for (const row of rows.rows) {
              requireMutationResult(
                (
                  await repository.setOrganizationEventMeetingHost(
                    sql,
                    principal,
                    row.event_id,
                    body.meetingHostId,
                  )
                ).rows,
              );
            }
          }
          if (body.publish) {
            for (const row of rows.rows)
              await publishCreated(sql, principal, row.event_id);
          }
          return {
            seriesId,
            occurrences: rows.rows.map((row) => ({
              sequence: row.sequence,
              eventId: row.event_id,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
            })),
          };
        },
      );
    },

    series(credential: string, eventId: string) {
      return withWorkspacePrincipal(database, credential, true, async (sql) => {
        const row = one(
          (await repository.organizationEventSeries(sql, eventId)).rows,
        );
        return {
          seriesId: row.series_id,
          frequency: row.frequency,
          interval: row.interval_count,
          count: row.occurrence_count,
          sequence: row.sequence,
          scheduledFollowing: row.scheduled_following,
        };
      });
    },

    cancelSeriesFrom(credential: string, eventId: string) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const rows = await repository.cancelOrganizationEventSeriesFrom(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
          });
          return { cancelled: one(rows.rows).cancelled };
        },
      );
    },

    changeSeriesFrom(
      credential: string,
      eventId: string,
      body: {
        title: string;
        description?: string | null;
        startsAt: string;
        endsAt: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const current = one(
            (await repository.getOrganizationEvent(sql, eventId)).rows,
          );
          validateOrganizationEventTimes(body.startsAt, body.endsAt, {
            previousStart: current.starts_at.toISOString(),
          });
          const rows = await repository.changeOrganizationEventSeriesFrom(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
            title: body.title,
            description: body.description ?? null,
            startsAt: body.startsAt,
            endsAt: body.endsAt,
          });
          return { changed: one(rows.rows).changed };
        },
      );
    },

    transition(
      credential: string,
      eventId: string,
      action: 'publish' | 'cancel',
      body: { expectedRevision: number },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const input = {
            sessionId: principal.sessionId,
            digest: principal.digest,
            eventId,
            expectedRevision: body.expectedRevision,
          };
          const result =
            action === 'publish'
              ? await repository.publishOrganizationEvent(sql, input)
              : await repository.cancelOrganizationEvent(sql, input);
          return organizationEventRecord(requireMutationResult(result.rows));
        },
      );
    },
  };
}
