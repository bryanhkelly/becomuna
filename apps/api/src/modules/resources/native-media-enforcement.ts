import type { Database } from '../../foundation/database.js';
import type { LiveKitRoomService } from '../../foundation/livekit-room-service.js';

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

/** The restricted realtime worker database, scoped to the one provider
 * connection the hosting binding serves. Never an application principal. */
export function createNativeMediaEnforcementRepository(
  database: Database,
  providerConnectionId: string,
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
        }>(
          'SELECT * FROM becomuna_auth.claim_native_media_enforcements($1,$2)',
          [providerConnectionId, limit],
        );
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
          'SELECT becomuna_auth.complete_native_media_enforcement($1,$2)',
          [providerConnectionId, enforcementId],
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

export interface NativeMediaEnforcementLoop {
  /** Run a pass soon, for example right after a command closed a room. */
  nudge(): void;
  stop(): Promise<void>;
}

/** Polls the queue while the API runs. Several API instances are safe: the
 * database leases each item to one claimant. */
export function startNativeMediaEnforcement(
  repository: NativeMediaEnforcementRepository,
  roomService: NativeMediaEnforcer,
  options: { intervalMs?: number; onError?: (error: unknown) => void } = {},
): NativeMediaEnforcementLoop {
  const intervalMs = options.intervalMs ?? 5_000;
  let stopped = false;
  let running: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;

  const schedule = (delay: number) => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(tick, delay);
    timer.unref();
  };
  function tick() {
    if (stopped || running) return;
    running = runNativeMediaEnforcementPass(repository, roomService)
      .then((report) => {
        // A full batch means more work is waiting.
        schedule(report.claimed >= 25 ? 0 : intervalMs);
      })
      .catch((error: unknown) => {
        options.onError?.(error);
        schedule(intervalMs);
      })
      .finally(() => {
        running = undefined;
      });
  }
  schedule(0);
  return {
    nudge() {
      if (!running) schedule(0);
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
