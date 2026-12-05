import { createBecomunaClient, becomunaError } from './index.js';

/** Each stage uses an independently replayable canonical API command. */
export interface ExternalMeetingAttachmentInput {
  organizationId: string;
  eventId: string;
  url: string;
  idempotencyKey: string;
}

export interface ExternalMeetingAttachmentReceipt {
  eventId: string;
  resourceId: string;
  versionId: string;
  meetingId: string;
  associationId: string;
}

export type ExternalMeetingAttachmentStage =
  'resource' | 'meeting' | 'association';

export class ExternalMeetingAttachmentError extends Error {
  constructor(
    readonly stage: ExternalMeetingAttachmentStage,
    readonly correlationId: string | null,
  ) {
    super(
      `Meeting ${stage} could not be completed. Retry the same request without changing its details.` +
        (correlationId ? ` Reference: ${correlationId}.` : ''),
    );
    this.name = 'ExternalMeetingAttachmentError';
  }
}

function requireReceipt<T>(
  result: { data?: T; error?: unknown },
  stage: ExternalMeetingAttachmentStage,
): T {
  if (result.data) return result.data;
  const details = becomunaError(result.error);
  throw new ExternalMeetingAttachmentError(
    stage,
    details?.correlationId ?? null,
  );
}

/**
 * Reuse the generated client and existing API, never direct database access.
 *
 * One Class/calendar event remains the canonical learning boundary. The
 * protected URL is sent only to authorized registration and never returned.
 *
 * A failure can leave an earlier stage committed. The caller MUST preserve
 * the idempotency key across retries; it must not claim atomicity.
 */
export async function attachExternalMeetingToEvent(
  client: ReturnType<typeof createBecomunaClient>,
  input: Readonly<ExternalMeetingAttachmentInput>,
): Promise<ExternalMeetingAttachmentReceipt> {
  if (!/^[A-Za-z0-9._:-]{8,110}$/.test(input.idempotencyKey)) {
    throw new Error('A stable meeting request identifier is required.');
  }
  const { organizationId, eventId, idempotencyKey } = input;
  const headers = { 'x-becomuna-organization': organizationId };
  const resource = requireReceipt(
    await client.POST(
      '/api/v1/organizations/{organizationId}/external-resources',
      {
        headers,
        params: { path: { organizationId } },
        body: { url: input.url, idempotencyKey: idempotencyKey + ':resource' },
      },
    ),
    'resource',
  );
  const meeting = requireReceipt(
    await client.POST(
      '/api/v1/organizations/{organizationId}/external-resources/{resourceId}/virtual-meetings',
      {
        headers,
        params: {
          path: { organizationId, resourceId: resource.resourceId },
        },
        body: { idempotencyKey: idempotencyKey + ':meeting' },
      },
    ),
    'meeting',
  );
  const association = requireReceipt(
    await client.POST(
      '/api/v1/organizations/{organizationId}/calendar-events/{eventId}/virtual-meetings',
      {
        headers,
        params: { path: { organizationId, eventId } },
        body: {
          meetingId: meeting.meetingId,
          versionId: resource.versionId,
          grantId: null,
          idempotencyKey: idempotencyKey + ':association',
        },
      },
    ),
    'association',
  );
  if (
    association.eventId !== eventId ||
    association.meetingId !== meeting.meetingId
  ) {
    throw new ExternalMeetingAttachmentError('association', null);
  }
  return {
    eventId,
    resourceId: resource.resourceId,
    versionId: resource.versionId,
    meetingId: meeting.meetingId,
    associationId: association.associationId,
  };
}
