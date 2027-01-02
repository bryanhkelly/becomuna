import { z } from 'zod';
import {
  appointmentTitleSchema,
  invitationReplySchema,
} from '../../foundation/http.js';

/**
 * Everything Ask can look up or offer to do, as one list. An entry only
 * describes: it holds no conditions and no permissions. The server decides who
 * may do what, `ask-action.ts` holds the rules an entry names, and
 * `ask-sources.ts` the reads and the protection of children's details, which
 * no entry can loosen. How to add one: docs/engineering/AI-EXECUTION.md#ask.
 */

interface AskField {
  /** What the model may give. One that takes null may be left unknown. */
  shape: z.ZodType;
  /** How it is written, shown to the model. */
  like: string;
  means?: string;
}

interface AskSkill {
  /** The operation that reads or does it. Its tag says which module has it. */
  command: string;
  /** What people write when they mean this. */
  say: readonly string[];
  fields: Readonly<Record<string, AskField>>;
  /** Where a person does or finds it by hand. */
  page: string;
}

export interface AskLookup extends AskSkill {
  /** What it holds, for the model that chooses. */
  holds: string;
  /** All that may go to the AI provider: kinds with their names, and details. */
  send: {
    kinds: Readonly<Record<string, string>>;
    details: readonly string[];
  };
}

/** A service by what it does, named as readiness names it; never a provider. */
export const askNeeds = ['email'] as const;
export type AskNeed = (typeof askNeeds)[number];

export interface AskActionSkill extends AskSkill {
  /** What it does, after "to". */
  does: string;
  /** What people write when they mean something else. */
  not: readonly string[];
  /** The record it is about: which lookup has it, and the person's part in it. */
  find: null | {
    lookup: string;
    kind: string;
    role: 'organizer' | 'invitee';
  };
  /**
   * The rules in code that decide what a proposal means: `ask-action.ts` for a
   * new appointment, `ask-appointment.ts` for one that is already there.
   */
  rules: 'new_appointment' | 'existing_appointment';
  /** One question for each field that may be missing and has no default. */
  ask: Readonly<Record<string, string>>;
  /** What is taken when a field is missing, and how the person is told. */
  defaults: Readonly<Record<string, { value?: number; words: string }>>;
  /** Who notices: the person alone, people named or invited, or a group. */
  affects: 'only_the_person' | 'people_involved' | 'a_group';
  button: string;
  /** Said before it, by the answer or beside the button. */
  confirm: string;
  /** The command that undoes it, or null when nothing can. */
  undo: string | null;
  /** The read that shows whether it happened. */
  verify: string;
  /** Services it uses. Set up does not mean working, so results are read back. */
  needs: readonly AskNeed[];
}

const oneLine = (shortest: number, longest: number) =>
  z
    .string()
    .trim()
    .min(shortest)
    .max(longest)
    .regex(/^\P{Cc}+$/u);

/** Where Ask looks: each is an existing read of the signed-in person's own. */
export const askLookups = {
  work: {
    command: 'listMyWorkItems',
    holds:
      'what is waiting for the person to do, for themself, their family or as staff, with due dates and counts',
    say: ['What needs my attention?', 'What is overdue?'],
    fields: {},
    page: 'Work queue',
    send: {
      /**
       * Left out on purpose: absence calls, absence notices and excuses, which
       * can say why someone was away; guardian confirmations and requests,
       * which say who has charge of a child; check-ins, attendance letters,
       * returns from leave, message reports and student services requests,
       * which are about support or conduct; and staff qualifications.
       */
      kinds: {
        grade: 'Work to grade',
        release: 'Grade to release',
        'grade-reviews': 'Grade questions to answer',
        'session-attendance': 'Session without attendance',
        'room-duties': 'Room duty',
        'tutoring-sessions': 'Tutoring session to mark as held',
        applications: 'Application to review',
        'course-changes': 'Class change to decide',
        tutoring: 'Tutoring to arrange',
        transfers: 'Records transfer to send',
        'record-corrections': 'Record corrections to decide',
        'site-setup': 'Site to set up',
        websites: 'Website to publish',
        'attendance-gaps': 'Day with attendance missing',
        'learning-hours': 'Learning hours to confirm',
        'launch-approvals': 'Site waiting for launch approval',
        assignments: 'Assignment to hand in',
        'my-applications': 'Application that needs the person',
        'field-trips': 'Field trip to decide',
        'family-course-changes': 'Class change to decide for a child',
        'program-approvals': 'Program to approve for a child',
        'study-groups': 'Study group to decide for a child',
        'role-invitations': 'Role to accept',
        assessments: 'Quiz or test to take',
        'seat-offers': 'Seat held until it expires',
        scoring: 'Quiz or test to score',
        results: 'Results to review, add or release',
        'study-group-requests': 'Class with study groups to decide',
        'earlier-learning': 'Earlier learning to decide',
        'seats-to-offer': 'Class with a free seat to offer',
        inquiries: 'People who asked about programs',
        'age-exceptions': 'Age exceptions to decide',
        'site-documents': 'Site document to renew',
        disputes: 'Payment dispute to answer',
        'supplier-payables': 'Supplier payments to approve',
      },
      details: [
        'about',
        'person',
        'state',
        'when',
        'due',
        'since',
        'count',
        'outOf',
        'organization',
      ],
    },
  },
  calendar: {
    command: 'listMyCalendar',
    holds:
      'sessions, events, appointments, due dates and days without classes, for at most 92 days',
    say: ['What is on my calendar this week?', 'Am I free on Friday?'],
    fields: {
      from: { shape: z.iso.date(), like: '"YYYY-MM-DD"' },
      to: { shape: z.iso.date(), like: '"YYYY-MM-DD"' },
    },
    page: 'Calendar',
    send: {
      /** Supervision duties are left out: their titles are written by staff. */
      kinds: {
        learning: 'Class session',
        teaching: 'Session the person teaches',
        event: 'Community event',
        conference: 'Conference',
        personal: 'Appointment',
        closure: 'No classes',
        due: 'Due date',
        family: 'A child’s session or due date',
      },
      details: [
        'starts',
        'at',
        'ends',
        'state',
        'reply',
        'online',
        'organization',
      ],
    },
  },
  learning: {
    command: 'getMyLearning',
    holds:
      'the person’s own classes, progress, next sessions, work to hand in, certificates and confirmed learning time',
    say: ['How are my classes going?', 'What do I hand in next?'],
    fields: {},
    page: 'My Learning',
    send: {
      kinds: {
        assessment: 'Assessment to take',
        assignment: 'Assignment to hand in',
        session: 'Next session',
        class: 'Class the person learns in',
        award: 'Certificate or badge',
      },
      details: [
        'class',
        'program',
        'state',
        'overdue',
        'due',
        'starts',
        'ends',
        'taught',
        'activitiesDone',
        'activities',
        'confirmedMinutes',
        'nextActivity',
        'nextSession',
        'kind',
        'from',
        'issued',
        'organization',
      ],
    },
  },
  records: {
    command: 'searchMyRecords',
    holds:
      'finds a person, class, program, site, application, event, conversation, certificate, purchase or invoice by name. text is 2 to 80 characters of the name only',
    say: ['Find the Harbor application', 'Where is my invoice from March?'],
    fields: { text: { shape: oneLine(2, 80), like: '"..."' } },
    page: 'Search',
    send: {
      kinds: {
        child: 'The person’s child',
        person: 'Person',
        contact: 'Person',
        class: 'Class',
        assignment: 'Assignment',
        class_assignment: 'Assignment the person teaches',
        program: 'Program',
        site: 'Site',
        application: 'Application',
        my_application: 'The person’s application',
        event: 'Event',
        personal_event: 'Calendar entry',
        conversation: 'Conversation',
        credential: 'The person’s certificate or badge',
        child_credential: 'A child’s certificate or badge',
        purchase: 'The person’s purchase',
        invoice: 'Invoice',
      },
      details: ['about'],
    },
  },
} as const satisfies Record<string, AskLookup>;

const clock = {
  shape: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable(),
  like: '"HH:MM" or null',
};
const length = {
  shape: z.number().int().min(1).max(1440).nullable(),
  like: '60 or null',
};
const date = { shape: z.iso.date().nullable(), like: '"YYYY-MM-DD" or null' };

/** Which appointment is meant, by the keys of records that were read. */
const which = {
  records: {
    shape: z.array(z.string().max(10)).max(20),
    like: '["r1"]',
    means:
      'the keys of every Appointment in read that they may mean, or [] when none fits; never choose one of several that fit',
  },
  day: {
    ...date,
    means:
      'the day they say the appointment is on now, or null when they do not say',
  },
};
const alsoAsked = {
  shape: z.array(z.enum(['series', 'people', 'other'])).max(3),
  like: '[]',
  means:
    'what else they asked that you cannot do: series for more than one date of a repeating appointment; people to invite, remove or write to anyone; other for anything else, such as a new title, a second appointment or another question',
};
const askWhich = {
  records: 'Which appointment do you mean? Give its name and day.',
  day: 'Which one do you mean?',
};

/** What Ask can offer. The person does it, with their own button. */
export const askActions = {
  add_appointment: {
    command: 'createMyCalendarEvent',
    does: 'add an appointment to their own calendar',
    say: [
      'Schedule a private meeting Monday at 9am for 1 hour',
      'Put the dentist on my calendar for January 12 at 2',
    ],
    not: ['What is on my calendar on Monday?', 'When is my next class?'],
    fields: {
      title: {
        shape: oneLine(
          appointmentTitleSchema.minLength,
          appointmentTitleSchema.maxLength,
        ),
        like: '"..."',
        means: 'a short name in the person’s own words',
      },
      date: {
        ...date,
        means:
          'the day they mean, counted from today; give it even when it is past or its weekday looks wrong, and null without a clear day',
      },
      time: {
        ...clock,
        means:
          'the start on a 24-hour clock, or null without a clear time or when morning or evening is not clear',
      },
      minutes: { ...length, means: 'null without a length or an end' },
      extras: {
        shape: z
          .array(z.enum(['people', 'repeats', 'related', 'change', 'other']))
          .max(5),
        like: '[]',
        means:
          'what else they asked that you cannot do: people to invite anyone, including someone the meeting is with; repeats; related to tie it to a class, program or organization; change to move, change or cancel an appointment that is already there; other for anything else, such as a place, a reminder, a second appointment or another question you leave unanswered',
      },
    },
    find: null,
    rules: 'new_appointment',
    ask: {
      date: 'What day should it be?',
      time: 'What time should it start? Say morning or afternoon if it could be either.',
      dateAndTime:
        'What day and time should it be? Say morning or afternoon if it could be either.',
    },
    defaults: {
      minutes: {
        value: 60,
        words: 'You did not say how long, so I chose 1 hour.',
      },
    },
    affects: 'only_the_person',
    button: 'Add appointment',
    confirm: 'It goes on your calendar only when you press Add appointment.',
    undo: 'cancelMyCalendarEvent',
    verify: 'getMyCalendarEvent',
    page: 'Calendar',
    needs: [],
  },
  move_appointment: {
    command: 'changeMyCalendarEvent',
    does: 'move an appointment on their own calendar to another time',
    say: [
      'Move my dentist appointment to Thursday at 3',
      'Push the budget meeting back to 4pm',
    ],
    not: ['When is my dentist appointment?', 'Move me to another class'],
    fields: {
      ...which,
      date: {
        ...date,
        means:
          'the new day, counted from today; null when they name no new day',
      },
      time: {
        ...clock,
        means:
          'the new start on a 24-hour clock, or null when they name no new time or morning or evening is not clear',
      },
      minutes: {
        ...length,
        means: 'the new length, or null when they name none',
      },
      extras: alsoAsked,
    },
    find: { lookup: 'calendar', kind: 'personal', role: 'organizer' },
    rules: 'existing_appointment',
    ask: {
      ...askWhich,
      time: 'What time should it start? Say morning or afternoon if it could be either.',
      dateAndTime: 'What day and time should it move to?',
    },
    defaults: {
      date: {
        words: 'You did not say another day, so the day stays the same.',
      },
      time: {
        words: 'You did not say another time, so the time stays the same.',
      },
      minutes: { words: 'The length stays the same.' },
    },
    affects: 'people_involved',
    button: 'Move appointment',
    confirm: 'Nothing changes until you press Move appointment.',
    undo: 'changeMyCalendarEvent',
    verify: 'getMyCalendarEvent',
    page: 'Calendar',
    needs: ['email'],
  },
  cancel_appointment: {
    command: 'cancelMyCalendarEvent',
    does: 'cancel an appointment on their own calendar',
    say: ['Cancel my dentist appointment', 'Call off Friday’s budget meeting'],
    not: ['Was my appointment cancelled?', 'Cancel my registration'],
    fields: { ...which, extras: alsoAsked },
    find: { lookup: 'calendar', kind: 'personal', role: 'organizer' },
    rules: 'existing_appointment',
    ask: askWhich,
    defaults: {},
    affects: 'people_involved',
    button: 'Cancel appointment',
    confirm: 'Nothing changes until you press Cancel appointment.',
    undo: null,
    verify: 'getMyCalendarEvent',
    page: 'Calendar',
    needs: ['email'],
  },
  reply_to_invitation: {
    command: 'respondMyCalendarInvitation',
    does: 'answer an invitation to an appointment that someone else made',
    say: [
      'Accept the invitation to the budget meeting',
      'Say I can’t make it to the planning meeting on Friday',
    ],
    not: ['Who is coming to my meeting?', 'Accept the seat in the class'],
    fields: {
      ...which,
      response: {
        shape: z.enum(invitationReplySchema.enum).nullable(),
        like: '"accepted" or "tentative" or "declined" or null',
        means: 'tentative for maybe; null when they do not say which',
      },
      extras: alsoAsked,
    },
    find: { lookup: 'calendar', kind: 'personal', role: 'invitee' },
    rules: 'existing_appointment',
    ask: { ...askWhich, response: 'How would you like to answer?' },
    defaults: {},
    affects: 'people_involved',
    button: 'Reply',
    confirm: 'Nothing is answered until you press your reply.',
    undo: 'respondMyCalendarInvitation',
    verify: 'getMyCalendarEvent',
    page: 'Calendar',
    needs: [],
  },
} as const satisfies Record<string, AskActionSkill>;

const namesOf = <List extends object>(list: List) =>
  Object.keys(list) as (keyof List)[];

export type AskSource = keyof typeof askLookups;
export const askSources = namesOf(askLookups);
export type AskActionKind = keyof typeof askActions;
export const askActionKinds = namesOf(askActions);

/** What the model proposes: the fields of one action, as its entry lists them. */
export type AskDraft<Kinds extends AskActionKind> = {
  [Kind in Kinds]: { kind: Kind } & {
    [
      Field in keyof (typeof askActions)[Kind]['fields']
    ]: (typeof askActions)[Kind]['fields'][Field] extends {
      shape: z.ZodType<infer Value>;
    }
      ? Value
      : never;
  };
}[Kinds];
export type AskDraftAction = AskDraft<AskActionKind>;

/** The actions that fit a record, by the person's part in it. */
export const actionsFor = (source: AskSource, kind: string, role: string) =>
  askActionKinds.filter((action) => {
    const { find }: AskActionSkill = askActions[action];
    return find?.lookup === source && find.kind === kind && find.role === role;
  });

/** An entry's fields as one exact shape: nothing more and nothing less. */
export const shapeOf = <Head extends z.ZodRawShape>(
  head: Head,
  { fields }: AskSkill,
) =>
  z.strictObject({
    ...head,
    ...Object.fromEntries(
      Object.entries(fields).map(([name, { shape }]) => [name, shape]),
    ),
  });

/** The same shape written out for the model. */
export const exampleOf = (head: string, { fields }: AskSkill) =>
  `{${[
    head,
    ...Object.entries(fields).map(([name, { like }]) => `"${name}":${like}`),
  ].join(',')}}`;

/** The module an operation's contract is filed under, in everyday words. */
const groups: Readonly<Record<string, string>> = {
  Workspaces: 'Calendar and work',
  Learning: 'Learning',
  People: 'People and records',
};
export const askGroup = (tag: string): string | undefined => groups[tag];
