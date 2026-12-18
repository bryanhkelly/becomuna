import { ApiError } from '../../foundation/errors.js';
import { uuidPattern, uuidSchema } from '../../foundation/http.js';

/** Personal-page allowlist. It must equal the product_activity_identifiers
 * registry (forward 0128); a test compares them. No dynamic paths, labels, search
 * terms, entity IDs or sensitive student support pages are collected. */
export const personalActivityDefinitions = {
  'me.activity': [
    'me.activity.previous',
    'me.activity.next',
    'me.activity.refresh',
    'me.activity.export',
    'me.activity.clear',
  ],
  'me.settings': ['me.settings.sessions.show-activity'],
  'me.events': [],
  'me.calendar': [
    'me.calendar.previous',
    'me.calendar.next',
    'me.calendar.today',
    'me.calendar.refresh',
    'me.calendar.download',
    'me.calendar.new-appointment',
  ],
  'me.calendar.events.new': [],
  'me.calendar.events.by-event-id': [],
} as const;

const pageIds = Object.keys(personalActivityDefinitions);
const actions = Object.values(personalActivityDefinitions).flat();
export const maxActivityBatch = 25;

export interface ProductActivityEvent {
  eventId: string;
  kind: 'page_view' | 'action';
  pageId: string;
  actionId?: string;
}

export interface ProductActivityBatch {
  sessionId: string;
  grantId: string;
  clientInstanceId: string;
  events: ProductActivityEvent[];
}

function invalid(): never {
  throw new ApiError(400, 'invalid_request', 'The activity batch is invalid.');
}

function record(value: unknown, allowed: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const item = value as Record<string, unknown>;
  if (Object.keys(item).some((key) => !allowed.includes(key))) invalid();
  return item;
}

function uuid(value: unknown): string {
  if (typeof value !== 'string' || !uuidPattern.test(value)) invalid();
  return value.toLowerCase();
}

/** Validate again at the service boundary, including page/action pairing and
 * duplicates. Strict fields prevent arbitrary payload or identity spoofing. */
export function parseActivityBatch(value: unknown): ProductActivityBatch {
  const input = record(value, [
    'sessionId',
    'grantId',
    'clientInstanceId',
    'events',
  ]);
  if (
    !Array.isArray(input['events']) ||
    input['events'].length < 1 ||
    input['events'].length > maxActivityBatch
  )
    invalid();
  const seen = new Set<string>();
  const events = input['events'].map((value: unknown): ProductActivityEvent => {
    const event = record(value, ['eventId', 'kind', 'pageId', 'actionId']);
    const eventId = uuid(event['eventId']);
    if (seen.has(eventId)) invalid();
    seen.add(eventId);
    if (
      typeof event['pageId'] !== 'string' ||
      !pageIds.includes(event['pageId'])
    )
      invalid();
    const pageId = event['pageId'] as keyof typeof personalActivityDefinitions;
    if (event['kind'] === 'page_view' && !Object.hasOwn(event, 'actionId')) {
      return { eventId, kind: 'page_view', pageId };
    }
    const allowedActions: readonly string[] =
      personalActivityDefinitions[pageId];
    if (
      event['kind'] === 'action' &&
      typeof event['actionId'] === 'string' &&
      allowedActions.includes(event['actionId'])
    ) {
      return { eventId, kind: 'action', pageId, actionId: event['actionId'] };
    }
    return invalid();
  });
  return {
    sessionId: uuid(input['sessionId']),
    grantId: uuid(input['grantId']),
    clientInstanceId: uuid(input['clientInstanceId']),
    events,
  };
}

export const activityBatchSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['sessionId', 'grantId', 'clientInstanceId', 'events'],
  properties: {
    sessionId: uuidSchema,
    grantId: uuidSchema,
    clientInstanceId: uuidSchema,
    events: {
      type: 'array',
      minItems: 1,
      maxItems: maxActivityBatch,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['eventId', 'kind', 'pageId'],
        properties: {
          eventId: uuidSchema,
          kind: { type: 'string', enum: ['page_view', 'action'] },
          pageId: { type: 'string', enum: pageIds },
          actionId: { type: 'string', enum: actions },
        },
      },
    },
  },
} as const;
