import { loadEmailProvider } from './modules/communications/configuration.js';
import { settleAccountEmails } from './modules/identity/email-challenge.js';
import type { ChallengeDelivery } from './foundation/email-delivery.js';
import { randomUUID } from 'node:crypto';
import cors, { type FastifyCorsOptions } from '@fastify/cors';
import swagger from '@fastify/swagger';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyRequest,
} from 'fastify';
import { identityConfigured, proxyTrust, type Config } from './config.js';
import {
  createDatabase,
  emptyDatabase,
  type Database,
} from './foundation/database.js';
import {
  enterRequestSelection,
  readRequestSelection,
} from './foundation/context.js';
import {
  ApiError,
  sessionStateHeader,
  failureForLog,
} from './foundation/errors.js';
import { createRequestTotals } from './foundation/request-summary.js';
import {
  clientRefusal,
  protectionHeaders,
} from './foundation/http-protection.js';
import { uuidPattern, validationFields } from './foundation/http.js';
import {
  createIdentityVerifier,
  type IdentityVerifier,
} from './foundation/identity.js';
import { registerMaterialRoutes } from './modules/commerce/material-routes.js';
import { registerTutoringRoutes } from './modules/commerce/tutoring-routes.js';
import { registerCommerceRoutes } from './modules/commerce/routes.js';
import {
  registerResendReceiptRoute,
  loadResendReceiptTarget,
  type ResendReceiptTarget,
} from './modules/communications/receipt-route.js';
import { loadPaymentProvider } from './modules/commerce/payment-configuration.js';
import type { PaymentProvider } from './modules/commerce/payment-provider.js';
import {
  loadPaymentWebhookTarget,
  registerPaymentWebhookRoute,
  type PaymentWebhookTarget,
} from './modules/commerce/payment-webhook-route.js';
import { registerAnnouncementRoutes } from './modules/communications/announcement-routes.js';
import { registerPushRoutes } from './modules/communications/push-routes.js';
import { webPushSettings } from './modules/communications/web-push.js';
import { registerClassMessagingRoutes } from './modules/communications/class-messaging-routes.js';
import { registerInternalMessagingRoutes } from './modules/communications/internal-messaging-routes.js';
import { registerMessageTemplateRoutes } from './modules/communications/message-template-routes.js';
import { registerOrganizationAnnouncementRoutes } from './modules/communications/organization-announcement-routes.js';
import { registerPrivateMessagingRoutes } from './modules/communications/private-messaging-routes.js';
import { registerCommunicationsRoutes } from './modules/communications/routes.js';
import { registerConferenceRoutes } from './modules/conferences/routes.js';
import { registerMinorAccountRoutes } from './modules/people/minor-account-routes.js';
import { registerRecordConnectionRoutes } from './modules/people/record-connections.js';
import { registerShortcutRoutes } from './modules/people/shortcut-routes.js';
import { registerPeopleRoutes } from './modules/people/routes.js';
import { registerProgramInterestRoutes } from './modules/crm/program-interest-routes.js';
import { registerCrmRoutes } from './modules/crm/routes.js';
import { registerIdentityRoutes } from './modules/identity/routes.js';
import { registerSessionAdministrationRoutes } from './modules/identity/session-administration-routes.js';
import { registerAccountSelfServiceRoutes } from './modules/identity/account-self-service-routes.js';
import { registerProductActivityRoutes } from './modules/product-activity/routes.js';
import { createIdentityService } from './modules/identity/service.js';
import {
  registerFriendlySiteIdentityRoutes,
  registerOrganizationEventRoutes,
  registerOrganizationRoutes,
} from './modules/organization/routes.js';
import { registerInstructionRoutes } from './modules/instruction/routes.js';
import { registerLearningRoutes } from './modules/learning/routes.js';
import { registerStudyGroupRoutes } from './modules/study-groups/routes.js';
import { documentBrowserState } from './modules/files/document-browser.js';
import { registerFileUploadRoutes } from './modules/files/routes.js';
import { createFileUploadService } from './modules/files/service.js';
import { loadFileStorage } from './modules/files/configuration.js';
import type { FileScanner } from './modules/files/quarantine.js';
import { loadFileScanner } from './modules/files/clamav-scanner.js';
import { registerSiteComplianceFileRoutes } from './modules/files/site-compliance-files.js';
import { badgeSigning, type BadgeSigning } from './modules/files/open-badge.js';
import { registerOpenBadgeRoutes } from './modules/files/open-badge-routes.js';
import { registerOrganizationLogoRoutes } from './modules/files/organization-logo-files.js';
import type { FileStorage } from './modules/files/storage.js';
import { createLaunchConversationAssistant } from './launch-conversation-assistant.js';
import { registerWritingHelpRoutes } from './modules/ai/writing-help-routes.js';
import type { WritingAssistant } from './modules/ai/writing-help-service.js';
import { createAskProviders } from './ask-assistant.js';
import { createAskSources } from './ask-sources.js';
import { registerAskRoutes } from './modules/assistant/routes.js';
import type { AskProviders } from './modules/assistant/service.js';
import {
  createDocumentTextReader,
  createWritingAssistant,
} from './writing-help-assistant.js';
import type { LaunchConversationAssistant } from './modules/launch/conversation-service.js';
import { loadDomainProvider } from './modules/launch/domain-configuration.js';
import type { DomainProvider } from './modules/launch/domain-provider.js';
import { registerWebsiteHostRoutes } from './modules/launch/host-routes.js';
import { createWebsiteHost } from './website-host.js';
import type { SiteMediaSigner } from './modules/launch/contracts.js';
import { registerLaunchRoutes } from './modules/launch/routes.js';
import { registerCurriculumPlanImportRoutes } from './modules/programs/curriculum-plan-import-routes.js';
import { registerApplicationDocumentRoutes } from './modules/files/application-document-files.js';
import { registerMessageFileRoutes } from './modules/files/message-files.js';
import { registerRecognitionFileRoutes } from './modules/files/recognition-files.js';
import { registerMyDocumentRoutes } from './modules/files/my-documents.js';
import { registerLearnerRequestRoutes } from './modules/learning/learner-request-routes.js';
import { registerMyLearningRoutes } from './modules/learning/my-learning-routes.js';
import { registerCourseVersionRoutes } from './modules/programs/course-version-routes.js';
import { registerLessonContentRoutes } from './modules/programs/lesson-content-routes.js';
import { registerCoursePlannedWorkRoutes } from './modules/programs/planned-work-routes.js';
import { registerAssessmentResultRoutes } from './modules/learning/assessment-result-routes.js';
import { registerClassPlannedWorkRoutes } from './modules/learning/planned-work-routes.js';
import { registerPathwayRoutes } from './modules/programs/pathway-routes.js';
import { registerRecognitionRoutes } from './modules/programs/recognition-routes.js';
import { registerProgramSupportRoutes } from './modules/programs/program-support-routes.js';
import { registerApplicationReferenceRoutes } from './modules/programs/application-reference-routes.js';
import { registerRegistrationPolicyRoutes } from './modules/programs/registration-policy-routes.js';
import { registerAdmissionFollowUpRoutes } from './modules/programs/admission-follow-up-routes.js';
import { registerAdmissionRecordRoutes } from './modules/programs/admission-record-routes.js';
import { registerProgramsRoutes } from './modules/programs/routes.js';
import {
  loadResourceAccessKeys,
  type ResourceAccessKeys,
} from './foundation/resource-access.js';
import {
  registerClassSessionMeetingLaunchRoute,
  registerResourceGrantRoutes,
  registerResourceRoutes,
} from './modules/resources/routes.js';
import {
  loadPlatformVideo,
  type NativeLiveKitBinding,
} from './modules/resources/native-livekit-account.js';
import { loadRecordingStorageConfiguration } from './foundation/recording-storage.js';
import {
  IncompleteServiceSettings,
  ServiceSettingsError,
  type ServiceState,
} from './foundation/service-settings.js';
import { loadPlatformProvider } from './platform-assistant.js';
import { registerNativeMediaRoutes } from './modules/resources/native-media-routes.js';
import {
  loadNativeMediaWebhookTarget,
  registerNativeMediaWebhookRoute,
  type NativeMediaWebhookTarget,
} from './modules/resources/native-media-webhook-routes.js';
import {
  createRequestLimiter,
  defaultRequestLimits,
  isLimited,
  type RequestCaller,
  type RequestLimits,
} from './foundation/request-limits.js';
import { registerReportingRoutes } from './modules/reporting/routes.js';
import { registerSurveyRoutes } from './modules/surveys/routes.js';
import { registerSisRoutes } from './modules/sis/routes.js';
import { registerWorkspaceRoutes } from './modules/workspaces/routes.js';

const healthResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status'],
  properties: {
    status: { type: 'string', enum: ['ok'] },
    revision: { type: 'string', pattern: '^[a-f0-9]{40}$' },
  },
} as const;

/** The commit this process was built from, as the host reports it (Render
 * sets RENDER_GIT_COMMIT); absent when unknown. Lets a deploy check prove
 * which API revision is live. */
export function deployedRevision(
  environment: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const value = (
    environment['BECOMUNA_REVISION'] ?? environment['RENDER_GIT_COMMIT']
  )
    ?.trim()
    .toLowerCase();
  return value && /^[a-f0-9]{40}$/.test(value) ? value : undefined;
}

const readyResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'dependencies'],
  properties: {
    status: { type: 'string', enum: ['ready', 'unavailable'] },
    dependencies: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'state'],
        properties: {
          name: { type: 'string' },
          state: { type: 'string' },
        },
      },
    },
  },
} as const;

const errorSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['code', 'message', 'correlationId'],
  properties: {
    code: { type: 'string' },
    message: { type: 'string' },
    correlationId: { type: 'string' },
    details: { type: 'object', additionalProperties: true },
  },
} as const;

/** The email provider, or none while its settings are incomplete or invalid;
 * startup logs which. */
function emailProvider(env: NodeJS.ProcessEnv) {
  try {
    return loadEmailProvider(env);
  } catch {
    return undefined;
  }
}

function challengeDelivery(env = process.env): ChallengeDelivery | undefined {
  const from = env['AUTH_EMAIL_FROM']?.trim();
  const key = env['AUTH_EMAIL_CODE_SECRET'];
  if (!from || /[\r\n]/.test(from) || !key || key.trim().length < 32)
    return undefined;
  const provider = emailProvider(env);
  return provider ? { from, key, provider } : undefined;
}

/** Why email codes are off although they were meant to be on: a sender or
 * secret is set but the pair is incomplete or invalid, or no email provider
 * is configured. Undefined when they are on, or deliberately off. */
export function emailCodeConfigurationProblem(
  env = process.env,
): string | undefined {
  const from = env['AUTH_EMAIL_FROM']?.trim();
  const key =
    env['AUTH_EMAIL_CODE_SECRET']?.trim() && env['AUTH_EMAIL_CODE_SECRET'];
  if (!from && !key) return undefined;
  if (!from || /[\r\n]/.test(from)) {
    return 'AUTH_EMAIL_FROM is missing or invalid';
  }
  if (!key || key.trim().length < 32) {
    return 'AUTH_EMAIL_CODE_SECRET is missing or shorter than 32 characters';
  }
  if (!emailProvider(env)) return 'no email provider is configured';
  return undefined;
}

export interface AppOverrides {
  database?: Database;
  accountEmail?: ChallengeDelivery;
  verifier?: IdentityVerifier;
  resourceAccessKeys?: ResourceAccessKeys;
  fileStorage?: FileStorage;
  fileScanner?: FileScanner;
  resendReceiptTarget?: ResendReceiptTarget;
  paymentProvider?: PaymentProvider | null;
  paymentWebhookTarget?: PaymentWebhookTarget | null;
  nativeLiveKitBinding?: NativeLiveKitBinding | null;
  nativeMediaWebhookTarget?: NativeMediaWebhookTarget | null;
  /** Signs badges as Open Badges; read from the environment when unset. */
  badgeSigning?: BadgeSigning;
  /** VAPID public key; null turns web push off. Read from the environment when omitted. */
  webPushPublicKey?: string | null;
  /** Launch Studio's assistant; null turns it off. Read from the environment when omitted. */
  launchAssistant?: LaunchConversationAssistant | null;
  /** Writing help for staff; null turns it off. Read from the environment when omitted. */
  writingAssistant?: WritingAssistant | null;
  /** Ask's way to its providers. Read from the environment when omitted. */
  askProviders?: AskProviders;
  /** Connects sites' own domains; null turns it off. Read from the environment when omitted. */
  domainProvider?: DomainProvider | null;
  siteAddressDomain?: string;
  /** Requests a minute for one session and one address. */
  requestLimits?: RequestLimits;
  /** Where log lines go instead of standard output. */
  logStream?: { write(line: string): void };
  /** Called after each request that may have changed something. */
  afterWrite?: () => void;
}

export async function createApp(
  config: Config,
  overrides: AppOverrides = {},
): Promise<FastifyInstance> {
  const database =
    overrides.database ??
    (config.DATABASE_URL
      ? createDatabase({
          connectionString: config.DATABASE_URL,
          runtimeRole: config.RUNTIME_ROLE,
          appRole: config.APP_ROLE,
          poolMax: config.DB_POOL_MAX,
          allowOidcReadiness: identityConfigured(config),
          ...(config.DATABASE_NAME
            ? { databaseName: config.DATABASE_NAME }
            : {}),
        })
      : emptyDatabase());
  const verifier =
    overrides.verifier ??
    (identityConfigured(config)
      ? createIdentityVerifier({
          issuer: config.OIDC_ISSUER,
          audience: config.OIDC_AUDIENCE,
          jwksUri: config.OIDC_JWKS_URI,
        })
      : undefined);

  const configuredOrigins = config.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const corsOrigins =
    configuredOrigins.length > 0
      ? configuredOrigins
      : config.NODE_ENV === 'development'
        ? ['http://127.0.0.1:5173', 'http://localhost:5173']
        : [];
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      ...(overrides.logStream ? { stream: overrides.logStream } : {}),
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        'request.headers.authorization',
        'request.headers.cookie',
        'req.headers["x-becomuna-preview-token"]',
        'request.headers["x-becomuna-preview-token"]',
        'req.headers["x-becomuna-device"]',
        'request.headers["x-becomuna-device"]',
        'req.body.idToken',
        'request.body.idToken',
        'req.body.accessCode',
        'request.body.accessCode',
        'req.body.invitationCode',
        'request.body.invitationCode',
        'req.body.url',
        'request.body.url',
      ],
      serializers: {
        // The address a request was for, without the secret links in it.
        req: (request: FastifyRequest) => ({
          method: request.method,
          url: urlForLog(request.url),
          host: request.host,
          remoteAddress: request.ip,
          // How many addresses the proxies passed on: for a client that sends
          // none itself, this is the hop count TRUST_PROXY needs.
          forwardedHops: [request.headers['x-forwarded-for'] ?? []]
            .flat()
            .join(',')
            .split(',')
            .filter(Boolean).length,
          ...(request.socket.remotePort === undefined
            ? {}
            : { remotePort: request.socket.remotePort }),
        }),
      },
    },
    genReqId: () => randomUUID(),
    // request.ip is the client, not the proxy, for per-address limits.
    trustProxy: proxyTrust(config),
    ajv: { customOptions: { removeAdditional: false } },
  });

  // One line every five minutes for a log-based monitor to watch.
  const requestTotals = createRequestTotals();
  const reportRequests = () => {
    const summary = requestTotals.take();
    if (summary) app.log.info({ summary }, 'Request summary.');
  };
  const summaryTimer = setInterval(reportRequests, 5 * 60 * 1000);
  summaryTimer.unref();
  app.addHook('onRequest', (_request, _reply, done) => {
    requestTotals.observeWaiting(database.connections?.().waiting ?? 0);
    done();
  });
  app.addHook('onResponse', (request, reply, done) => {
    requestTotals.record(
      `${request.method} ${request.routeOptions.url ?? 'unmatched'}`,
      reply.statusCode,
      reply.elapsedTime,
    );
    done();
  });

  app.addHook('onClose', async () => {
    clearInterval(summaryTimer);
    reportRequests();
    // Codes already promised to someone finish submitting before exit.
    const unsent = await settleAccountEmails();
    if (unsent > 0) {
      app.log.warn(
        { unsent },
        'Account emails were still submitting at shutdown.',
      );
    }
    await database.close();
  });

  const appCors: FastifyCorsOptions = {
    origin: corsOrigins.length > 0 ? corsOrigins : false,
    credentials: false,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'authorization',
      'content-type',
      'idempotency-key',
      'x-becomuna-organization',
      'x-becomuna-operation',
      'x-becomuna-site',
      'x-request-id',
      'x-becomuna-preview-token',
      'x-becomuna-device',
    ],
    exposedHeaders: [sessionStateHeader, 'retry-after'],
    maxAge: 600,
  };
  // A site's own domain opens its public website, so any origin may use the
  // public website routes. They take no credential and show only what is public.
  const publicWebsiteCors: FastifyCorsOptions = {
    origin: '*',
    credentials: false,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['content-type', 'idempotency-key', 'x-request-id'],
    maxAge: 600,
  };
  await app.register(cors, {
    delegator: (request, callback) => {
      callback(
        null,
        request.url?.startsWith('/api/v1/public/websites/')
          ? publicWebsiteCors
          : appCors,
      );
    },
  });

  await app.register(swagger, {
    transform: ({ schema, url }) => {
      if (url.startsWith('/api/v1/') && !url.startsWith('/api/v1/health')) {
        return {
          url,
          schema: {
            ...schema,
            headers: schema.headers ?? {
              type: 'object',
              properties: {
                'x-becomuna-organization': {
                  type: 'string',
                  pattern: uuidPattern.source,
                },
                'x-becomuna-operation': {
                  type: 'string',
                  pattern: uuidPattern.source,
                },
                'x-becomuna-site': {
                  type: 'string',
                  pattern: uuidPattern.source,
                },
              },
            },
          },
        };
      }
      return { schema, url };
    },
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Becomuna API',
        version: '1.0.0',
        description:
          'API foundation. Reference workflows are the first application-consumable contracts.',
      },
      tags: [
        { name: 'Health', description: 'Process liveness and readiness' },
        { name: 'Identity', description: 'Session and represented context' },
        {
          name: 'Organization',
          description:
            'Organizations, sites, roles, networks, tags, and channel choices',
        },
        { name: 'Instruction', description: 'Classes, roster and schedule' },
        {
          name: 'Learning',
          description: 'Assignments, submissions and released grades',
        },
        { name: 'Conferences', description: 'Authorized conference booking' },
        {
          name: 'People',
          description:
            'The people a reader learns, teaches or cares with, and contact sharing',
        },
        {
          name: 'Files',
          description: 'Private file lifecycle and scoped resources',
        },
        {
          name: 'Commerce',
          description:
            'Purchases, settlement, fulfillment, entitlements, invoices and benefits',
        },
        {
          name: 'Communications',
          description:
            'Notifications, campaigns and controlled delivery decisions',
        },
        {
          name: 'CRM',
          description: 'Consented prospects and recruitment audiences',
        },
        { name: 'Surveys', description: 'Versioned survey collection' },
        {
          name: 'Reporting',
          description: 'Governed reporting observations and review',
        },
        {
          name: 'SIS',
          description: 'Institutional student, attendance and academic records',
        },
        {
          name: 'Workspaces',
          description:
            'Composed persona workspaces and audience-scoped dashboard content',
        },
        {
          name: 'Launch',
          description:
            'Site launch readiness, qualification, requirements, and publication',
        },
        {
          name: 'Programs',
          description:
            'Programs, offerings, curriculum, deployment, and enrollment',
        },
      ],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer' },
          resendWebhookSignature: {
            type: 'apiKey',
            in: 'header',
            name: 'svix-signature',
          },
          stripeWebhookSignature: {
            type: 'apiKey',
            in: 'header',
            name: 'stripe-signature',
          },
          livekitWebhookSignature: {
            type: 'apiKey',
            in: 'header',
            name: 'authorization',
            description:
              'LiveKit webhook JWT signed with the hosted project secret over the SHA-256 of the exact body.',
          },
          websitePreviewToken: {
            type: 'apiKey',
            in: 'header',
            name: 'x-becomuna-preview-token',
          },
        },
      },
    },
  });

  app.addHook('onRequest', async (request, reply) => {
    const suppliedRequestId = request.headers['x-request-id'];
    const requestId =
      typeof suppliedRequestId === 'string' &&
      /^[A-Za-z0-9._:-]{1,128}$/.test(suppliedRequestId)
        ? suppliedRequestId
        : request.id;
    request.id = requestId;
    reply.header('x-request-id', requestId);
    reply.headers(protectionHeaders);
    enterRequestSelection(readRequestSelection(request.headers));
  });

  const limiter = createRequestLimiter(
    overrides.requestLimits ?? defaultRequestLimits,
  );
  // A route open to everyone answers any credential, so proves nothing of one.
  const callerOf = (request: FastifyRequest): RequestCaller => ({
    address: request.ip,
    authorization: request.routeOptions.schema?.security?.some(
      (scheme) => 'bearerAuth' in scheme,
    )
      ? request.headers.authorization
      : undefined,
  });
  app.addHook('onRequest', (request, _reply, done) => {
    const seconds = isLimited(request.method, request.url)
      ? limiter.admit(callerOf(request))
      : undefined;
    if (seconds === undefined) return done();
    request.log.warn({ seconds }, 'Request limit reached');
    done(
      new ApiError(
        429,
        'rate_limited',
        'Too many requests. Wait a minute and try again.',
        undefined,
        { 'retry-after': String(seconds) },
      ),
    );
  });
  app.addHook('onResponse', (request, reply, done) => {
    if (reply.statusCode !== 429 && isLimited(request.method, request.url))
      limiter.answered(callerOf(request), reply.statusCode);
    done();
  });

  const afterChange = [() => overrides.afterWrite?.()];
  app.addHook('onResponse', async (request, reply) => {
    if (
      request.method !== 'GET' &&
      request.method !== 'OPTIONS' &&
      request.method !== 'HEAD' &&
      reply.statusCode < 400
    ) {
      for (const wake of afterChange) wake();
    }
  });

  /** Optional services by name. One whose settings are incomplete or invalid
   * is off and reported; it never stops sign-in or another service, and never
   * runs on a stand-in. */
  const services = new Map<string, ServiceState>();
  const optionalService = <T>(
    name: string,
    load: () => T | undefined,
  ): T | undefined => {
    try {
      const service = load();
      services.set(name, service ? 'configured' : 'not_configured');
      return service;
    } catch (error) {
      services.set(name, 'unavailable');
      // Any other error may repeat a value, so only its kind is logged.
      const problem =
        error instanceof ServiceSettingsError
          ? error.message
          : 'a setting is invalid';
      app.log.error(
        {
          service: name,
          problem,
          ...(error instanceof IncompleteServiceSettings
            ? { missing: error.missing }
            : {}),
        },
        'An optional service is off: fix its settings and restart.',
      );
      return undefined;
    }
  };

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof ApiError) {
      if (error.statusCode >= 500) {
        // The client sees a generic message; the log keeps the original
        // failure (SQLSTATE and stack) for diagnosis.
        request.log.error(
          { err: failureForLog(error.cause ?? error), code: error.code },
          'Request failed on the server',
        );
      } else if (
        error.statusCode === 422 &&
        error.cause instanceof Error &&
        !('code' in error.cause)
      ) {
        request.log.warn(
          { err: failureForLog(error.cause), code: error.code },
          'Request refused for a reason found on the server',
        );
      }
      if (error.headers) {
        void reply.headers(error.headers);
      }
      return reply.status(error.statusCode).send({
        code: error.code,
        message: error.message,
        correlationId: request.id,
        ...(error.details ? { details: error.details } : {}),
      });
    }
    if (error.validation) {
      request.log.warn({ error }, 'Request validation failed');
      const fields = validationFields(error);
      return reply.status(400).send({
        code: 'invalid_request',
        message: 'The request could not be validated.',
        correlationId: request.id,
        ...(fields ? { details: { fields } } : {}),
      });
    }
    if (error.statusCode === 429) {
      return reply.status(429).send({
        code: 'rate_limited',
        message: 'The request was rate limited.',
        correlationId: request.id,
      });
    }
    const refusal = clientRefusal(error.statusCode);
    if (refusal) {
      request.log.warn({ error }, 'Request refused');
      return reply.status(refusal.status).send({
        code: refusal.code,
        message: refusal.message,
        correlationId: request.id,
      });
    }
    request.log.error({ error }, 'Unhandled request failure');
    return reply.status(500).send({
      code: 'internal_error',
      message: 'An unexpected error occurred.',
      correlationId: request.id,
    });
  });

  app.get(
    '/api/v1/health/live',
    {
      logLevel: 'warn',
      schema: {
        operationId: 'getLiveness',
        summary: 'Report process liveness',
        tags: ['Health'],
        response: { 200: healthResponseSchema },
      },
    },
    () => {
      const revision = deployedRevision();
      return revision
        ? { status: 'ok' as const, revision }
        : { status: 'ok' as const };
    },
  );

  if (overrides.accountEmail) services.set('email', 'configured');
  else {
    const provider = optionalService('email', () => loadEmailProvider());
    const problem = emailCodeConfigurationProblem();
    // A provider that is off was reported just above.
    if (problem && (provider || services.get('email') === 'not_configured')) {
      services.set('email', 'unavailable');
      app.log.error(
        { problem },
        'Email sign-in codes are off: the configuration is incomplete',
      );
    }
  }
  const accountEmailWithLog = (): ChallengeDelivery | undefined => {
    const delivery = overrides.accountEmail ?? challengeDelivery();
    return delivery && { log: app.log, ...delivery };
  };

  // The public response stays generic; the reason goes to the log, once per
  // change, so a failing deploy names what is missing without repeating it
  // on every probe.
  let lastReadiness: string | undefined;
  const reportReadinessChange = (
    readiness: Awaited<ReturnType<Database['readiness']>>,
  ) => {
    const current = JSON.stringify(readiness);
    if (current === lastReadiness) return;
    lastReadiness = current;
    if (readiness.ok && readiness.awaitingMigrations) {
      app.log.warn(
        { readiness },
        'Readiness: ready; release-first migrations await application.',
      );
    } else if (readiness.ok) {
      app.log.info({ readiness }, 'Readiness: ready.');
    } else {
      app.log.warn({ readiness }, 'Readiness: unavailable.');
    }
  };

  // Read once: only a new build changes it.
  const documentFiles = documentBrowserState();

  const fileStorage = optionalService(
    'file_storage',
    () => overrides.fileStorage ?? loadFileStorage(),
  );
  // Without a scanner nothing uploaded becomes usable; only FILE_SCANNER_SKIP
  // accepts files unscanned.
  const fileScanner = optionalService(
    'file_scanner',
    () => overrides.fileScanner ?? loadFileScanner(fileStorage),
  );
  if (fileScanner?.skips) {
    app.log.warn(
      'File scanning is switched off: uploads are accepted without a malware check.',
    );
  }

  const stateOf = (name: string): ServiceState =>
    services.get(name) ?? 'not_configured';
  app.get(
    '/api/v1/health/ready',
    {
      // Asked every few seconds; the request summary still counts each one.
      logLevel: 'warn',
      schema: {
        operationId: 'getReadiness',
        summary: 'Report process readiness',
        description:
          'Readiness fails when the restricted database required for native authentication is unavailable or its migration ledger lacks a catalog migration, except trailing migrations the manifest marks release-first. OIDC verification is optional. Liveness does not call the database.',
        tags: ['Health'],
        response: {
          200: readyResponseSchema,
          503: readyResponseSchema,
          500: errorSchema,
        },
      },
    },
    async (_request, reply) => {
      const databaseReady = await database.readiness();
      reportReadinessChange(databaseReady);
      const dependencies = [
        { name: 'database', state: databaseReady.ok ? 'ready' : 'unavailable' },
        {
          name: 'identity',
          state: databaseReady.ok ? 'configured' : 'unavailable',
        },
        // Signing in with a password never depends on the external provider.
        {
          name: 'external_identity',
          state: verifier ? 'configured' : 'not_configured',
        },
        { name: 'native_media', state: stateOf('native_media') },
        { name: 'document_files', state: documentFiles },
        {
          name: 'file_storage',
          state: stateOf('file_storage'),
        },
        {
          name: 'file_scanner',
          state: fileScanner?.skips ? 'skipped' : stateOf('file_scanner'),
        },
        // Pages and forms work without it, so it never fails readiness.
        {
          name: 'website_inquiry_secret',
          state: config.WEBSITE_INQUIRY_SECRET
            ? 'configured'
            : 'not_configured',
        },
        ...[
          'meeting_recording',
          'email',
          'email_receipts',
          'web_push',
          'ai_assistant',
          'payments',
          'payment_webhook',
          'open_badges',
          'site_domains',
          'resource_access',
        ].map((name) => ({ name, state: stateOf(name) })),
      ];
      if (!databaseReady.ok) {
        return reply
          .status(503)
          .send({ status: 'unavailable' as const, dependencies });
      }
      return { status: 'ready' as const, dependencies };
    },
  );

  registerIdentityRoutes(
    app,
    createIdentityService(database, verifier, accountEmailWithLog()),
  );
  // Requires the account-session administration candidate SQL (migration
  // allocation pending on WS-00 #119).
  registerSessionAdministrationRoutes(app, database);
  registerAccountSelfServiceRoutes(app, database, accountEmailWithLog());
  registerProductActivityRoutes(app, database);
  const invitationEmail = accountEmailWithLog();
  registerOrganizationRoutes(
    app,
    database,
    verifier,
    invitationEmail && config.PUBLIC_APP_ORIGIN
      ? { delivery: invitationEmail, origin: config.PUBLIC_APP_ORIGIN }
      : undefined,
  );
  registerFriendlySiteIdentityRoutes(app, database);
  registerOrganizationEventRoutes(app, database);
  registerInstructionRoutes(app, database);
  registerLearningRoutes(app, database);
  registerStudyGroupRoutes(app, database);
  const signingResult = await Promise.allSettled([
    overrides.badgeSigning ?? badgeSigning(process.env),
  ]);
  const signing = optionalService('open_badges', () => {
    const [result] = signingResult;
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
  registerFileUploadRoutes(
    app,
    database,
    fileStorage,
    fileScanner,
    config.PUBLIC_APP_ORIGIN || undefined,
    signing,
  );
  registerOpenBadgeRoutes(app, database, signing);
  registerSiteComplianceFileRoutes(app, database, fileStorage, fileScanner);
  registerOrganizationLogoRoutes(app, database, fileStorage, fileScanner);
  registerAdmissionRecordRoutes(app, database);
  registerAdmissionFollowUpRoutes(app, database);
  registerRegistrationPolicyRoutes(app, database);
  registerPathwayRoutes(app, database);
  registerRecognitionRoutes(app, database);
  registerProgramSupportRoutes(app, database);
  registerApplicationReferenceRoutes(app, database);
  registerLessonContentRoutes(app, database);
  registerCourseVersionRoutes(app, database);
  registerCoursePlannedWorkRoutes(app, database);
  registerClassPlannedWorkRoutes(app, database);
  registerAssessmentResultRoutes(app, database);
  registerLearnerRequestRoutes(app, database);
  registerMyLearningRoutes(app, database);
  registerApplicationDocumentRoutes(app, database, fileStorage, fileScanner);
  registerRecognitionFileRoutes(app, database, fileStorage, fileScanner);
  registerMessageFileRoutes(app, database, fileStorage, fileScanner);
  registerMyDocumentRoutes(app, database);
  registerAskRoutes(
    app,
    database,
    overrides.askProviders ?? createAskProviders(),
    createAskSources(database),
    (service) => stateOf(service) === 'configured',
  );
  // Launch Studio and writing help share one provider and model; Ask reads
  // the keys alone.
  const assistantProvider = optionalService('ai_assistant', () =>
    loadPlatformProvider(),
  );
  registerWritingHelpRoutes(
    app,
    database,
    overrides.writingAssistant === undefined
      ? assistantProvider &&
          createWritingAssistant(
            assistantProvider.provider,
            assistantProvider.model,
          )
      : overrides.writingAssistant,
    fileStorage ? createDocumentTextReader(fileStorage) : undefined,
  );
  registerRecordConnectionRoutes(app, database);
  registerConferenceRoutes(app, database);
  registerPeopleRoutes(app, database);
  registerMinorAccountRoutes(app, database);
  registerShortcutRoutes(app, database);
  registerSisRoutes(app, database);
  registerWorkspaceRoutes(app, database);
  registerCommerceRoutes(
    app,
    database,
    optionalService('payments', () =>
      overrides.paymentProvider === undefined
        ? loadPaymentProvider(process.env)
        : (overrides.paymentProvider ?? undefined),
    ),
  );
  registerMaterialRoutes(app, database, fileStorage);
  registerTutoringRoutes(app, database);
  await registerPaymentWebhookRoute(
    app,
    optionalService('payment_webhook', () =>
      overrides.paymentWebhookTarget === undefined
        ? loadPaymentWebhookTarget(process.env)
        : (overrides.paymentWebhookTarget ?? undefined),
    ),
  );
  registerCommunicationsRoutes(app, database);
  registerClassMessagingRoutes(app, database);
  registerAnnouncementRoutes(app, database);
  registerOrganizationAnnouncementRoutes(app, database);
  registerMessageTemplateRoutes(app, database);
  registerPushRoutes(
    app,
    database,
    optionalService('web_push', () =>
      overrides.webPushPublicKey !== undefined
        ? overrides.webPushPublicKey
        : webPushSettings(process.env)?.publicKey,
    ) ?? null,
  );
  registerInternalMessagingRoutes(app, database);
  registerPrivateMessagingRoutes(app, database);
  const receiptTarget = optionalService(
    'email_receipts',
    () => overrides.resendReceiptTarget ?? loadResendReceiptTarget(process.env),
  );
  await registerResendReceiptRoute(app, receiptTarget);
  registerCrmRoutes(app, database);
  registerProgramInterestRoutes(app, database, config.PUBLIC_APP_ORIGIN);
  registerProgramsRoutes(app, database);
  registerCurriculumPlanImportRoutes(
    app,
    database,
    createFileUploadService(database, fileStorage, fileScanner),
  );
  registerSurveyRoutes(app, database);
  registerReportingRoutes(app, database);
  const signSiteMedia: SiteMediaSigner | undefined = fileStorage
    ? (object, expiresInSeconds) =>
        fileStorage.createDownload(object, expiresInSeconds)
    : undefined;
  registerLaunchRoutes(
    app,
    database,
    signSiteMedia,
    config.PUBLIC_APP_ORIGIN,
    overrides.launchAssistant === undefined
      ? assistantProvider &&
          createLaunchConversationAssistant(
            assistantProvider.provider,
            assistantProvider.model,
          )
      : overrides.launchAssistant,
    optionalService('site_domains', () =>
      overrides.domainProvider === undefined
        ? loadDomainProvider()
        : (overrides.domainProvider ?? undefined),
    ),
    overrides.siteAddressDomain ?? config.SITE_ADDRESS_DOMAIN,
    Boolean(config.WEBSITE_INQUIRY_SECRET),
  );
  if (!config.WEBSITE_INQUIRY_SECRET)
    app.log.warn(
      'WEBSITE_INQUIRY_SECRET is not set: each start signs website inquiry forms with a new key, so a restart refuses forms visitors have open. Set the same secret on every API instance.',
    );
  await registerWebsiteHostRoutes(
    app,
    createWebsiteHost(database, {
      publicAppOrigin: config.PUBLIC_APP_ORIGIN,
      inquirySecret: config.WEBSITE_INQUIRY_SECRET,
      signMedia: signSiteMedia,
    }),
    config.PUBLIC_APP_ORIGIN,
  );

  const resourceAccessKeys = optionalService(
    'resource_access',
    () => overrides.resourceAccessKeys ?? loadResourceAccessKeys(),
  );
  registerResourceRoutes(app, database, resourceAccessKeys);
  registerResourceGrantRoutes(app, database);
  registerClassSessionMeetingLaunchRoute(app, database, resourceAccessKeys);
  const platformVideo = optionalService('native_media', () =>
    overrides.nativeLiveKitBinding === undefined
      ? loadPlatformVideo()
      : (overrides.nativeLiveKitBinding ?? undefined),
  );
  // Recording storage that is not usable turns off recording, not video.
  const recording = optionalService('meeting_recording', () =>
    overrides.nativeLiveKitBinding === undefined
      ? loadRecordingStorageConfiguration()
      : overrides.nativeLiveKitBinding?.recording,
  );
  const nativeLiveKitBinding: NativeLiveKitBinding | undefined =
    platformVideo && {
      configuration: platformVideo.configuration,
      ...(recording ? { recording } : {}),
    };
  const nativeMediaWebhookTarget =
    overrides.nativeMediaWebhookTarget !== undefined
      ? (overrides.nativeMediaWebhookTarget ?? undefined)
      : overrides.nativeLiveKitBinding === undefined
        ? loadNativeMediaWebhookTarget(config, nativeLiveKitBinding, (error) =>
            app.log.error(
              { err: failureForLog(error) },
              'Online video work failed: rooms are not closed and recordings not followed until it succeeds. The API login needs the role becomuna_api_media.',
            ),
          )
        : undefined;
  afterChange.push(() => nativeMediaWebhookTarget?.wake?.());
  registerNativeMediaRoutes(app, database, nativeLiveKitBinding);
  await registerNativeMediaWebhookRoute(app, nativeMediaWebhookTarget);

  return app;
}

/** Path segments that are themselves a secret: whoever has the link may
 * read a calendar feed, answer an invitation or unsubscribe someone. */
const secretPath =
  /^(\/api\/v1\/public\/(?:calendar-feeds|campaign-unsubscribes|notification-unsubscribes|event-invitations|event-invitation-email-stops|application-references|program-invitations)\/)[^/?#]+/;
const secretQuery = /^(?:token|code|state|key|signature|secret)$/i;
/** What someone typed to find a person or record is not kept in the log. */
const searchPath = /^\/api\/v1\/me\/record-search$/;

/** A request address as the log keeps it: secret link segments and the
 * values of secret-looking query parameters are replaced. */
export function urlForLog(url: string): string {
  const [path = '', query] = url.split(/\?(.*)/s, 2);
  const kept = path.replace(secretPath, '$1[redacted]');
  if (query === undefined) return kept;
  const parameters = new URLSearchParams(query);
  for (const name of [...parameters.keys()]) {
    if (secretQuery.test(name) || (name === 'query' && searchPath.test(path)))
      parameters.set(name, '[redacted]');
  }
  return kept + '?' + parameters.toString();
}
