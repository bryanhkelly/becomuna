/** The consuming domain owns authorization, data selection and output validation. */
export interface AiRequest {
  instructions: string;
  input: string;
  maxOutputTokens: number;
}

export interface AiCompletion {
  provider: string;
  model: string;
  reference: string;
  text: string;
}

export interface AiProvider {
  readonly name: string;
  complete(input: Readonly<AiRequest>): Promise<AiCompletion>;
}

export class AiProviderError extends Error {
  constructor(
    readonly code:
      | 'invalid_request'
      | 'unavailable'
      | 'rate_limited'
      | 'incomplete'
      | 'invalid_response',
  ) {
    super('AI provider: ' + code);
    this.name = 'AiProviderError';
  }
}
