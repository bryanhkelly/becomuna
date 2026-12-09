import { semanticDigest } from '../../foundation/semantic-identity.js';
import type { Principal } from '../../foundation/context.js';
import {
  dialogueRequestDigest,
  type DialogueProvider,
  type DialogueRequest,
} from './dialogue-provider.js';
import {
  validateSpeechRequest,
  type SpeechArtifact,
  type SpeechProvider,
  type SpeechRequest,
} from './speech-provider.js';

/** Proposed capability; no assignment or route activation is implied. */
export const elevatedSpeechCapability = 'execute_generation_provider';
export const speechCandidateIds = [
  'kokoro-82m',
  'qwen3-tts',
  'moss-tts',
  'cosyvoice-3',
  'voxcpm2',
  'elevenlabs',
  'azure-speech',
] as const;
export type SpeechCandidateId = (typeof speechCandidateIds)[number];

export function speechRequestDigest(input: Readonly<SpeechRequest>): string {
  validateSpeechRequest(input);
  return semanticDigest('speech-operation/v1', [input.specDigest], {
    operationKey: input.operationKey,
    segmentId: input.segmentId,
    profile: input.profile,
    control: input.control,
    language: input.language,
    text: input.text,
  });
}

export interface SpeechExecutionScope {
  organizationId: string;
  actorPersonId: string;
  provider: SpeechCandidateId | 'moss-ttsd';
  destination: string;
  configurationRevision: string;
  requestDigest: string;
  operationKey: string;
}

/** Implement with canonical restricted transactions. Must recheck current
 * rights, provider activation, voice, region, actor and budget, then
 * atomically consume the one-use intent and reserve authorized resources.
 * The adapter is never called on a denied or uncertain transaction.
 */
export type ConsumeSpeechIntent = (
  scope: Readonly<SpeechExecutionScope>,
) => Promise<'consumed' | 'denied'>;

/** Internal worker admission seam, not a durable grant implementation.
 * A verified principal comes from server-side context, never a request body.
 */
export async function executeAuthorizedSpeech(
  principal: Readonly<Principal>,
  candidate: SpeechCandidateId,
  configurationRevision: string,
  provider: SpeechProvider,
  input: Readonly<SpeechRequest>,
  consumeIntent: ConsumeSpeechIntent,
): Promise<SpeechArtifact> {
  const workspace = principal.workspace;
  if (
    workspace.state !== 'resolved' ||
    !workspace.organizationId ||
    !workspace.organizationWide ||
    workspace.siteScoped ||
    principal.actorPersonId !== principal.representedPersonId ||
    !workspace.capabilities.includes(elevatedSpeechCapability) ||
    !speechCandidateIds.includes(candidate) ||
    provider.name !== candidate ||
    !configurationRevision ||
    !(Date.parse(principal.expiresAt) > Date.now())
  ) {
    throw new Error('Speech execution denied');
  }
  const scope: SpeechExecutionScope = {
    organizationId: workspace.organizationId,
    actorPersonId: principal.actorPersonId,
    provider: candidate,
    destination: provider.destination,
    configurationRevision,
    requestDigest: speechRequestDigest(input),
    operationKey: input.operationKey,
  };
  if ((await consumeIntent(scope)) !== 'consumed') {
    throw new Error('Speech execution denied');
  }
  return provider.synthesize(input);
}

/** Dialogue uses the same elevated authorization and durable intent boundary. */
export async function executeAuthorizedDialogue(
  principal: Readonly<Principal>,
  provider: DialogueProvider,
  input: Readonly<DialogueRequest>,
  consumeIntent: ConsumeSpeechIntent,
): Promise<SpeechArtifact> {
  const workspace = principal.workspace;
  if (
    workspace.state !== 'resolved' ||
    !workspace.organizationId ||
    !workspace.organizationWide ||
    workspace.siteScoped ||
    principal.actorPersonId !== principal.representedPersonId ||
    !workspace.capabilities.includes(elevatedSpeechCapability) ||
    provider.name !== 'moss-ttsd' ||
    !provider.configurationRevision ||
    !(Date.parse(principal.expiresAt) > Date.now())
  ) {
    throw new Error('Dialogue execution denied');
  }
  const scope: SpeechExecutionScope = {
    organizationId: workspace.organizationId,
    actorPersonId: principal.actorPersonId,
    provider: provider.name,
    destination: provider.destination,
    configurationRevision: provider.configurationRevision,
    requestDigest: dialogueRequestDigest(input),
    operationKey: input.operationKey,
  };
  if ((await consumeIntent(scope)) !== 'consumed') {
    throw new Error('Dialogue execution denied');
  }
  return provider.synthesize(input);
}
