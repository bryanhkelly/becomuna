import type { Database } from '../../foundation/database.js';
import type { LiveKitRoomService } from '../../foundation/livekit-room-service.js';
import {
  startMediaWorkLoop,
  type MediaWorkLoop,
  type MediaWorkLoopOptions,
} from './media-work-loop.js';

/** The provider calls enforcement needs. */
export type NativeMediaEnforcer = Pick<
  LiveKitRoomService,
  'deleteRoom' | 'removeParticipant'
>;

export interface NativeMediaEnforcement {
  enforcementId: string;
  action: 'close_room' | 'remove_participant';
  roomName: string;
  participantIdentity: string | null;
  attempts: number;
}

export interface NativeMediaEnforcementRepository {
  claim(limit: number): Promise<NativeMediaEnforcement[]>;
  complete(enforcementId: string): Promise<void>;
}

/** The restricted media role, for every organization's rooms on the platform
 * project. Never an application principal. */
export function createNativeMediaEnforcementRepository(
  database: Database,
): NativeMediaEnforcementRepository {
  return {
    claim(limit) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          enforcement_id: string;
          action: NativeMediaEnforcement['action'];
          room_name: string;
          participant_identity: string | null;
          attempts: number;
        }>('SELECT * FROM becomuna_auth.claim_native_media_enforcements($1)', [
          limit,
        ]);
        return result.rows.map((row) => ({
          enforcementId: row.enforcement_id,
          action: row.action,
          roomName: row.room_name,
          participantIdentity: row.participant_identity,
          attempts: row.attempts,
        }));
      });
    },
    complete(enforcementId) {
      return database.run({ readOnly: false }, async (sql) => {
        await sql.query(
          'SELECT becomuna_auth.complete_native_media_enforcement($1)',
          [enforcementId],
        );
      });
    },
  };
}

export interface NativeMediaEnforcementReport {
  claimed: number;
  completed: number;
  failed: number;
}

/** One pass: claim leased work, tell the provider, complete what succeeded.
 * A failure stays leased and is retried later with backoff. */
export async function runNativeMediaEnforcementPass(
  repository: NativeMediaEnforcementRepository,
  roomService: NativeMediaEnforcer,
  limit = 25,
): Promise<NativeMediaEnforcementReport> {
  const work = await repository.claim(limit);
  let completed = 0;
  let failed = 0;
  for (const item of work) {
    try {
      if (item.action === 'close_room') {
        await roomService.deleteRoom(item.roomName);
      } else if (item.participantIdentity) {
        await roomService.removeParticipant(
          item.roomName,
          item.participantIdentity,
        );
      } else {
        throw new Error('Invalid media enforcement');
      }
      await repository.complete(item.enforcementId);
      completed += 1;
    } catch {
      failed += 1;
    }
  }
  return { claimed: work.length, completed, failed };
}

/** Closes rooms and removes participants while the API runs. */
export function startNativeMediaEnforcement(
  repository: NativeMediaEnforcementRepository,
  roomService: NativeMediaEnforcer,
  options: MediaWorkLoopOptions = {},
): MediaWorkLoop {
  return startMediaWorkLoop(
    () => runNativeMediaEnforcementPass(repository, roomService),
    { intervalMs: 5_000, ...options },
  );
}
