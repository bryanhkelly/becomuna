import type { Database } from '../../foundation/database.js';
import type {
  EgressState,
  LiveKitEgressService,
} from '../../foundation/livekit-egress.js';
import type { RecordingStorage } from '../../foundation/recording-storage.js';
import {
  startMediaWorkLoop,
  type MediaWorkLoop,
  type MediaWorkLoopOptions,
} from './media-work-loop.js';

export interface NativeMeetingRecordingWork {
  recordingId: string;
  action: 'check' | 'stop' | 'delete';
  egressId: string | null;
  objectKey: string;
}

export type NativeMeetingRecordingOutcome =
  | { outcome: 'active'; startedAt: Date | null }
  | { outcome: 'stopping' }
  | {
      outcome: 'complete';
      startedAt: Date | null;
      endedAt: Date | null;
      sizeBytes: number | null;
      durationMs: number | null;
    }
  | { outcome: 'failed'; endedAt: Date | null; failure: string }
  | { outcome: 'deleted' };

export interface NativeMeetingRecordingRepository {
  claim(limit: number): Promise<NativeMeetingRecordingWork[]>;
  complete(
    recordingId: string,
    result: NativeMeetingRecordingOutcome,
  ): Promise<void>;
}

/** The restricted media role, for every organization's recordings on the
 * platform project. Never an application principal. */
export function createNativeMeetingRecordingRepository(
  database: Database,
): NativeMeetingRecordingRepository {
  return {
    claim(limit) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{
          recording_id: string;
          action: NativeMeetingRecordingWork['action'];
          egress_id: string | null;
          object_key: string;
        }>('SELECT * FROM becomuna_auth.claim_native_meeting_recordings($1)', [
          limit,
        ]);
        return result.rows.map((row) => ({
          recordingId: row.recording_id,
          action: row.action,
          egressId: row.egress_id,
          objectKey: row.object_key,
        }));
      });
    },
    complete(recordingId, result) {
      const value = <K extends string>(key: K) =>
        key in result ? (result as Record<K, unknown>)[key] : null;
      return database.run({ readOnly: false }, async (sql) => {
        await sql.query(
          'SELECT becomuna_auth.complete_native_meeting_recording($1,$2,$3,$4,$5,$6,$7)',
          [
            recordingId,
            result.outcome,
            value('startedAt'),
            value('endedAt'),
            value('sizeBytes'),
            value('durationMs'),
            value('failure'),
          ],
        );
      });
    },
  };
}

/** What a provider report means for Becomuna's record. */
export function recordingOutcome(
  state: EgressState | undefined,
): NativeMeetingRecordingOutcome {
  if (!state) {
    return {
      outcome: 'failed',
      endedAt: null,
      failure: 'The provider has no record of this recording.',
    };
  }
  switch (state.status) {
    case 'starting':
    case 'active':
    case 'ending':
      return { outcome: 'active', startedAt: state.startedAt };
    case 'complete':
    case 'limit_reached':
      // At the provider's time limit the file is still stored.
      return {
        outcome: 'complete',
        startedAt: state.startedAt,
        endedAt: state.endedAt,
        sizeBytes: state.sizeBytes,
        durationMs: state.durationMs,
      };
    default:
      return {
        outcome: 'failed',
        endedAt: state.endedAt,
        failure: state.error ?? 'The recording failed.',
      };
  }
}

export interface NativeMeetingRecordingReport {
  claimed: number;
  completed: number;
  failed: number;
}

/** One pass: follow each claimed recording at the provider, stop those whose
 * meeting is over, and delete expired files. A failure stays leased and is
 * tried again later. */
export async function runNativeMeetingRecordingPass(
  repository: NativeMeetingRecordingRepository,
  egress: Pick<LiveKitEgressService, 'getEgress' | 'stopEgress'>,
  storage: Pick<RecordingStorage, 'deleteObject'>,
  limit = 25,
): Promise<NativeMeetingRecordingReport> {
  const work = await repository.claim(limit);
  let completed = 0;
  let failed = 0;
  for (const item of work) {
    try {
      if (item.action === 'delete') {
        await storage.deleteObject(item.objectKey);
        await repository.complete(item.recordingId, { outcome: 'deleted' });
      } else if (!item.egressId) {
        throw new Error('Invalid recording work');
      } else if (item.action === 'stop') {
        await egress.stopEgress(item.egressId);
        await repository.complete(item.recordingId, { outcome: 'stopping' });
      } else {
        await repository.complete(
          item.recordingId,
          recordingOutcome(await egress.getEgress(item.egressId)),
        );
      }
      completed += 1;
    } catch {
      failed += 1;
    }
  }
  return { claimed: work.length, completed, failed };
}

/** Follows, stops and deletes recordings while the API runs. */
export function startNativeMeetingRecordingWorker(
  repository: NativeMeetingRecordingRepository,
  egress: Pick<LiveKitEgressService, 'getEgress' | 'stopEgress'>,
  storage: Pick<RecordingStorage, 'deleteObject'>,
  options: MediaWorkLoopOptions = {},
): MediaWorkLoop {
  return startMediaWorkLoop(
    () => runNativeMeetingRecordingPass(repository, egress, storage),
    { intervalMs: 15_000, ...options },
  );
}
