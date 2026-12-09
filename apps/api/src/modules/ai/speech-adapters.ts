import {
  readSpeechResponse,
  validateSpeechRequest,
  type SpeechProvider,
} from './speech-provider.js';

function validateKey(key: string): void {
  if (!key || /\s/.test(key)) throw new Error('Invalid speech configuration');
}

/** Candidate only. The coordinator must approve model, retention, account,
 * region and stock voice evidence before a real call is authorized.
 * Fetch is injected explicitly; these adapters are not registered at startup.
 */
export function createElevenLabsSpeech(
  config: {
    apiKey: string;
    configurationRevision: string;
    model: string;
    approvedStockVoiceId: string;
    approvedDestination: string;
  },
  request: typeof fetch,
): SpeechProvider {
  const {
    apiKey,
    model,
    approvedStockVoiceId,
    approvedDestination,
    configurationRevision,
  } = config;
  validateKey(apiKey);
  if (
    !/^[a-zA-Z0-9_.-]{1,80}$/.test(configurationRevision) ||
    !/^[a-zA-Z0-9_-]{1,80}$/.test(model) ||
    !/^[a-zA-Z0-9]{1,80}$/.test(approvedStockVoiceId) ||
    approvedDestination !== 'https://api.elevenlabs.io'
  ) {
    throw new Error('Invalid speech configuration');
  }
  const endpoint =
    approvedDestination +
    '/v1/text-to-speech/' +
    approvedStockVoiceId +
    '?output_format=wav_24000';
  return {
    name: 'elevenlabs',
    destination: approvedDestination,
    async synthesize(input) {
      validateSpeechRequest(input);
      return readSpeechResponse(
        {
          name: 'elevenlabs',
          adapterRevision: 'elevenlabs-speech/v1',
          configurationRevision,
          model,
          voice: approvedStockVoiceId,
        },
        input,
        request,
        endpoint,
        {
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ text: input.text, model_id: model }),
        },
      );
    },
  };
}

function xmlText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function createAzureSpeech(
  config: {
    apiKey: string;
    configurationRevision: string;
    region: string;
    approvedStockVoice: string;
    approvedDestination: string;
  },
  request: typeof fetch,
): SpeechProvider {
  const {
    apiKey,
    region,
    approvedStockVoice,
    approvedDestination,
    configurationRevision,
  } = config;
  validateKey(apiKey);
  const origin = 'https://' + region + '.tts.speech.microsoft.com';
  if (
    !/^[a-zA-Z0-9_.-]{1,80}$/.test(configurationRevision) ||
    !/^[a-z0-9]{2,30}$/.test(region) ||
    !/^en-US-[a-zA-Z0-9]+Neural$/.test(approvedStockVoice) ||
    approvedDestination !== origin
  ) {
    throw new Error('Invalid speech configuration');
  }
  return {
    name: 'azure-speech',
    destination: origin,
    async synthesize(input) {
      validateSpeechRequest(input);
      const body =
        '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">' +
        '<voice name="' +
        approvedStockVoice +
        '">' +
        xmlText(input.text) +
        '</voice></speak>';
      return readSpeechResponse(
        {
          name: 'azure-speech',
          adapterRevision: 'azure-speech/v1',
          configurationRevision,
          model: 'standard-neural',
          voice: approvedStockVoice,
        },
        input,
        request,
        origin + '/cognitiveservices/v1',
        {
          headers: {
            'Ocp-Apim-Subscription-Key': apiKey,
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'riff-24khz-16bit-mono-pcm',
            'User-Agent': 'Becomuna',
          },
          body,
        },
      );
    },
  };
}
