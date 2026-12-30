import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';

export const officeShared = { tags: ['SIS'], security: [{ bearerAuth: [] }] };
export const officeErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;

const text = { type: 'string' } as const;
export const emergencyContactSchema = recordSchemaOf({
  contactId: uuidSchema,
  givenName: text,
  familyName: text,
  relationship: text,
  phone: text,
  otherPhone: { ...text, nullable: true },
  addedByFamily: { type: 'boolean' },
  mayCollect: { type: 'boolean' },
});

/** Student contact details are never cached outside the page showing them. */
export function officeCredential(request: FastifyRequest, reply: FastifyReply) {
  reply.header('Cache-Control', 'private, no-store');
  return bearerCredential(request.headers.authorization);
}
