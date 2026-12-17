import { loadLiveKitConfiguration } from '../../foundation/livekit.js';
import type { NativeLiveKitAccountResolver } from './native-meeting-join.js';

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Explicit single-project hosting binding. Credentials are never a default
 * for another provider connection or organization. A multi-project resolver
 * can implement the same interface without changing the join contract.
 */
export function loadNativeLiveKitAccountResolver(
  environment: NodeJS.ProcessEnv = process.env,
): NativeLiveKitAccountResolver | undefined {
  const configuration = loadLiveKitConfiguration(environment);
  const ownerOrganizationId = environment['LIVEKIT_OWNER_ORGANIZATION_ID'];
  const providerConnectionId = environment['LIVEKIT_PROVIDER_CONNECTION_ID'];
  if (
    configuration === undefined &&
    ownerOrganizationId === undefined &&
    providerConnectionId === undefined
  ) {
    return undefined;
  }
  if (
    !configuration ||
    !ownerOrganizationId ||
    !uuid.test(ownerOrganizationId) ||
    !providerConnectionId ||
    !uuid.test(providerConnectionId)
  ) {
    throw new Error('LiveKit account binding is incomplete or invalid');
  }
  const account = {
    ownerOrganizationId: ownerOrganizationId.toLowerCase(),
    providerConnectionId: providerConnectionId.toLowerCase(),
    configuration,
  };
  return (scope) =>
    Promise.resolve(
      scope.ownerOrganizationId === account.ownerOrganizationId &&
        scope.providerConnectionId === account.providerConnectionId
        ? account
        : undefined,
    );
}
