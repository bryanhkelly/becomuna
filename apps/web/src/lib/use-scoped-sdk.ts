import { useApiContext } from './api-context.js';
import { useSession } from './session.js';

/** The provider owns the client; the session owns effective scope and headers. */
export function useScopedSdk() {
  const { client, context } = useApiContext();
  return { ...useSession(), client, context };
}
