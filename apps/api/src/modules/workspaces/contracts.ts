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
    timezone: text,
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

/** Every kind of work the Work queue holds, named as the database returns it. */
export const workItemKinds = [
  'grade',
  'release',
  'grade-reviews',
  'session-attendance',
  'room-duties',
  'tutoring-sessions',
  'applications',
  'absence-calls',
  'absence-notices',
  'excuses',
  'course-changes',
  'tutoring',
  'transfers',
  'record-corrections',
  'guardians',
  'site-setup',
  'websites',
  'attendance-gaps',
  'learning-hours',
  'launch-approvals',
  'scoring',
  'results',
  'study-group-requests',
  'class-check-ins',
  'earlier-learning',
  'seats-to-offer',
  'deferrals',
  'inquiries',
  'attendance-letters',
  'age-exceptions',
  'message-reports',
  'care-requests',
  'qualifications',
  'site-documents',
  'disputes',
  'supplier-payables',
  'assignments',
  'assessments',
  'seat-offers',
  'my-applications',
  'field-trips',
  'family-course-changes',
  'guardian-requests',
  'program-approvals',
  'study-groups',
  'role-invitations',
] as const;

const workItemKind = { type: 'string', enum: workItemKinds } as const;
const waitingCount = { type: 'integer', minimum: 0 } as const;
const workCounts = {
  overdue: waitingCount,
  today: waitingCount,
  upcoming: waitingCount,
  waiting: waitingCount,
} as const;

export const workItemsProjection = recordSchemaOf({
  items: {
    type: 'array',
    items: recordSchemaOf({
      key: {
        type: 'string',
        description: 'The same for this work every time it is read.',
      },
      kind: workItemKind,
      role: {
        type: 'string',
        enum: [
          'teacher',
          'facilitator',
          'tutor',
          'registrar',
          'site-leader',
          'student-services',
          'finance',
          'platform',
          'learner',
          'guardian',
          'invitee',
        ],
        description: 'The part the person plays in this work.',
      },
      urgency: {
        type: 'string',
        enum: ['overdue', 'today', 'upcoming', 'waiting'],
        description:
          'Overdue, today and upcoming follow the due date and the day asked for. Work with no due date is waiting, however old it is.',
      },
      recordId: {
        ...nullableUuid,
        description: 'The record to open. Its type follows the kind.',
      },
      title: nullableText,
      context: nullableText,
      state: {
        ...nullableText,
        description: 'What the record needs, where a kind has several answers.',
      },
      count: {
        type: 'integer',
        nullable: true,
        description:
          'How many are waiting behind this item, such as learners without attendance.',
      },
      total: { type: 'integer', nullable: true },
      dueAt: nullableInstant,
      dueOn: {
        type: 'string',
        format: 'date',
        nullable: true,
        description: 'The day this is about, when it has no time of day.',
      },
      since: nullableInstant,
      personId: nullableUuid,
      personName: nullableText,
      organizationId: nullableUuid,
      organizationName: nullableText,
      operationId: nullableUuid,
      classId: nullableUuid,
      deploymentId: nullableUuid,
      siteId: nullableUuid,
      launchId: nullableUuid,
    }),
  },
  counts: {
    ...recordSchemaOf(workCounts),
    description: 'Everything waiting, of every kind and on every page.',
  },
  kinds: {
    type: 'array',
    description: 'How much of each kind is waiting, on every page.',
    items: recordSchemaOf({
      kind: workItemKind,
      count: waitingCount,
      ...workCounts,
    }),
  },
  nextCursor: { type: 'string', nullable: true },
});

export const workItemsQuery = {
  type: 'object',
  additionalProperties: false,
  required: ['today', 'startsAt', 'endsAt'],
  properties: {
    operationId: uuidSchema,
    kind: workItemKind,
    today: {
      type: 'string',
      format: 'date',
      description: 'The reader’s own date.',
    },
    startsAt: {
      type: 'string',
      format: 'date-time',
      description: 'When that day starts for the reader.',
    },
    endsAt: {
      type: 'string',
      format: 'date-time',
      description: 'When that day ends for the reader.',
    },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
    cursor: { type: 'string', minLength: 1, maxLength: 512 },
  },
} as const;
