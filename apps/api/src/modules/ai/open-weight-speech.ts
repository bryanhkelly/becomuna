import {
  readSpeechResponse,
  validateSpeechRequest,
  type SpeechProvider,
} from './speech-provider.js';

export const openWeightSpeechModels = {
  'kokoro-82m': 'hexgrad/Kokoro-82M',
  'qwen3-tts': 'Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice',
  'moss-tts': 'OpenMOSS-Team/MOSS-TTS-v1.5',
  'cosyvoice-3': 'FunAudioLLM/Fun-CosyVoice3-0.5B-2512',
  voxcpm2: 'openbmb/VoxCPM2',
} as const;

export type OpenWeightSpeechId = keyof typeof openWeightSpeechModels;

/** Common private inference-worker protocol. The worker must map the pinned
 * model to its actual runtime, verify the approved voice and normalize WAV.
 * No worker is deployed or model downloaded by creating this adapter.
 */
export function createOpenWeightSpeech(
  candidate: OpenWeightSpeechId,
  config: {
    approvedDestination: string;
    workerToken: string;
    configurationRevision: string;
    modelRevision: string;
    approvedVoice: string;
  },
  request: typeof fetch,
): SpeechProvider {
  if (!Object.hasOwn(openWeightSpeechModels, candidate)) {
    throw new Error('Invalid speech configuration');
  }
  const origin = new URL(config.approvedDestination);
  if (
    origin.protocol !== 'https:' ||
    origin.origin !== config.approvedDestination ||
    !config.workerToken ||
    /\s/.test(config.workerToken) ||
    !/^[a-zA-Z0-9_.-]{1,80}$/.test(config.configurationRevision) ||
    !/^[a-f0-9]{40,64}$/.test(config.modelRevision) ||
    !/^[a-zA-Z0-9_-]{1,80}$/.test(config.approvedVoice)
  ) {
    throw new Error('Invalid speech configuration');
  }
  const model = openWeightSpeechModels[candidate];
  const pinned = Object.freeze({ ...config });
  return {
    name: candidate,
    destination: origin.origin,
    async synthesize(input) {
      validateSpeechRequest(input);
      return readSpeechResponse(
        {
          name: candidate,
          adapterRevision: 'open-weight-speech/v1',
          configurationRevision: pinned.configurationRevision,
          model: model + '@' + pinned.modelRevision,
          voice: pinned.approvedVoice,
        },
        input,
        request,
        origin.origin + '/v1/speech',
        {
          headers: {
            Authorization: 'Bearer ' + pinned.workerToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            operationKey: input.operationKey,
            specDigest: input.specDigest,
            segmentId: input.segmentId,
            text: input.text,
            language: input.language,
            control: input.control,
            profile: input.profile,
            model,
            modelRevision: pinned.modelRevision,
            voice: pinned.approvedVoice,
          }),
        },
      );
    },
  };
}
