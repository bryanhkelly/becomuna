import type { Database } from '../../foundation/database.js';
import {
  classInWorkspace,
  requireCommandAttribution,
  requireOrganizationLevelSelection,
  requireWorkspaceSelection,
  withPrincipal,
  type Principal,
} from '../../foundation/context.js';
import {
  ApiError,
  requireMutationReceipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import {
  decodeCursor,
  instant,
  limitOf,
  pageOf,
} from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  openResourceAccess,
  sealResourceAccess,
  type ResourceAccessContext,
  type ResourceAccessKeys,
} from '../../foundation/resource-access.js';
import { resolveResourceUrl } from '../../foundation/resource-resolution.js';
import * as repository from './repository.js';

function command(principal: Principal, organizationId: string) {
  requireCommandAttribution(principal);
  requireOrganizationLevelSelection(principal, organizationId);
  if (!principal.workspace.capabilities.includes('manage_organization')) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  return {
    sessionId: principal.sessionId,
    digest: principal.digest,
    organizationId,
  };
}

export function prepareResourceRegistration(
  url: string,
  access?: { context: ResourceAccessContext; keys: ResourceAccessKeys },
) {
  let resource: ReturnType<typeof resolveResourceUrl>;
  try {
    resource = resolveResourceUrl(url);
  } catch {
    throw new ApiError(400, 'invalid_request', 'The resource URL is invalid.');
  }
  if (resource.restrictedAccessUrl === resource.descriptor.canonicalUrl) {
    return {
      descriptor: resource.descriptor,
      envelope: null,
      fingerprint: null,
    };
  }
  if (!access) {
    throw new ApiError(
      422,
      'invalid_precondition',
      'Protected resource access is not configured.',
    );
  }
  return {
    descriptor: resource.descriptor,
    ...sealResourceAccess(
      resource.restrictedAccessUrl,
      access.context,
      access.keys,
    ),
  };
}

export function prepareMeetingLaunch(
  row: {
    owner_id: string;
    resource_id: string;
    version_id: string;
    provider: string;
    canonical_url: string;
    access_envelope: string | null;
  },
  accessKeys?: ResourceAccessKeys,
): string {
  try {
    if (row.access_envelope && !accessKeys) {
      throw new Error('Protected access unavailable');
    }
    const url =
      row.access_envelope && accessKeys
        ? openResourceAccess(
            row.access_envelope,
            {
              organizationId: row.owner_id,
              resourceId: row.resource_id,
              versionId: row.version_id,
            },
            accessKeys,
          )
        : row.canonical_url;
    const { descriptor } = resolveResourceUrl(url);
    if (
      descriptor.kind !== 'meeting' ||
      descriptor.provider !== row.provider ||
      descriptor.canonicalUrl !== row.canonical_url
    ) {
      throw new Error('Meeting destination unavailable');
    }
    return url;
  } catch {
    throw new ApiError(503, 'unavailable', 'Meeting access is unavailable.');
  }
}

export function createResourceService(
  database: Database,
  accessKeys?: ResourceAccessKeys,
) {
  return {
    registerResource(
      credential: string,
      organizationId: string,
      body: { url: string; idempotencyKey: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const context = command(principal, organizationId);
          const parts = [
            principal.actorPersonId,
            organizationId,
            body.idempotencyKey,
          ];
          const resourceId = deterministicId(['resource', ...parts]);
          const versionId = deterministicId(['resource-version', ...parts]);
          const registration = prepareResourceRegistration(
            body.url,
            accessKeys
              ? {
                  context: { organizationId, resourceId, versionId },
                  keys: accessKeys,
                }
              : undefined,
          );
          const result = await repository.registerResource(
            sql,
            context,
            resourceId,
            versionId,
            registration,
          );
          requireMutationReceipt(result.rows[0]?.id, resourceId);
          return { resourceId, versionId };
        },
      );
    },

    readResource(
      credential: string,
      organizationId: string,
      resourceId: string,
    ) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const context = command(principal, organizationId);
          const result = await repository.readResource(
            sql,
            context,
            resourceId,
          );
          const row = requireVisibleResult(result.rows);
          return {
            resourceId: row.id,
            versionId: row.version_id,
            revision: row.revision,
            provider: row.provider,
            kind: row.resource_kind,
            canonicalUrl: row.canonical_url,
            resolution: row.resolution_state,
            access: row.access_kind,
          };
        },
      );
    },

    registerMeeting(
      credential: string,
      organizationId: string,
      resourceId: string,
      idempotencyKey: string,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const context = command(principal, organizationId);
          const meetingId = deterministicId([
            'virtual-meeting',
            principal.actorPersonId,
            organizationId,
            idempotencyKey,
          ]);
          const result = await repository.registerMeeting(
            sql,
            context,
            resourceId,
            meetingId,
          );
          requireMutationReceipt(result.rows[0]?.id, meetingId);
          return { meetingId, resourceId };
        },
      );
    },

    listGrants(
      credential: string,
      organizationId: string,
      query: {
        direction: 'issued' | 'received';
        limit?: number;
        cursor?: string;
      },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const context = command(principal, organizationId);
          const result = await repository.listGrants(
            sql,
            context,
            query.direction,
            limit + 1,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.grant_id);
          return {
            items: page.items.map((row) => ({
              grantId: row.grant_id,
              resourceId: row.resource_id,
              ownerId: row.owner_id,
              granteeId: row.grantee_id,
              purpose: row.purpose,
              validFrom: instant(row.valid_from),
              validTo: instant(row.valid_to),
              revokedAt: instant(row.revoked_at),
              state: row.state,
              provider: row.provider,
              kind: row.resource_kind,
              versionId: row.version_id,
              meetingId: row.meeting_id,
              title: row.title,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },

    issueGrant(
      credential: string,
      organizationId: string,
      resourceId: string,
      body: repository.ResourceGrantInput & { idempotencyKey: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const context = command(principal, organizationId);
          const grantId = deterministicId([
            'external-resource-grant',
            principal.actorPersonId,
            organizationId,
            body.idempotencyKey,
          ]);
          const result = await repository.issueGrant(
            sql,
            context,
            resourceId,
            grantId,
            body,
          );
          requireMutationReceipt(result.rows[0]?.id, grantId);
          return { grantId, resourceId };
        },
      );
    },

    revokeGrant(
      credential: string,
      organizationId: string,
      resourceId: string,
      grantId: string,
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const context = command(principal, organizationId);
          const result = await repository.revokeGrant(
            sql,
            context,
            resourceId,
            grantId,
          );
          requireMutationReceipt(result.rows[0]?.id, grantId);
          return { grantId, resourceId };
        },
      );
    },

    launchMeeting(credential: string, occurrenceId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
          const scope = (await repository.occurrenceScope(sql, occurrenceId))
            .rows[0];
          if (
            !scope ||
            principal.workspace.state !== 'resolved' ||
            !classInWorkspace(principal, scope) ||
            (principal.workspace.siteId !== null &&
              principal.workspace.siteId !== scope.site_id)
          ) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          const row = requireVisibleResult(
            (
              await repository.authorizeMeetingLaunch(
                sql,
                {
                  sessionId: principal.sessionId,
                  digest: principal.digest,
                  organizationId: scope.organization_id,
                },
                occurrenceId,
                scope.operation_id,
                principal.workspace.siteId,
              )
            ).rows,
          );
          const url = prepareMeetingLaunch(row, accessKeys);
          return {
            occurrenceId,
            meetingId: row.meeting_id,
            provider: row.provider,
            url,
          };
        },
      );
    },

    attachMeeting(
      credential: string,
      organizationId: string,
      eventId: string,
      body: {
        meetingId: string;
        versionId: string;
        grantId: string | null;
        idempotencyKey: string;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const context = command(principal, organizationId);
          const associationId = deterministicId([
            'event-virtual-meeting',
            principal.actorPersonId,
            organizationId,
            body.idempotencyKey,
          ]);
          const result = await repository.attachMeeting(
            sql,
            context,
            eventId,
            body.meetingId,
            body.versionId,
            associationId,
            body.grantId,
          );
          requireMutationReceipt(result.rows[0]?.id, associationId);
          return { associationId, eventId, meetingId: body.meetingId };
        },
      );
    },
  };
}
