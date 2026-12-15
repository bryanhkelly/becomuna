import type { Json } from '../../foundation/semantic-identity.js';

export function aiJobTelemetry(value: {
  operationKey: string;
  requestDigest: string;
  jobType: string;
  jobVersion: string;
  provider: string;
  requestedModel: string;
  actualModel: string;
  providerReference: string;
  policyVersion: string;
  adapterVersion: string;
  configurationRevision: string;
  reservedMicros: number;
  durationMs: number;
}): Json {
  // Deliberately excludes prompts, source text, credentials and tenant metadata.
  return { ...value };
}
