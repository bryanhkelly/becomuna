import type { Database } from '../../foundation/database.js';
import {
  requireCommandAttribution,
  requireOrganizationLevelSelection,
  withPrincipal,
  type Principal,
} from '../../foundation/context.js';
import {
  ApiError,
  requireMutationReceipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import {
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
