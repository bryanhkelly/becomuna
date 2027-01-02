import {
  collectionSchemaOf,
  invitationReplySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  askActionKinds,
  askActions,
  askNeeds,
  askSources,
  type AskActionKind,
  type AskActionSkill,
  type AskNeed,
  type AskSource,
} from './ask-skills.js';

/**
 * A record an answer was made from. It names the record as its own read does;
 * the web decides which page opens it. It gives nobody access to the record.
 */
export interface AskReference {
  source: AskSource;
  /** The kind the source gives it, for example a kind of work. */
  kind: string;
  id: string | null;
  title: string;
  state: string | null;
  role: string | null;
  startsAt: string | null;
  sourceId: string | null;
  participantId: string | null;
  personId: string | null;
  organizationId: string | null;
  operationId: string | null;
  classId: string | null;
  deploymentId: string | null;
  siteId: string | null;
  launchId: string | null;
  /** What the person could do with it when it was read. */
  actions: AskActionKind[];
}

export const blockKinds = ['heading', 'paragraph', 'item'] as const;
export interface AskBlock {
  kind: (typeof blockKinds)[number];
  text: string;
  /** Positions in the answer's own list of records. */
  records: number[];
}

export interface AskReading {
  source: AskSource;
  state: 'read' | 'refused';
  found: number;
  /** There is more than was read, or something was left out. */
  partial: boolean;
}

/** An appointment that is already there, and what would be done with it. */
export interface AskOffer {
  eventId: string;
  title: string;
  /** When it was, as the offer was made. */
  startsAt: string;
  endsAt: string;
  timeZone: string;
  /** The new time of a move, once it is known. */
  to: { startsAt: string; endsAt: string } | null;
  /** The reply to an invitation, once it is known. */
  response: 'accepted' | 'declined' | 'tentative' | null;
}

/** What Ask offers to do. The person does it, with their own button. */
export interface AskAction {
  kind: AskActionKind;
  /** Null while something is missing; the answer asks for it. */
  appointment: {
    /** The id it is saved under, so that it is added only once. */
    eventId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    timeZone: string;
  } | null;
  /**
   * The appointment it is about; several when the person still has to choose.
   * Left out in answers from before this could be offered.
   */
  found?: AskOffer[];
}

export interface AskAnswer {
  blocks: AskBlock[];
  records: AskReference[];
  readings: AskReading[];
  /** Left out when there is none, as in answers from before 2027-01-02. */
  action?: AskAction;
}

/** An answer as it is now, also one kept from before a part was added. */
export const wholeAnswer = (answer: AskAnswer) => ({
  ...answer,
  records: answer.records.map((record) => ({
    ...record,
    actions: (record as Partial<AskReference>).actions ?? [],
  })),
  action: answer.action
    ? { ...answer.action, found: answer.action.found ?? [] }
    : null,
});

/** The answer asks for something, which the next question may give. */
export const isIncomplete = ({ action }: AskAnswer): boolean => {
  if (!action) return false;
  if (action.kind === 'add_appointment') return action.appointment === null;
  const [only, ...others] = action.found ?? [];
  return (
    !only ||
    others.length > 0 ||
    (action.kind === 'move_appointment' && only.to === null) ||
    (action.kind === 'reply_to_invitation' && only.response === null)
  );
};

/** What is being done for a question while the person waits. */
export const askStages = ['understanding', ...askSources, 'writing'] as const;
export type AskStage = (typeof askStages)[number];

/** Why an answer was rated down. */
export const askRatingReasons = ['wrong', 'incomplete', 'unhelpful'] as const;
export type AskRatingReason = (typeof askRatingReasons)[number];

/** Why there is no answer, in words for the person. */
export const askFailures = {
  refused: 'The AI service declined to answer this. Try asking it another way.',
  busy: 'The AI service is busy. Ask again in a few minutes.',
  unusable:
    'The answer did not match your records, so it is not shown. Try asking it another way.',
  unavailable: 'Ask is not available right now. Try again later.',
  uncertain: 'The answer did not arrive. Ask again if you still want to know.',
  names_a_child:
    'Children’s details are not used in Ask right now. Ask without the child’s name, or open their page.',
} as const;
export type AskFailure = keyof typeof askFailures;

const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const nullableUuid = { ...uuidSchema, nullable: true } as const;
const moment = { type: 'string', format: 'date-time' } as const;
const nullableMoment = { ...moment, nullable: true } as const;
const count = { type: 'integer', minimum: 0 } as const;
const source = { type: 'string', enum: askSources } as const;

const reference = recordSchemaOf({
  source,
  kind: {
    type: 'string',
    description:
      'The kind the source gives it: a work kind, a calendar source, a record-search kind, or class, assignment, assessment, session or award for learning.',
  },
  id: nullableUuid,
  title: text,
  state: nullableText,
  role: nullableText,
  startsAt: nullableMoment,
  sourceId: nullableUuid,
  participantId: nullableUuid,
  personId: nullableUuid,
  organizationId: nullableUuid,
  operationId: nullableUuid,
  classId: nullableUuid,
  deploymentId: nullableUuid,
  siteId: nullableUuid,
  launchId: nullableUuid,
  actions: {
    type: 'array',
    items: { type: 'string', enum: askActionKinds },
    description:
      'What the person could do with it when it was read. Read it again before offering that.',
  },
});

const stage = { type: 'string', enum: askStages } as const;

const ratingSchema = {
  rating: {
    type: 'string',
    enum: ['up', 'down'],
    nullable: true,
    description: 'What the person thought of the answer.',
  },
  ratingReasons: {
    type: 'array',
    items: { type: 'string', enum: askRatingReasons },
  },
  ratingNote: nullableText,
} as const;
export const ratedSchema = recordSchemaOf(ratingSchema);

export const ratingChangeSchema = recordSchemaOf(
  {
    rating: {
      type: 'string',
      enum: ['up', 'down'],
      nullable: true,
      description: 'Null takes the rating back.',
    },
    reasons: {
      type: 'array',
      maxItems: askRatingReasons.length,
      uniqueItems: true,
      items: { type: 'string', enum: askRatingReasons },
      description: 'Kept only with a rating of down, as is the note.',
    },
    note: { type: 'string', maxLength: 1000 },
  },
  ['reasons', 'note'],
);

export const currentTurnSchema = recordSchemaOf({
  turn: {
    ...recordSchemaOf({
      conversationId: uuidSchema,
      turnId: uuidSchema,
      stage,
    }),
    nullable: true,
  },
});

export const turnSchema = recordSchemaOf({
  turnId: uuidSchema,
  conversationId: uuidSchema,
  question: text,
  askedAt: moment,
  state: { type: 'string', enum: ['working', 'ready', 'failed', 'stopped'] },
  stage: {
    ...stage,
    nullable: true,
    description: 'What is being done now, while the state is working.',
  },
  failure: {
    ...recordSchemaOf({
      code: { type: 'string', enum: Object.keys(askFailures) as AskFailure[] },
      message: text,
    }),
    nullable: true,
  },
  answer: {
    ...recordSchemaOf({
      blocks: {
        type: 'array',
        items: recordSchemaOf({
          kind: { type: 'string', enum: blockKinds },
          text,
          records: {
            type: 'array',
            items: count,
            description: 'Positions in records of what this part is from.',
          },
        }),
      },
      records: { type: 'array', items: reference },
      readings: {
        type: 'array',
        description:
          'What was read for the answer. refused: the person may not read it here.',
        items: recordSchemaOf({
          source,
          state: { type: 'string', enum: ['read', 'refused'] },
          found: count,
          partial: { type: 'boolean' },
        }),
      },
      action: {
        ...recordSchemaOf({
          kind: { type: 'string', enum: askActionKinds },
          appointment: {
            ...recordSchemaOf({
              eventId: {
                ...uuidSchema,
                description:
                  'The id to create it under with createMyCalendarEvent, so that it is added once. getMyCalendarEvent says whether it was.',
              },
              title: text,
              startsAt: moment,
              endsAt: moment,
              timeZone: text,
            }),
            nullable: true,
            description:
              'A new appointment. Null while the answer asks for something missing, and for the other kinds.',
          },
          found: {
            type: 'array',
            description:
              'The appointment a move, cancellation or reply is about, as it was when it was offered; several when the person still has to choose. Read it again before doing anything.',
            items: recordSchemaOf({
              eventId: uuidSchema,
              title: text,
              startsAt: moment,
              endsAt: moment,
              timeZone: text,
              to: {
                ...recordSchemaOf({ startsAt: moment, endsAt: moment }),
                nullable: true,
                description: 'The new time of a move, once it is known.',
              },
              response: { ...invitationReplySchema, nullable: true },
            }),
          },
        }),
        nullable: true,
        description:
          'Something the person may now do themself. Nothing has been done.',
      },
    }),
    nullable: true,
  },
  ...ratingSchema,
});

export const conversationSchema = recordSchemaOf({
  conversationId: uuidSchema,
  title: text,
  turns: { type: 'array', items: turnSchema },
});

export const conversationListSchema = collectionSchemaOf(
  recordSchemaOf({
    conversationId: uuidSchema,
    title: text,
    createdAt: moment,
    lastAskedAt: moment,
  }),
);

export const statusSchema = recordSchemaOf({
  access: {
    type: 'string',
    enum: ['adult', 'minor', 'birth_date_needed'],
    description:
      'Only adults may ask. birth_date_needed: none is known; setMyBirthDate records it.',
  },
  available: { type: 'boolean', description: 'A question can be asked now.' },
  actions: {
    type: 'array',
    description:
      'What an answer may offer to do, and how it is said. The person does it, with its button.',
    items: recordSchemaOf({
      kind: { type: 'string', enum: askActionKinds },
      button: text,
      confirm: {
        ...text,
        description: 'Said before the button is pressed.',
      },
      canUndo: { type: 'boolean' },
      missing: {
        type: 'array',
        items: { type: 'string', enum: askNeeds },
        description:
          'Services it uses that are not set up on this server. One that is set up may still fail.',
      },
    }),
  },
});

/** The actions as people see them, with the services this server lacks. */
export const offeredActions = (isConfigured: (service: AskNeed) => boolean) =>
  askActionKinds.map((kind) => {
    const { button, confirm, undo, needs }: AskActionSkill = askActions[kind];
    return {
      kind,
      button,
      confirm,
      canUndo: undo !== null,
      missing: needs.filter((need) => !isConfigured(need)),
    };
  });

const providerName = {
  type: 'string',
  pattern: '^[a-z][a-z0-9_]{1,39}$',
} as const;
const settingsVersion = {
  version: { type: 'integer', minimum: 1 },
  provider: providerName,
  childDetails: {
    type: 'boolean',
    description:
      'Children’s names and details may be sent to the provider when the person asking can already see them.',
  },
} as const;

export const settingsSchema = recordSchemaOf({
  ...settingsVersion,
  providers: {
    type: 'array',
    items: recordSchemaOf({
      provider: providerName,
      connected: {
        type: 'boolean',
        description:
          'A usable key is set on the server. The key is never shown.',
      },
      model: nullableText,
    }),
  },
  changes: {
    type: 'array',
    description:
      'The latest versions, newest first; the first applies now. changedBy is null for the version Becomuna started with.',
    items: recordSchemaOf({
      ...settingsVersion,
      models: {
        type: 'array',
        items: recordSchemaOf({ provider: providerName, model: text }),
      },
      changedAt: moment,
      changedBy: nullableText,
    }),
  },
});

export const settingsChangeSchema = recordSchemaOf(
  {
    expectedVersion: { type: 'integer', minimum: 1 },
    provider: providerName,
    childDetails: { type: 'boolean' },
    models: {
      type: 'array',
      maxItems: 20,
      description:
        'Models to set. Null takes one away. A provider left out keeps its model.',
      items: recordSchemaOf({
        provider: providerName,
        model: {
          type: 'string',
          nullable: true,
          minLength: 1,
          maxLength: 200,
          pattern: '^\\S+$',
        },
      }),
    },
  },
  ['models'],
);
