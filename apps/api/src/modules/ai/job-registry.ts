import type { z } from 'zod';
import type { AiCompletion, AiRequest } from './provider.js';
import type {
  AiExecutionLane,
  AiExecutionMode,
  VerifiedAiJobAuthority,
} from './job-contracts.js';
import { AiJobError } from './job-contracts.js';

export interface AiCapabilityRequirements {
  capability: 'text.generate';
  outputProfile: string;
  executionMode: AiExecutionMode;
  maximumOutputTokens: number;
  minimumContextCharacters?: number;
}

export interface AiPreparedJob<Output = unknown> {
  request: Readonly<AiRequest>;
  requestDigest: string;
  validate(responseText: string): Output | Promise<Output>;
}

export interface TypedAiJobDefinition<Input, Output> {
  type: string;
  version: string;
  ownerDomain: string;
  definitionDigest: string;
  inputSchema: z.ZodType<Input>;
  requirements: AiCapabilityRequirements;
  lane: AiExecutionLane;
  requiredPermission: string;
  /** The job may run for a person who belongs to no organization. */
  allowsNoOrganization?: boolean;
  correctionPolicy: { maximumAttempts: number };
  prepare(
    input: Input,
    context: {
      authority: Readonly<VerifiedAiJobAuthority>;
      destination: string;
    },
  ): AiPreparedJob<Output> | Promise<AiPreparedJob<Output>>;
}

/** Type erasure is confined to registration; parsing restores the input type. */
export interface AiJobDefinition extends Omit<
  TypedAiJobDefinition<unknown, unknown>,
  'inputSchema' | 'prepare'
> {
  definitionDigest: string;
  parseInput(input: unknown): unknown;
  prepare: TypedAiJobDefinition<unknown, unknown>['prepare'];
}

export function defineAiJob<Input, Output>(
  definition: TypedAiJobDefinition<Input, Output>,
): AiJobDefinition {
  return Object.freeze({
    ...definition,
    requirements: Object.freeze({ ...definition.requirements }),
    correctionPolicy: Object.freeze({ ...definition.correctionPolicy }),
    parseInput: (input: unknown) => definition.inputSchema.parse(input),
    prepare: (
      input: unknown,
      context: Parameters<TypedAiJobDefinition<unknown, unknown>['prepare']>[1],
    ) => definition.prepare(input as Input, context),
  });
}

export interface AiJobRegistry {
  resolve(type: string, version: string): AiJobDefinition;
  list(): readonly AiJobDefinition[];
}

export function createAiJobRegistry(
  definitions: readonly AiJobDefinition[],
): AiJobRegistry {
  const jobs = new Map<string, AiJobDefinition>();
  for (const definition of definitions) {
    const key = definition.type + '/' + definition.version;
    if (
      jobs.has(key) ||
      !definition.ownerDomain.trim() ||
      !definition.definitionDigest ||
      !/^[a-f0-9]{64}$/.test(definition.definitionDigest) ||
      !definition.requirements.outputProfile.trim() ||
      !Number.isSafeInteger(definition.requirements.maximumOutputTokens) ||
      definition.requirements.maximumOutputTokens < 1 ||
      definition.requirements.maximumOutputTokens > 32_000 ||
      !Number.isSafeInteger(definition.correctionPolicy.maximumAttempts) ||
      definition.correctionPolicy.maximumAttempts < 0 ||
      definition.correctionPolicy.maximumAttempts > 2
    ) {
      throw new Error('Invalid or duplicate AI job registration');
    }
    jobs.set(key, definition);
  }
  const list = Object.freeze([...jobs.values()]);
  return Object.freeze({
    resolve(type: string, version: string) {
      const definition = jobs.get(type + '/' + version);
      if (!definition) throw new AiJobError('unknown_job');
      return definition;
    },
    list: () => list,
  });
}

export interface AiJobValidationContext {
  completion: Readonly<AiCompletion>;
}
