import {
  loadLiveKitConfiguration,
  type LiveKitConfiguration,
} from '../../foundation/livekit.js';
import type { RecordingStorageConfiguration } from '../../foundation/recording-storage.js';

/**
 * The platform's one LiveKit project, which every organization's rooms use.
 * An organization turns online video on for itself; its account record, rooms,
 * usage cap and recordings stay its own. Credentials stay in hosting secrets.
 */
export interface NativeLiveKitBinding {
  configuration: LiveKitConfiguration;
  /** Where organizers' recordings are stored; absent, nobody can record. */
  recording?: RecordingStorageConfiguration;
}

/** Video from the platform's LiveKit settings; none when they are not set. */
export function loadPlatformVideo(
  environment: NodeJS.ProcessEnv = process.env,
): NativeLiveKitBinding | undefined {
  const configuration = loadLiveKitConfiguration(environment);
  return configuration && { configuration };
}
