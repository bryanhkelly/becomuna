import type { ResourceResolution } from './resource-resolution.js';

export type MeetingProviderName = 'zoom' | 'teams' | 'google_meet' | 'native';

export interface MeetingCapabilities {
  externalLaunch: boolean;
  metadata: boolean;
  lifecycle: boolean;
  embeddedParticipation: boolean;
  recordingEvidence: boolean;
  participantEvidence: boolean;
}

export interface MeetingIdentity {
  provider: MeetingProviderName;
  providerAccount: string | null;
  externalKey: string;
}

export interface MeetingLaunch {
  meeting: MeetingIdentity;
  method: 'external';
  /** Release only after the consuming event's authorization check. */
  restrictedJoinUrl: string;
}

export interface MeetingProvider {
  readonly name: MeetingProviderName;
  readonly capabilities: Readonly<MeetingCapabilities>;
  resolveLaunch(resource: Readonly<ResourceResolution>): MeetingLaunch;
}

/** Link-only integration. No provider account or SDK capability is implied. */
export function createLinkMeetingProvider(
  name: Exclude<MeetingProviderName, 'native'>,
): MeetingProvider {
  return {
    name,
    capabilities: {
      externalLaunch: true,
      metadata: false,
      lifecycle: false,
      embeddedParticipation: false,
      recordingEvidence: false,
      participantEvidence: false,
    },
    resolveLaunch(resource) {
      if (
        resource.descriptor.provider !== name ||
        resource.descriptor.kind !== 'meeting'
      ) {
        throw new Error('Meeting resource does not match the provider');
      }
      return {
        meeting: {
          provider: name,
          providerAccount: null,
          externalKey: resource.descriptor.externalKey,
        },
        method: 'external',
        restrictedJoinUrl: resource.restrictedAccessUrl,
      };
    },
  };
}
