import { semanticDigest } from '../../foundation/semantic-identity.js';
import {
  readSpeechResponse,
  validateSpeechRequest,
  speechProfile,
  type SpeechArtifact,
} from './speech-provider.js';

export const dialogueModel = 'OpenMOSS-Team/MOSS-TTSD-v0.5';

export interface DialogueRequest {
  operationKey: string;
  specDigest: string;
  profile: typeof speechProfile;
  control: 'exact_text';
  language: 'en-US';
  turns: readonly {
    id: string;
    speaker: 'host' | 'guest';
    text: string;
  }[];
}

export function dialogueRequestDigest(
  input: Readonly<DialogueRequest>,
): string {
  if (
    input.turns.length < 2 ||
    input.turns.length > 20 ||
    new Set(input.turns.map((turn) => turn.id)).size !== input.turns.length ||
    new Set(input.turns.map((turn) => turn.speaker)).size !== 2 ||
    input.turns.some((turn) => !['host', 'guest'].includes(turn.speaker)) ||
    input.turns.reduce((sum, turn) => sum + turn.text.length, 0) > 2000
  ) {
    throw new Error('Invalid dialogue request');
  }
  for (const turn of input.turns) {
    validateSpeechRequest({
      operationKey: input.operationKey,
      specDigest: input.specDigest,
      profile: input.profile,
      control: input.control,
      language: input.language,
      segmentId: turn.id,
      text: turn.text,
    });
  }
  return semanticDigest('dialogue-operation/v1', [input.specDigest], {
    operationKey: input.operationKey,
    profile: input.profile,
    control: input.control,
    language: input.language,
    turns: input.turns.map((turn) => ({ ...turn })),
  });
}

export interface DialogueProvider {
  readonly name: 'moss-ttsd';
  readonly destination: string;
  readonly configurationRevision: string;
  synthesize(input: Readonly<DialogueRequest>): Promise<SpeechArtifact>;
}

/** Private worker transport only. Speaker assignment and actual audio fidelity
 * require independent verification; model serving is not activated here.
 */
export function createMossDialogue(
  config: {
    approvedDestination: string;
    workerToken: string;
    configurationRevision: string;
    modelRevision: string;
    hostVoice: string;
    guestVoice: string;
  },
  request: typeof fetch,
): DialogueProvider {
  const origin = new URL(config.approvedDestination);
  const voice = /^[a-zA-Z0-9_-]{1,80}$/;
  if (
    origin.protocol !== 'https:' ||
    origin.origin !== config.approvedDestination ||
    !config.workerToken ||
    /\s/.test(config.workerToken) ||
    !/^[a-zA-Z0-9_.-]{1,80}$/.test(config.configurationRevision) ||
    !/^[a-f0-9]{40,64}$/.test(config.modelRevision) ||
    !voice.test(config.hostVoice) ||
    !voice.test(config.guestVoice) ||
    config.hostVoice === config.guestVoice
  ) {
    throw new Error('Invalid dialogue configuration');
  }
  const pinned = Object.freeze({ ...config });
  return {
    name: 'moss-ttsd',
    destination: origin.origin,
    configurationRevision: pinned.configurationRevision,
    async synthesize(input) {
      dialogueRequestDigest(input);
      return readSpeechResponse(
        {
          name: 'moss-ttsd',
          adapterRevision: 'moss-dialogue/v1',
          configurationRevision: pinned.configurationRevision,
          model: dialogueModel + '@' + pinned.modelRevision,
          voice: pinned.hostVoice + '+' + pinned.guestVoice,
        },
        {
          operationKey: input.operationKey,
          specDigest: input.specDigest,
          profile: input.profile,
          control: input.control,
          language: input.language,
          segmentId: 'dialogue',
          text: input.turns.map((turn) => turn.text).join('\n'),
        },
        request,
        origin.origin + '/v1/dialogue',
        {
          headers: {
            Authorization: 'Bearer ' + pinned.workerToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ...input,
            model: dialogueModel,
            modelRevision: pinned.modelRevision,
            voices: { host: pinned.hostVoice, guest: pinned.guestVoice },
          }),
        },
      );
    },
  };
}
