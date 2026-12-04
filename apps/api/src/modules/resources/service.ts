import type { Database } from '../../foundation/database.js';
import {
  requireCommandAttribution,
  requireWorkspaceSelection,
  withPrincipal,
  type Principal,
} from '../../foundation/context.js';
import {
  ApiError,
  requireMutationReceipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import { resolveResourceUrl } from '../../foundation/resource-resolution.js';
import * as repository from './repository.js';

function command(principal: Principal, organizationId: string) {
  requireCommandAttribution(principal);
  requireWorkspaceSelection(principal);
  if (
    principal.workspace.state !== 'resolved' ||
    principal.workspace.organizationId !== organizationId ||
    !principal.workspace.organizationWide ||
    !principal.workspace.capabilities.includes('manage_organization')
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  return {
    sessionId: principal.sessionId,
    digest: principal.digest,
    organizationId,
  };
}

/**
 * Until protected access material has an encrypted, replay-safe persistence
 * contract, do not discard or store a restricted URL in plaintext. Only
 * exact canonical URLs can be registered by this first service slice.
 */
export function prepareResourceRegistration(url: string) {
  let resource: ReturnType<typeof resolveResourceUrl>;
  try {
    resource = resolveResourceUrl(url);
  } catch {
    throw new ApiError(400, 'invalid_request', 'The resource URL is invalid.');
  }
  if (resource.restrictedAccessUrl !== resource.descriptor.canonicalUrl) {
    throw new ApiError(
      422,
      'invalid_precondition',
      'Protected resource access is not yet available for this URL.',
    );
  }
  return resource.descriptor;
}

export function createResourceService(database: Database) {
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
          const descriptor = prepareResourceRegistration(body.url);
          const parts = [
            principal.actorPersonId,
            organizationId,
            body.idempotencyKey,
          ];
          const resourceId = deterministicId(['resource', ...parts]);
          const versionId = deterministicId(['resource-version', ...parts]);
          const result = await repository.registerResource(
            sql,
            context,
            resourceId,
            versionId,
            descriptor,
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
          // The DB command is organization-scoped, not operation/site scoped.
          // Do not allow a narrower workspace to broaden event authority.
          if (principal.workspace.operationId || principal.workspace.siteId) {
            throw new ApiError(
              403,
              'context_required',
              'Choose an organization-wide workspace for this action.',
            );
          }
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
