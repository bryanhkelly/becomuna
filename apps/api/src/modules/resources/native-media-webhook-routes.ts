import type { FastifyInstance } from 'fastify';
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
import { nativeMediaWorkerTarget } from './native-media-worker-configuration.js';

const maxBodyBytes = 1024 * 1024;

export interface NativeMediaWebhookTarget {
  account: NativeMediaWebhookAccount;
  repository: NativeMediaReceiptRepository;
  close?: () => Promise<void>;
}

/** Receipts need the hosting binding and the restricted worker database;
 * without either the callback answers 503 and records nothing. The same
 * worker closes rooms and removes participants at LiveKit once Becomuna's
 * records say they must no longer be live (0168) and, where recording
 * storage is configured, follows, stops and expires recordings (0174). */
export function loadNativeMediaWebhookTarget(
  environment: NodeJS.ProcessEnv,
  binding: NativeLiveKitBinding | undefined,
): NativeMediaWebhookTarget | undefined {
  if (environment['BECOMUNA_LIVEKIT_RECEIPTS_ENABLED'] !== '1') {
    return undefined;
  }
  if (!binding) {
    throw new Error('LiveKit receipts require the LiveKit account binding');
  }
  const database = createDatabase(nativeMediaWorkerTarget(environment));
  const enforcement = startNativeMediaEnforcement(
    createNativeMediaEnforcementRepository(
      database,
      binding.providerConnectionId,
    ),
    createLiveKitRoomService(binding.configuration),
  );
  const recordings = binding.recording
    ? startNativeMeetingRecordingWorker(
        createNativeMeetingRecordingRepository(
          database,
          binding.providerConnectionId,
        ),
        createLiveKitEgressService(binding.configuration),
        createRecordingStorage(binding.recording),
      )
    : undefined;
  return {
    account: {
      ownerOrganizationId: binding.ownerOrganizationId,
      providerConnectionId: binding.providerConnectionId,
      signingKey: {
        apiKey: binding.configuration.apiKey,
        apiSecret: binding.configuration.apiSecret,
      },
    },
    repository: createNativeMediaReceiptRepository(database),
    close: async () => {
      await enforcement.stop();
      await recordings?.stop();
      await database.close();
    },
  };
}

/** The endpoint never accepts a tenant or account identifier from the
 * payload, path or query: the configured binding scopes every receipt. */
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
        );
        return reply.code(204).send();
      },
    );
    done();
  });
}
