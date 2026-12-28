import type { FastifyRequest } from 'fastify';
import { readRequestSelection } from './context.js';
import { ApiError } from './errors.js';
import { bearerCredential } from './identity.js';

/** The credential for an organization-wide action on the selected organization. */
export function organizationCredential(
  request: FastifyRequest,
  organizationId: string,
) {
  const selection = readRequestSelection(request.headers);
  if (
    selection.organizationId &&
    selection.organizationId !== organizationId.toLowerCase()
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  if (selection.operationId || selection.siteId) {
    throw new ApiError(
      403,
      'context_required',
      'Choose an organization-wide workspace for this action.',
    );
  }
  return bearerCredential(request.headers.authorization);
}
