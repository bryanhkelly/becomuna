import { AiJobError, type VerifiedAiJobAuthority } from './job-contracts.js';
import type { AiJobDefinition } from './job-registry.js';
import type { AiProviderRegistration } from './provider-registry.js';

export interface AiRoutingPolicy {
  version: string;
  platformProviders: readonly string[];
  jobProviderOrder: Readonly<Record<string, readonly string[]>>;
  approvedRegions: readonly string[];
}

export type AiRouteExclusionCode =
  | 'platform_provider_denied'
  | 'institution_provider_denied'
  | 'tenant_connection_denied'
  | 'provider_inactive'
  | 'provider_unhealthy'
  | 'credentials_unavailable'
  | 'capability_mismatch'
  | 'output_profile_mismatch'
  | 'execution_mode_mismatch'
  | 'output_limit_mismatch'
  | 'context_limit_mismatch'
  | 'destination_denied'
  | 'region_denied';

export interface AiRouteExclusion {
  providerId: string;
  connectionId: string;
  model: string;
  reasons: readonly AiRouteExclusionCode[];
}

export interface AiRouteDecision {
  selected: AiProviderRegistration;
  policyVersion: string;
  jobKey: string;
  exclusions: readonly AiRouteExclusion[];
}

function capabilityFor(
  provider: AiProviderRegistration,
  definition: AiJobDefinition,
) {
  return provider.capabilities.find(
    (capability) =>
      capability.capability === definition.requirements.capability,
  );
}

export function routeAiJob(
  definition: AiJobDefinition,
  authority: Readonly<VerifiedAiJobAuthority>,
  providers: readonly AiProviderRegistration[],
  policy: Readonly<AiRoutingPolicy>,
): AiRouteDecision {
  const jobKey = definition.type + '/' + definition.version;
  const exclusions: AiRouteExclusion[] = [];
  const eligible: AiProviderRegistration[] = [];
  for (const provider of providers) {
    const reasons: AiRouteExclusionCode[] = [];
    const capability = capabilityFor(provider, definition);
    if (!policy.platformProviders.includes(provider.providerId))
      reasons.push('platform_provider_denied');
    if (
      authority.allowedProviders &&
      !authority.allowedProviders.includes(provider.providerId)
    )
      reasons.push('institution_provider_denied');
    if (
      provider.organizationIds !== '*' &&
      (authority.organizationId === null ||
        !provider.organizationIds.includes(authority.organizationId))
    )
      reasons.push('tenant_connection_denied');
    if (!provider.platformApproved || !provider.active)
      reasons.push('provider_inactive');
    if (!provider.healthy) reasons.push('provider_unhealthy');
    if (!provider.credentialsConfigured)
      reasons.push('credentials_unavailable');
    if (!capability) reasons.push('capability_mismatch');
    else {
      if (
        !capability.outputProfiles.includes(
          definition.requirements.outputProfile,
        )
      )
        reasons.push('output_profile_mismatch');
      if (
        !capability.executionModes.includes(
          definition.requirements.executionMode,
        )
      )
        reasons.push('execution_mode_mismatch');
      if (
        capability.maximumOutputTokens <
        definition.requirements.maximumOutputTokens
      )
        reasons.push('output_limit_mismatch');
      if (
        definition.requirements.minimumContextCharacters !== undefined &&
        capability.maximumContextCharacters <
          definition.requirements.minimumContextCharacters
      )
        reasons.push('context_limit_mismatch');
    }
    if (!authority.allowedDestinations.includes(provider.destination))
      reasons.push('destination_denied');
    if (
      !provider.regions.some(
        (region) =>
          policy.approvedRegions.includes(region) &&
          authority.approvedRegions.includes(region),
      )
    )
      reasons.push('region_denied');
    if (reasons.length) {
      exclusions.push({
        providerId: provider.providerId,
        connectionId: provider.connectionId,
        model: provider.model,
        reasons: Object.freeze([...new Set(reasons)].sort()),
      });
    } else eligible.push(provider);
  }
  const preference = policy.jobProviderOrder[jobKey] ?? [];
  eligible.sort((left, right) => {
    const leftJob = preference.indexOf(left.providerId);
    const rightJob = preference.indexOf(right.providerId);
    return (
      (leftJob < 0 ? 1000 : leftJob) - (rightJob < 0 ? 1000 : rightJob) ||
      left.preference - right.preference ||
      left.providerId.localeCompare(right.providerId) ||
      left.connectionId.localeCompare(right.connectionId) ||
      left.model.localeCompare(right.model)
    );
  });
  const selected = eligible[0];
  if (!selected) throw new AiJobError('no_eligible_provider', { exclusions });
  return Object.freeze({
    selected,
    policyVersion: policy.version,
    jobKey,
    exclusions: Object.freeze(exclusions),
  });
}
