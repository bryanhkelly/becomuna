import {
  collectionSchemaOf,
  guardianAuthorityScopeSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';

const text = { type: 'string' } as const;
const nullableText = { ...text, nullable: true } as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const nullableInstant = {
  type: 'string',
  format: 'date-time',
  nullable: true,
} as const;

function section<T extends Record<string, object>>(details: T) {
  return {
    type: 'array',
    items: recordSchemaOf({
      id: uuidSchema,
      title: text,
      state: text,
      effectiveAt: nullableInstant,
      details: recordSchemaOf(details),
    }),
  } as const;
}

const workspace = recordSchemaOf({
  actorPersonId: uuidSchema,
  organizationId: { ...uuidSchema, nullable: true },
  roles: { type: 'array', items: text },
  capabilities: { type: 'array', items: text },
  sections: {
    type: 'object',
    additionalProperties: false,
    properties: {
      teaching_classes: section({ classId: uuidSchema, deliveryMode: text }),
      learning_classes: section({
        classId: uuidSchema,
        creditMode: text,
        deploymentId: uuidSchema,
      }),
      conferences: section({
        seriesId: uuidSchema,
        learnerId: uuidSchema,
        slotId: uuidSchema,
      }),
      dependents: section({
        personId: uuidSchema,
        scope: guardianAuthorityScopeSchema,
      }),
      admissions: section({ personId: uuidSchema, deploymentId: uuidSchema }),
      academic_records: section({
        personId: uuidSchema,
        institutionId: uuidSchema,
      }),
      facilitation: section({
        blockId: uuidSchema,
        operationId: uuidSchema,
        role: text,
      }),
    },
  },
});

export const workspaceProjection = {
  ...workspace,
  properties: { ...workspace.properties, operationId: uuidSchema },
} as const;

export const highlightProjection = recordSchemaOf({
  items: {
    type: 'array',
    items: recordSchemaOf({
      id: uuidSchema,
      title: text,
      link: nullableText,
      mediaRef: nullableText,
      position: { type: 'integer' },
      effectiveFrom: nullableInstant,
      effectiveTo: nullableInstant,
    }),
  },
});

export const personalParticipationProjection = collectionSchemaOf(
  recordSchemaOf({
    id: uuidSchema,
    kind: { type: 'string', enum: ['class'] },
    classId: uuidSchema,
    title: text,
    state: text,
    creditMode: text,
    deliveryMode: text,
    operationId: uuidSchema,
    deploymentId: uuidSchema,
    startsAt: nullableInstant,
    endsAt: nullableInstant,
  }),
);

export const personalEventProjection = collectionSchemaOf(
  recordSchemaOf({
    id: uuidSchema,
    eventId: uuidSchema,
    calendarEventId: uuidSchema,
    title: text,
    registrationState: text,
    eventState: text,
    organizationId: uuidSchema,
    organizationName: text,
    operationId: uuidSchema,
    startsAt: { type: 'string', format: 'date-time' },
    endsAt: { type: 'string', format: 'date-time' },
    timezone: text,
  }),
);

export const personalCalendarProjection = collectionSchemaOf(
  recordSchemaOf({
    id: uuidSchema,
    sourceId: nullableUuid,
    calendarId: nullableUuid,
    title: text,
    source: {
      type: 'string',
      enum: [
        'learning',
        'teaching',
        'event',
        'conference',
        'supervision',
        'personal',
        'closure',
        'due',
        'family',
      ],
    },
    state: text,
    organizationId: nullableUuid,
    organizationName: nullableText,
    operationId: nullableUuid,
    startsAt: { type: 'string', format: 'date-time' },
    endsAt: { type: 'string', format: 'date-time' },
    timezone: text,
    organizerPersonId: nullableUuid,
    participantId: nullableUuid,
    responseState: {
      type: 'string',
      enum: ['invited', 'accepted', 'declined', 'tentative'],
      nullable: true,
    },
    respondedAt: nullableInstant,
    onlineMeeting: {
      type: 'string',
      enum: ['event', 'appointment', 'study_group'],
      nullable: true,
    },
  }),
);

export const calendarRelationKind = {
  type: 'string',
  enum: ['organization', 'program', 'class'],
} as const;

export const calendarRelationsProjection = recordSchemaOf({
  items: {
    type: 'array',
    maxItems: 50,
    items: recordSchemaOf({
      kind: calendarRelationKind,
      id: uuidSchema,
      label: text,
      organizationName: text,
    }),
  },
});

export const personalCalendarEventProjection = recordSchemaOf({
  id: uuidSchema,
  calendarId: uuidSchema,
  title: text,
  state: text,
  organizationId: nullableUuid,
  organizationName: nullableText,
  operationId: nullableUuid,
  relatedTo: {
    ...recordSchemaOf({
      kind: calendarRelationKind,
      id: uuidSchema,
      label: text,
    }),
    nullable: true,
  },
  startsAt: { type: 'string', format: 'date-time' },
  endsAt: { type: 'string', format: 'date-time' },
  timezone: text,
  organizerPersonId: uuidSchema,
  participants: {
    type: 'array',
    items: recordSchemaOf({
      id: uuidSchema,
      personId: uuidSchema,
      personName: text,
      role: { type: 'string', enum: ['organizer', 'invitee', 'registrant'] },
      responseState: {
        type: 'string',
        enum: ['invited', 'accepted', 'declined', 'tentative'],
      },
      respondedAt: nullableInstant,
    }),
  },
});

export const calendarFeedProjection = recordSchemaOf({
  active: { type: 'boolean' },
  createdAt: nullableInstant,
});

export const createdCalendarFeedProjection = recordSchemaOf({
  createdAt: { type: 'string', format: 'date-time' },
  path: {
    type: 'string',
    description:
      'Secret feed path, relative to the API origin. Shown once; anyone with it can read the calendar until the feed is replaced or turned off.',
  },
});

const instantSchema = { type: 'string', format: 'date-time' } as const;
const invitationState = {
  type: 'string',
  enum: ['invited', 'accepted', 'declined', 'tentative'],
} as const;

const calendarGuests = {
  type: 'array',
  items: recordSchemaOf({
    id: uuidSchema,
    email: text,
    responseState: invitationState,
    respondedAt: nullableInstant,
    emailState: {
      type: 'string',
      enum: ['waiting', 'queued', 'sent', 'not_delivered'],
      description:
        'waiting: the event is not published yet. not_delivered: the address refused the email or asked for none.',
    },
  }),
} as const;

export const calendarGuestsProjection = recordSchemaOf({
  items: calendarGuests,
});

export const invitedCalendarGuestProjection = recordSchemaOf({
  invitedPersonId: {
    ...nullableUuid,
    description:
      'The person invited, when the address belongs to someone you could invite by name.',
  },
  items: calendarGuests,
});

/** What an emailed link shows: one event, never its other guests. */
export const guestInvitationProjection = recordSchemaOf({
  eventId: uuidSchema,
  title: text,
  description: nullableText,
  state: { type: 'string', enum: ['scheduled', 'cancelled', 'completed'] },
  startsAt: instantSchema,
  endsAt: instantSchema,
  timezone: text,
  organizerName: nullableText,
  organizationName: nullableText,
  locationName: nullableText,
  meetingUrl: nullableText,
  responseState: invitationState,
  canRespond: { type: 'boolean' },
});

const seriesFrequency = {
  type: 'string',
  enum: ['daily', 'weekly', 'monthly'],
} as const;

export const createdCalendarSeriesProjection = recordSchemaOf({
  seriesId: uuidSchema,
  occurrences: {
    type: 'array',
    items: recordSchemaOf({
      sequence: { type: 'integer' },
      eventId: uuidSchema,
      startsAt: instantSchema,
      endsAt: instantSchema,
    }),
  },
});

export const calendarEventSeriesProjection = recordSchemaOf({
  seriesId: uuidSchema,
  frequency: seriesFrequency,
  interval: { type: 'integer' },
  count: { type: 'integer' },
  sequence: { type: 'integer' },
  scheduledFollowing: { type: 'integer' },
});

export const calendarSeriesCancellationProjection = recordSchemaOf({
  cancelled: { type: 'integer' },
});

export const workspaceCalendarProjection = collectionSchemaOf(
  recordSchemaOf({
    id: uuidSchema,
    recordId: uuidSchema,
    eventId: nullableUuid,
    source: {
      type: 'string',
      enum: [
        'learning',
        'teaching',
        'facilitation',
        'conference',
        'supervision',
        'closure',
        'due',
      ],
    },
    classId: nullableUuid,
    deliveryMode: nullableText,
    title: text,
    state: text,
    startsAt: instantSchema,
    endsAt: instantSchema,
  }),
);

export const calendarBusyProjection = recordSchemaOf({
  busyPersonIds: { type: 'array', items: uuidSchema },
});

export const calendarEventLinkProjection = recordSchemaOf({
  eventId: uuidSchema,
  url: nullableText,
  setAt: { ...instantSchema, nullable: true },
  canEdit: { type: 'boolean' },
});

export const calendarSeriesChangeProjection = recordSchemaOf({
  changed: { type: 'integer' },
});
