import type { Database } from '../../foundation/database.js';
import {
  requireResourceInWorkspace,
  withAttributedPrincipal,
  type SessionPrincipal,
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

/** Who joins. Everyone in the meeting sees this name, so LiveKit gets it too. */
export type MeetingPerson = Pick<
  SessionPrincipal,
  'actorPersonId' | 'givenName' | 'familyName'
>;

/** Issues the join credential for the room and person the database authorized.
 * The room's name derives from its own organization, so the one platform
 * project keeps organizations apart. */
export async function prepareNativeMeetingJoin(
  row: repository.NativeMeetingJoinRow,
  person: MeetingPerson,
  configuration: LiveKitConfiguration | undefined,
  /** The screen at the front of a room: it only watches, and everyone in the
   * meeting sees it there by this name. */
  roomScreen = false,
) {
  if (roomScreen && row.participation !== 'presenter')
    throw new ApiError(
      403,
      'forbidden',
      'Only whoever teaches can open the room screen.',
    );
  try {
    const join: AuthorizedMediaJoin = {
      ownerOrganizationId: row.owner_organization_id,
      roomInstanceId: row.room_instance_id,
      actorPersonId: row.actor_person_id,
      connectionId: row.connection_id,
      participation: roomScreen ? 'viewer' : row.participation,
    };
    const claims = liveKitJoinClaims(join);
    if (
      person.actorPersonId !== join.actorPersonId ||
      claims.video.room !== row.provider_room_name ||
      claims.identity !== row.provider_identity
    ) {
      throw new Error('Invalid authorization receipt');
    }
    if (!configuration) throw new Error('Media provider unavailable');
    return {
      connectionId: join.connectionId,
      participation: join.participation,
      ...(await issueLiveKitJoinCredential(
        configuration,
        join,
        roomScreen
          ? 'Room screen'
          : `${person.givenName} ${person.familyName}`.trim(),
      )),
    };
  } catch {
    // Neither provider configuration nor a token may enter an error response.
    throw new ApiError(503, 'unavailable', 'Meeting access is unavailable.');
  }
}

/** Without platform video settings every join answers 503 and nothing commits. */
export function createNativeMeetingJoinService(
  database: Database,
  configuration?: LiveKitConfiguration,
) {
  return {
    join(
      credential: string,
      occurrenceId: string,
      idempotencyKey: string,
      roomScreen = false,
    ) {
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
            ...(roomScreen ? ['room-screen'] : []),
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
            principal,
            configuration,
            roomScreen,
          );
        },
      );
    },
  };
}
