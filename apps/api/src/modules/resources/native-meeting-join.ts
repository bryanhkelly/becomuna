import type { Database } from '../../foundation/database.js';
import {
  requireResourceInWorkspace,
  withAttributedPrincipal,
} from '../../foundation/context.js';
import { ApiError, requireSingleMutationRow } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  issueLiveKitJoinCredential,
  liveKitJoinClaims,
  type AuthorizedMediaJoin,
  type LiveKitConfiguration,
} from '../../foundation/livekit.js';
import * as repository from './repository.js';

export interface NativeLiveKitAccountScope {
  ownerOrganizationId: string;
  providerConnectionId: string;
}

export interface NativeLiveKitAccount extends NativeLiveKitAccountScope {
  configuration: LiveKitConfiguration;
}

export type NativeLiveKitAccountResolver = (
  scope: NativeLiveKitAccountScope,
) => Promise<NativeLiveKitAccount | undefined>;

/** Only the exact authorized provider account can issue the join credential. */
export async function prepareNativeMeetingJoin(
  row: repository.NativeMeetingJoinRow,
  authenticatedActorId: string,
  resolveAccount: NativeLiveKitAccountResolver,
) {
  try {
    const join: AuthorizedMediaJoin = {
      ownerOrganizationId: row.owner_organization_id,
      roomInstanceId: row.room_instance_id,
      actorPersonId: row.actor_person_id,
      connectionId: row.connection_id,
      participation: row.participation,
    };
    const claims = liveKitJoinClaims(join);
    if (
      authenticatedActorId !== join.actorPersonId ||
      claims.video.room !== row.provider_room_name ||
      claims.identity !== row.provider_identity
    ) {
      throw new Error('Invalid authorization receipt');
    }
    const scope = {
      ownerOrganizationId: join.ownerOrganizationId,
      providerConnectionId: row.provider_connection_id,
    };
    const account = await resolveAccount(scope);
    if (
      !account ||
      account.ownerOrganizationId !== scope.ownerOrganizationId ||
      account.providerConnectionId !== scope.providerConnectionId
    ) {
      throw new Error('Authorized media provider unavailable');
    }
    return {
      connectionId: join.connectionId,
      participation: join.participation,
      ...(await issueLiveKitJoinCredential(account.configuration, join)),
    };
  } catch {
    // Neither provider configuration nor a token may enter an error response.
    throw new ApiError(503, 'unavailable', 'Meeting access is unavailable.');
  }
}

/** Without a hosting binding every join answers 503 and nothing commits. */
export function createNativeMeetingJoinService(
  database: Database,
  resolveAccount: NativeLiveKitAccountResolver = () =>
    Promise.resolve(undefined),
) {
  return {
    join(credential: string, occurrenceId: string, idempotencyKey: string) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const scope = (await repository.occurrenceScope(sql, occurrenceId))
            .rows[0];
          requireResourceInWorkspace(principal, scope, { participants: true });
          const requestId = deterministicId([
            'native-meeting-join',
            principal.actorPersonId,
            occurrenceId,
            idempotencyKey,
          ]);
          const result = await repository.authorizeNativeMeetingJoin(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId: scope.organization_id,
            },
            occurrenceId,
            scope.operation_id,
            principal.workspace.selectedSiteId,
            requestId,
          );
          // Mint only from a current, single, canonical command receipt.
          // An unavailable provider or a reached usage cap aborts the
          // transaction, rather than committing a connection for a
          // credential that was never issued.
          const row = requireSingleMutationRow(result.rows);
          await repository.requireNativeMediaUsageAvailable(
            sql,
            { sessionId: principal.sessionId, digest: principal.digest },
            row.connection_id,
          );
          return prepareNativeMeetingJoin(
            row,
            principal.actorPersonId,
            resolveAccount,
          );
        },
      );
    },
  };
}
