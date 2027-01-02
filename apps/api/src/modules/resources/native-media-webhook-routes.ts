import type { FastifyInstance } from 'fastify';
import type { Config } from '../../config.js';
import { createDatabase } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import { errorSchema } from '../../foundation/http.js';
import { createLiveKitEgressService } from '../../foundation/livekit-egress.js';
import { createLiveKitRoomService } from '../../foundation/livekit-room-service.js';
import { createRecordingStorage } from '../../foundation/recording-storage.js';
import type { NativeLiveKitBinding } from './native-livekit-account.js';
import {
  createNativeMediaEnforcementRepository,
  startNativeMediaEnforcement,
} from './native-media-enforcement.js';
import type { NativeMediaWebhookAccount } from './native-media-observation.js';
import {
  createNativeMeetingRecordingRepository,
  startNativeMeetingRecordingWorker,
} from './native-meeting-recording-worker.js';
import {
  createNativeMediaReceiptRepository,
  reconcileNativeMediaReceipt,
  type NativeMediaReceiptRepository,
} from './native-media-receipts.js';

const maxBodyBytes = 1024 * 1024;

export interface NativeMediaWebhookTarget {
  account: NativeMediaWebhookAccount;
  repository: NativeMediaReceiptRepository;
  /** A request may have closed a room or started a recording. */
  wake?: () => void;
  close?: () => Promise<void>;
}

/** Receives LiveKit's signed events and, in the same process, closes rooms and
 * removes participants once Becomuna's records say they must no longer be live
 * (0168) and, where recording storage is configured, follows, stops and
 * expires recordings (0174). The API login takes the role becomuna_api_media
 * for it, on its own small pool (0318). Without a database the callback
 * answers 503 and records nothing. */
export function loadNativeMediaWebhookTarget(
  config: Pick<Config, 'DATABASE_URL' | 'DATABASE_NAME' | 'RUNTIME_ROLE'>,
  binding: NativeLiveKitBinding | undefined,
  onError?: (error: unknown) => void,
): NativeMediaWebhookTarget | undefined {
  if (!binding || !config.DATABASE_URL) return undefined;
  const database = createDatabase({
    connectionString: config.DATABASE_URL,
    runtimeRole: config.RUNTIME_ROLE,
    appRole: 'becomuna_api_media',
    poolMax: 2,
    ...(config.DATABASE_NAME ? { databaseName: config.DATABASE_NAME } : {}),
  });
  const options = onError ? { onError } : {};
  const enforcement = startNativeMediaEnforcement(
    createNativeMediaEnforcementRepository(database),
    createLiveKitRoomService(binding.configuration),
    options,
  );
  const recordings = binding.recording
    ? startNativeMeetingRecordingWorker(
        createNativeMeetingRecordingRepository(database),
        createLiveKitEgressService(binding.configuration),
        createRecordingStorage(binding.recording),
        options,
      )
    : undefined;
  return {
    account: {
      signingKey: {
        apiKey: binding.configuration.apiKey,
        apiSecret: binding.configuration.apiSecret,
      },
    },
    repository: createNativeMediaReceiptRepository(database),
    wake: () => {
      enforcement.nudge();
      recordings?.nudge();
    },
    close: async () => {
      await enforcement.stop();
      await recordings?.stop();
      await database.close();
    },
  };
}

/** The endpoint never accepts a tenant or account identifier from the
 * payload, path or query: the stored room a signed event names scopes it. */
export async function registerNativeMediaWebhookRoute(
  app: FastifyInstance,
  target: NativeMediaWebhookTarget | undefined,
): Promise<void> {
  // Scope the raw-body parser to the provider callback. Do not change the
  // existing JSON parser or consume a body before signature verification.
  await app.register((scope, _options, done) => {
    scope.addContentTypeParser(
      'application/webhook+json',
      { parseAs: 'buffer', bodyLimit: maxBodyBytes },
      (_request, body, callback) => callback(null, body),
    );
    scope.addHook('onClose', async () => {
      await target?.close?.();
    });
    scope.post<{ Body: Buffer }>(
      '/api/v1/provider-callbacks/livekit',
      {
        bodyLimit: maxBodyBytes,
        schema: {
          operationId: 'receiveNativeMediaObservation',
          tags: ['Resources'],
          security: [{ livekitWebhookSignature: [] }],
          summary: 'Receive a signed LiveKit room or participant event',
          description:
            'The exact request bytes and the LiveKit Authorization JWT authenticate the provider callback. Not an end-user operation.',
          response: {
            204: { type: 'null' },
            401: errorSchema,
            404: errorSchema,
            409: errorSchema,
            415: errorSchema,
            503: errorSchema,
          },
        },
      },
      async (request, reply) => {
        reply.header('Cache-Control', 'private, no-store');
        if (!target) {
          throw new ApiError(
            503,
            'unavailable',
            'Media callbacks are unavailable.',
          );
        }
        if (!Buffer.isBuffer(request.body)) {
          throw new ApiError(
            415,
            'unsupported_media_type',
            'Media callbacks use application/webhook+json.',
          );
        }
        await reconcileNativeMediaReceipt(
          target.repository,
          request.body,
          request.headers.authorization,
          target.account,
        ).catch((error: unknown) => {
          // The caller is told only that it was refused; the log says why.
          if (error instanceof ApiError && error.cause instanceof Error)
            request.log.warn(
              { reason: error.cause.message },
              'LiveKit callback refused',
            );
          throw error;
        });
        return reply.code(204).send();
      },
    );
    done();
  });
}
