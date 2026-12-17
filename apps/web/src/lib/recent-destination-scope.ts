import type { RecentDestinationScope } from './recent-destinations.js';
import { useSession } from './session.js';

/** The signed-in account and the explicitly selected workspace. */
export function useRecentDestinationScope(): RecentDestinationScope {
  const { session, operationId } = useSession();
  return {
    accountId: session?.accountId ?? '',
    organizationId: session?.workspace.organizationId ?? '',
    operationId,
  };
}
