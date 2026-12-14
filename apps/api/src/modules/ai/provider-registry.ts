import type { AiCompletion, AiRequest } from './provider.js';
import type { AiCapabilityRequirements } from './job-registry.js';
import type { AiExecutionMode } from './job-contracts.js';

export interface AiAdapterContext {
  job: { type: string; version: string; ownerDomain: string };
  execution: {
    mode: AiExecutionMode;
    operationKey: string;
    requestDigest: string;
    attempt: number;
  };
  requirements: Readonly<AiCapabilityRequirements>;
  route: {
    providerId: string;
    connectionId: string;
    accountId: string;
    requestedModel: string;
    configurationRevision: string;
  };
  request: Readonly<AiRequest>;
}

export interface AiProviderAdapter {
  readonly providerId: string;
  execute(context: Readonly<AiAdapterContext>): Promise<AiCompletion>;
}

export interface AiProviderCapability {
  capability: 'text.generate';
  outputProfiles: readonly string[];
  executionModes: readonly AiExecutionMode[];
  maximumOutputTokens: number;
  maximumContextCharacters: number;
}

export interface AiProviderRegistration {
  providerId: string;
  providerModelId?: string;
  connectionId: string;
  accountId: string;
  model: string;
  acceptedActualModels: readonly string[];
  adapterVersion: string;
  configurationRevision: string;
  priceRevision?: string;
  generationPolicyRevision?: string;
  endpoint: string;
  destination: string;
  regions: readonly string[];
  organizationIds: readonly string[] | '*';
  platformApproved: boolean;
  active: boolean;
  healthy: boolean;
  credentialsConfigured: boolean;
  capabilities: readonly AiProviderCapability[];
  preference: number;
  adapter: AiProviderAdapter;
}

export interface AiProviderRegistry {
  list(): readonly AiProviderRegistration[];
}

export function createAiProviderRegistry(
  registrations: readonly AiProviderRegistration[],
): AiProviderRegistry {
  const identities = new Set<string>();
  for (const registration of registrations) {
    const identity = registration.connectionId + '/' + registration.model;
    const endpoint = URL.parse(registration.endpoint);
    if (
      identities.has(identity) ||
      !registration.providerId.trim() ||
      !registration.connectionId.trim() ||
      !registration.accountId.trim() ||
      !registration.model.trim() ||
      !registration.adapterVersion.trim() ||
      !registration.configurationRevision.trim() ||
      endpoint?.protocol !== 'https:' ||
      endpoint.username !== '' ||
      endpoint.password !== '' ||
      endpoint.search !== '' ||
      endpoint.hash !== '' ||
      endpoint.origin !== registration.destination ||
      registration.adapter.providerId !== registration.providerId ||
      !registration.acceptedActualModels.includes(registration.model) ||
      !Number.isSafeInteger(registration.preference) ||
      registration.capabilities.length === 0
    ) {
      throw new Error('Invalid or duplicate AI provider registration');
    }
    identities.add(identity);
  }
  const snapshots = registrations.map((registration) =>
    Object.freeze({
      ...registration,
      acceptedActualModels: Object.freeze([
        ...registration.acceptedActualModels,
      ]),
      regions: Object.freeze([...registration.regions]),
      organizationIds:
        registration.organizationIds === '*'
          ? ('*' as const)
          : Object.freeze([...registration.organizationIds]),
      capabilities: Object.freeze(
        registration.capabilities.map((capability) =>
          Object.freeze({
            ...capability,
            outputProfiles: Object.freeze([...capability.outputProfiles]),
            executionModes: Object.freeze([...capability.executionModes]),
          }),
        ),
      ),
    }),
  );
  const list = Object.freeze([...snapshots]);
  return Object.freeze({ list: () => list });
}

/** Compatibility bridge: adapters still receive the complete typed job context. */
export function createAiProviderAdapter(provider: {
  name: string;
  complete(input: Readonly<AiRequest>): Promise<AiCompletion>;
}): AiProviderAdapter {
  return Object.freeze({
    providerId: provider.name,
    execute: (context: Readonly<AiAdapterContext>) =>
      provider.complete(context.request),
  });
}
