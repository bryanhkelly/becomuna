import type { AiJobResult } from './job-gateway.js';
import type { AiCompletion, AiProvider, AiRequest } from './provider.js';

/** Explicit domain mapping for a legacy AiProvider consumer.
 * Arbitrary prompts cannot become unregistered jobs through this bridge.
 */
export function createAiProviderJobBridge<Input, Output>(bindings: {
  providerName: string;
  toJobInput(request: Readonly<AiRequest>): Input;
  execute(input: Input): Promise<AiJobResult<Output>>;
  toCompletion(result: AiJobResult<Output>): AiCompletion;
}): AiProvider {
  return Object.freeze({
    name: bindings.providerName,
    async complete(request: Readonly<AiRequest>) {
      const result = await bindings.execute(bindings.toJobInput(request));
      const completion = bindings.toCompletion(result);
      if (completion.provider !== result.provenance.provider)
        throw new Error('AI provider bridge provenance mismatch');
      return completion;
    },
  });
}
