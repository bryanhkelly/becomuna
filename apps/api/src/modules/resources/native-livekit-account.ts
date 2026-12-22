import {
  loadLiveKitConfiguration,
  type LiveKitConfiguration,
} from '../../foundation/livekit.js';
import {
  loadRecordingStorageConfiguration,
  type RecordingStorageConfiguration,
} from '../../foundation/recording-storage.js';
import type { NativeLiveKitAccountResolver } from './native-meeting-join.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The hosted LiveKit project and the one organization and provider
 * connection it serves. Credentials stay in hosting secret configuration. */
export interface NativeLiveKitBinding {
  ownerOrganizationId: string;
  providerConnectionId: string;
  configuration: LiveKitConfiguration;
  /** Where organizers' recordings are stored; absent, nobody can record. */
  recording?: RecordingStorageConfiguration;
}

/**
 * Explicit single-project hosting binding. Credentials are never a default
 * for another provider connection or organization. A multi-project resolver
 * can implement the same interface without changing the join contract.
 */
export function loadNativeLiveKitBinding(
  environment: NodeJS.ProcessEnv = process.env,
): NativeLiveKitBinding | undefined {
  const configuration = loadLiveKitConfiguration(environment);
  const ownerOrganizationId = environment['LIVEKIT_OWNER_ORGANIZATION_ID'];
  const providerConnectionId = environment['LIVEKIT_PROVIDER_CONNECTION_ID'];
  const recording = loadRecordingStorageConfiguration(environment);
  if (
    configuration === undefined &&
    ownerOrganizationId === undefined &&
    providerConnectionId === undefined
  ) {
    if (recording) {
      throw new Error('Recording storage requires the LiveKit account binding');
    }
    return undefined;
  }
  if (
    !configuration ||
    !ownerOrganizationId ||
    !uuid.test(ownerOrganizationId) ||
    !providerConnectionId ||
    !uuid.test(providerConnectionId)
  ) {
    throw new Error('LiveKit account binding is incomplete or invalid');
  }
  return {
    ownerOrganizationId: ownerOrganizationId.toLowerCase(),
    providerConnectionId: providerConnectionId.toLowerCase(),
    configuration,
    ...(recording ? { recording } : {}),
  };
}

export function nativeLiveKitAccountResolver(
  binding: NativeLiveKitBinding,
): NativeLiveKitAccountResolver {
  return (scope) =>
    Promise.resolve(
      scope.ownerOrganizationId === binding.ownerOrganizationId &&
        scope.providerConnectionId === binding.providerConnectionId
        ? binding
        : undefined,
    );
}

export function loadNativeLiveKitAccountResolver(
  environment: NodeJS.ProcessEnv = process.env,
): NativeLiveKitAccountResolver | undefined {
  const binding = loadNativeLiveKitBinding(environment);
  return binding ? nativeLiveKitAccountResolver(binding) : undefined;
}
