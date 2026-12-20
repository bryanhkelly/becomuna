import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  HookHandlerDoneFunction,
} from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { ChallengeDelivery } from './email-challenge.js';
import {
  createAccountSelfServiceService,
  type PersonalInformationUpdate,
  type PreferencesUpdate,
} from './account-self-service-service.js';

const tags = ['Identity'];
const security = [{ bearerAuth: [] }];
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  429: errorSchema,
  500: errorSchema,
  503: errorSchema,
} as const;

function noStore(
  _request: FastifyRequest,
  reply: FastifyReply,
  done: HookHandlerDoneFunction,
) {
  reply.header('Cache-Control', 'no-store');
  done();
}

const nullableString = { type: 'string', nullable: true } as const;
const instantSchema = { type: 'string' } as const;
const personName = {
  type: 'string',
  minLength: 1,
  maxLength: 80,
  pattern: '^\\S(.*\\S)?$',
} as const;
const email = { type: 'string', format: 'email', maxLength: 254 } as const;
const code = { type: 'string', pattern: '^[0-9]{8}$', maxLength: 8 } as const;

const personalInformationSchema = recordSchemaOf({
  givenName: { type: 'string' },
  familyName: { type: 'string' },
  preferredName: nullableString,
  phone: nullableString,
  email: {
    ...nullableString,
    description:
      'The sign-in email, or the verified email for an account that signs in elsewhere.',
  },
  hasPassword: { type: 'boolean' },
  pendingEmailChange: {
    ...recordSchemaOf({ email: { type: 'string' }, expiresAt: instantSchema }),
    nullable: true,
  },
});

const dateFormat = {
  type: 'string',
  enum: ['locale', 'month-day-year', 'day-month-year', 'year-month-day'],
  description: "'locale' follows the language's convention.",
} as const;
const hourCycle = {
  type: 'string',
  enum: ['locale', '12', '24'],
  description: "'locale' follows the language's convention.",
} as const;
const theme = { type: 'string', enum: ['system', 'light', 'dark'] } as const;
const density = { type: 'string', enum: ['comfortable', 'compact'] } as const;
const accessibilityFields = {
  reduceMotion: { type: 'boolean' },
  largerText: { type: 'boolean' },
  highContrast: { type: 'boolean' },
  underlineLinks: { type: 'boolean' },
} as const;
const appearanceFields = { theme, density } as const;
const locale = {
  type: 'string',
  minLength: 2,
  maxLength: 35,
  pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$',
  description: 'BCP 47 language tag, for example en-US.',
} as const;
const timeZone = {
  type: 'string',
  minLength: 1,
  maxLength: 64,
  nullable: true,
  description:
    'IANA time zone, for example America/Chicago; null follows the device.',
} as const;

const preferencesSchema = recordSchemaOf({
  locale: { type: 'string' },
  timeZone: nullableString,
  dateFormat,
  hourCycle,
  accessibility: recordSchemaOf(accessibilityFields),
  appearance: recordSchemaOf(appearanceFields),
  syncAppearance: {
    type: 'boolean',
    description:
      'When true the appearance follows the account on every device; when false each device keeps its own.',
  },
  stored: {
    type: 'boolean',
    description:
      'False until the person saves preferences; the values are then the defaults.',
  },
  updatedAt: nullableString,
});

const twoStepSchema = recordSchemaOf({
  enabled: { type: 'boolean' },
  method: { type: 'string', enum: ['email_otp'] },
  enabledAt: nullableString,
  available: {
    type: 'boolean',
    description:
      'Whether the account has a password for two-step verification to protect.',
  },
  destination: {
    ...nullableString,
    description: 'The masked email that receives the codes.',
  },
});

const closureSchema = recordSchemaOf({
  state: { type: 'string', enum: ['none', 'scheduled'] },
  closure: {
    ...recordSchemaOf({
      id: uuidSchema,
      requestedAt: instantSchema,
      scheduledFor: instantSchema,
    }),
    nullable: true,
  },
});

const exportSchema = recordSchemaOf({
  format: { type: 'string', enum: ['becomuna.account-export.v1'] },
  exportedAt: instantSchema,
  complete: {
    type: 'boolean',
    description:
      'False when a list was longer than the export reads (5,000 rows).',
  },
  account: recordSchemaOf({ accountId: uuidSchema, personId: uuidSchema }),
  personalInformation: personalInformationSchema,
  preferences: { ...preferencesSchema, nullable: true },
  twoStepVerification: { ...twoStepSchema, nullable: true },
  accountClosure: closureSchema,
  notifications: recordSchemaOf({
    quietHours: {
      ...recordSchemaOf({
        startsAt: { type: 'string' },
        endsAt: { type: 'string' },
        timeZone: { type: 'string' },
        updatedAt: instantSchema,
      }),
      nullable: true,
    },
    digest: {
      ...recordSchemaOf({
        cadence: { type: 'string' },
        sendAt: { type: 'string' },
        weekday: { type: 'integer', nullable: true },
        timeZone: { type: 'string' },
        updatedAt: instantSchema,
      }),
      nullable: true,
    },
    channelChoices: {
      type: 'array',
      items: recordSchemaOf({
        id: uuidSchema,
        channel: { type: 'string' },
        purpose: { type: 'string' },
        state: { type: 'string' },
      }),
    },
  }),
  participation: recordSchemaOf({
    classes: {
      type: 'array',
      items: recordSchemaOf({
        id: uuidSchema,
        classId: uuidSchema,
        title: { type: 'string' },
        state: { type: 'string' },
        creditMode: { type: 'string' },
        deliveryMode: { type: 'string' },
        startsAt: nullableString,
        endsAt: nullableString,
      }),
    },
    events: {
      type: 'array',
      items: recordSchemaOf({
        id: uuidSchema,
        eventId: uuidSchema,
        title: { type: 'string' },
        registrationState: { type: 'string' },
        organizationName: { type: 'string' },
        startsAt: instantSchema,
        endsAt: instantSchema,
        timezone: { type: 'string' },
      }),
    },
  }),
  purchases: recordSchemaOf({
    invoices: {
      type: 'array',
      items: recordSchemaOf({
        id: uuidSchema,
        currency: { type: 'string' },
        state: { type: 'string' },
        issuedAt: nullableString,
        total: { type: 'string' },
        outstanding: { type: 'string' },
      }),
    },
    entitlements: {
      type: 'array',
      items: recordSchemaOf({
        id: uuidSchema,
        title: { type: 'string' },
        state: { type: 'string' },
        validFrom: nullableString,
        validTo: nullableString,
      }),
    },
  }),
  activity: {
    type: 'array',
    items: recordSchemaOf({
      id: uuidSchema,
      sessionId: { ...uuidSchema, nullable: true },
      kind: { type: 'string' },
      pageId: { type: 'string' },
      actionId: nullableString,
      receivedAt: instantSchema,
    }),
  },
  security: recordSchemaOf({
    sessions: {
      type: 'array',
      items: recordSchemaOf({
        id: uuidSchema,
        authenticationMethod: { type: 'string' },
        authenticatedAt: instantSchema,
        lastRecordedActivityAt: instantSchema,
        expiresAt: instantSchema,
        current: { type: 'boolean' },
      }),
    },
    devices: {
      type: 'array',
      items: recordSchemaOf({
        id: uuidSchema,
        label: nullableString,
        firstSeenAt: instantSchema,
        lastSeenAt: instantSchema,
        current: { type: 'boolean' },
      }),
    },
  }),
});

/** The signed-in person's own account settings. Each route needs the
 * person's own self context; a delegated or represented context answers 403
 * `context_required`. Sensitive changes answer 403 `confirmation_required`
 * until the session is confirmed (`confirmCurrentSession`). */
export function registerAccountSelfServiceRoutes(
  app: FastifyInstance,
  database: Database,
  delivery: ChallengeDelivery | undefined,
): void {
  const service = createAccountSelfServiceService(database, delivery);
  const credential = (request: FastifyRequest) =>
    bearerCredential(request.headers.authorization);

  app.get(
    '/api/v1/me/personal-information',
    {
      onRequest: noStore,
      schema: {
        operationId: 'getMyPersonalInformation',
        tags,
        security,
        response: { 200: personalInformationSchema, ...errors },
      },
    },
    (request) => service.personalInformation(credential(request)),
  );

  app.put<{ Body: PersonalInformationUpdate }>(
    '/api/v1/me/personal-information',
    {
      onRequest: noStore,
      schema: {
        operationId: 'updateMyPersonalInformation',
        tags,
        security,
        description:
          'Replaces the name, preferred name and phone. An omitted or null preferred name or phone removes it. The sign-in email changes through requestMyEmailChange.',
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['givenName', 'familyName'],
          properties: {
            givenName: personName,
            familyName: personName,
            preferredName: { ...personName, nullable: true },
            phone: {
              type: 'string',
              maxLength: 32,
              nullable: true,
              pattern: '^\\+?\\(?[0-9][0-9 ().-]{5,30}[0-9]$',
              description:
                'Digits with optional +, spaces, dots, dashes and parentheses; 7–15 digits.',
            },
          },
        },
        response: { 200: personalInformationSchema, ...errors },
      },
    },
    (request) =>
      service.updatePersonalInformation(credential(request), request.body),
  );

  app.post<{ Body: { email: string } }>(
    '/api/v1/me/email-change',
    {
      onRequest: noStore,
      schema: {
        operationId: 'requestMyEmailChange',
        tags,
        security,
        description:
          'Sends a one-time code to the new address. Needs a recent session confirmation. An address another account uses is refused (409).',
        body: recordSchemaOf({ email }),
        response: {
          202: recordSchemaOf({
            emailChangeId: uuidSchema,
            email: { type: 'string' },
            expiresAt: instantSchema,
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      reply
        .status(202)
        .send(
          await service.requestEmailChange(
            credential(request),
            request.body.email,
          ),
        ),
  );

  app.post<{ Body: { emailChangeId: string; code: string } }>(
    '/api/v1/me/email-change/confirmation',
    {
      onRequest: noStore,
      schema: {
        operationId: 'confirmMyEmailChange',
        tags,
        security,
        description:
          'Redeems the code sent to the new address and makes it the sign-in email. The previous address is told.',
        body: recordSchemaOf({ emailChangeId: uuidSchema, code }),
        response: { 200: personalInformationSchema, ...errors },
      },
    },
    (request) =>
      service.confirmEmailChange(
        credential(request),
        request.body.emailChangeId,
        request.body.code,
      ),
  );

  app.post<{
    Body: {
      currentPassword?: string;
      newPassword: string;
      signOutOtherSessions?: boolean;
    };
  }>(
    '/api/v1/me/password',
    {
      onRequest: noStore,
      schema: {
        operationId: 'changeMyPassword',
        tags,
        security,
        description:
          'Changes the password. currentPassword is required when the account has one; an account without one sets its first password after a recent session confirmation. Other sessions are signed out unless signOutOtherSessions is false.',
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['newPassword'],
          properties: {
            currentPassword: { type: 'string', minLength: 1, maxLength: 256 },
            newPassword: { type: 'string', minLength: 12, maxLength: 256 },
            signOutOtherSessions: { type: 'boolean', default: true },
          },
        },
        response: {
          200: recordSchemaOf({
            changed: { type: 'boolean', enum: [true] },
            signedOutSessions: { type: 'integer', minimum: 0 },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.changePassword(credential(request), request.body, request.ip),
  );

  app.get(
    '/api/v1/me/two-step-verification',
    {
      onRequest: noStore,
      schema: {
        operationId: 'getMyTwoStepVerification',
        tags,
        security,
        response: { 200: twoStepSchema, ...errors },
      },
    },
    (request) => service.twoStepVerification(credential(request)),
  );

  app.put<{ Body: { enabled: boolean } }>(
    '/api/v1/me/two-step-verification',
    {
      onRequest: noStore,
      schema: {
        operationId: 'setMyTwoStepVerification',
        tags,
        security,
        description:
          'Turns two-step verification on or off. Needs a recent session confirmation; turning it on needs a password. While on, password sign-in answers 401 two_step_required with a challenge and createTwoStepSession finishes it.',
        body: recordSchemaOf({ enabled: { type: 'boolean' } }),
        response: { 200: twoStepSchema, ...errors },
      },
    },
    (request) =>
      service.setTwoStepVerification(credential(request), request.body.enabled),
  );

  app.get(
    '/api/v1/me/preferences',
    {
      onRequest: noStore,
      schema: {
        operationId: 'getMyPreferences',
        tags,
        security,
        description:
          'The stored preferences, or the defaults when none are stored.',
        response: { 200: preferencesSchema, ...errors },
      },
    },
    (request) => service.preferences(credential(request)),
  );

  app.put<{ Body: PreferencesUpdate }>(
    '/api/v1/me/preferences',
    {
      onRequest: noStore,
      schema: {
        operationId: 'updateMyPreferences',
        tags,
        security,
        description:
          'Changes the preferences named in the body; the others keep their current value.',
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            locale,
            timeZone,
            dateFormat,
            hourCycle,
            accessibility: {
              type: 'object',
              additionalProperties: false,
              minProperties: 1,
              properties: accessibilityFields,
            },
            appearance: {
              type: 'object',
              additionalProperties: false,
              minProperties: 1,
              properties: appearanceFields,
            },
            syncAppearance: { type: 'boolean' },
          },
        },
        response: { 200: preferencesSchema, ...errors },
      },
    },
    (request) => service.updatePreferences(credential(request), request.body),
  );

  const nullableId = { ...uuidSchema, nullable: true } as const;
  const mySites = recordSchemaOf({
    items: {
      type: 'array',
      maxItems: 200,
      items: recordSchemaOf({
        siteId: uuidSchema,
        siteName: { type: 'string' },
        status: { type: 'string', enum: ['draft', 'active'] },
        organizationId: uuidSchema,
        organizationName: { type: 'string' },
        operationId: nullableId,
        openLaunchId: nullableId,
        launchCompleted: { type: 'boolean' },
      }),
    },
  });
  app.get(
    '/api/v1/me/sites',
    {
      onRequest: noStore,
      schema: {
        operationId: 'listMySites',
        tags,
        security,
        description:
          'The draft and active sites the person can manage, in every organization where they hold a role, each with its current operation and its open launch. Sites with an open launch come first, then sites never launched, then the rest, the most recently started first.',
        response: { 200: mySites, ...errors },
      },
    },
    (request) => service.sites(credential(request)),
  );

  const launchStudioMode = recordSchemaOf({
    mode: { type: 'string', enum: ['forms', 'assistant'] },
  });
  app.get(
    '/api/v1/me/launch-studio-mode',
    {
      onRequest: noStore,
      schema: {
        operationId: 'getMyLaunchStudioMode',
        tags,
        security,
        description:
          'How the person prefers to work in Launch Studio. Forms until they choose the assistant.',
        response: { 200: launchStudioMode, ...errors },
      },
    },
    (request) => service.launchStudioMode(credential(request)),
  );

  app.put<{ Body: { mode: 'forms' | 'assistant' } }>(
    '/api/v1/me/launch-studio-mode',
    {
      onRequest: noStore,
      schema: {
        operationId: 'setMyLaunchStudioMode',
        tags,
        security,
        description: 'Saves how the person prefers to work in Launch Studio.',
        body: launchStudioMode,
        response: { 200: launchStudioMode, ...errors },
      },
    },
    (request) =>
      service.setLaunchStudioMode(credential(request), request.body.mode),
  );

  app.get(
    '/api/v1/me/data-export',
    {
      onRequest: noStore,
      schema: {
        operationId: 'exportMyData',
        tags,
        security,
        description:
          'Downloads the signed-in person’s own data as one JSON document: personal information, preferences, notification choices, participation, recorded activity, invoices and entitlements, and sessions and devices. Each download is recorded.',
        response: { 200: exportSchema, ...errors },
      },
    },
    async (request, reply) => {
      const document = await service.dataExport(credential(request));
      return reply
        .header(
          'Content-Disposition',
          `attachment; filename="becomuna-account-export-${document.exportedAt.slice(0, 10)}.json"`,
        )
        .send(document);
    },
  );

  app.get(
    '/api/v1/me/account-closure',
    {
      onRequest: noStore,
      schema: {
        operationId: 'getMyAccountClosure',
        tags,
        security,
        response: { 200: closureSchema, ...errors },
      },
    },
    (request) => service.closure(credential(request)),
  );

  app.post(
    '/api/v1/me/account-closure',
    {
      onRequest: noStore,
      schema: {
        operationId: 'requestMyAccountClosure',
        tags,
        security,
        description:
          'Schedules closing the account 30 days from now. Needs a recent session confirmation. A pending request is returned unchanged (200); a new one answers 201.',
        response: {
          200: closureSchema,
          201: closureSchema,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const { created, ...view } = await service.requestClosure(
        credential(request),
      );
      return reply.status(created ? 201 : 200).send(view);
    },
  );

  app.delete(
    '/api/v1/me/account-closure',
    {
      onRequest: noStore,
      schema: {
        operationId: 'cancelMyAccountClosure',
        tags,
        security,
        description: 'Cancels a scheduled closure during its grace period.',
        response: { 200: closureSchema, ...errors },
      },
    },
    (request) => service.cancelClosure(credential(request)),
  );
}
