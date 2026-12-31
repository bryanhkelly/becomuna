import type { paths } from '@becomuna/sdk';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, requestId, unwrap } from './api.js';
import { isTransientReadFailure, requestErrorMessage } from './api-error.js';
import { useDeviceDraftKey } from './device-draft-key.js';
import {
  readDeviceDraft,
  removeDeviceDraft,
  writeDeviceDraft,
} from './device-draft-storage.js';
import { formatTime } from './format.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';
import { useVisibleRefresh } from './use-visible-refresh.js';

export type SessionRooms =
  paths['/api/v1/class-sessions/{occurrenceId}/rooms']['get']['responses'][200]['content']['application/json'];
export type SessionRoom = SessionRooms['rooms'][number];
export type RoomLearner = SessionRooms['learners'][number];
type Report = NonNullable<SessionRoom['connection']>;

export type MarkState = 'present' | 'late' | 'absent' | 'partial' | 'excused';

export const connectionLabels: Record<string, string> = {
  connected: 'Connected',
  unstable: 'Dropping in and out',
  lost: 'Connection lost',
  not_used: 'Not used in this room',
};
export const equipmentLabels: Record<string, string> = {
  working: 'Working',
  problem: 'Has a problem',
};

/** True when the server was not reached, or could not answer just now. */
export function isUnreached(error: unknown): boolean {
  return (
    error != null &&
    (!(error instanceof ApiRequestError) ||
      error.body === undefined ||
      isTransientReadFailure(error))
  );
}

/** What a person last said about a room. Never shown as a measured state. */
export function reportText(
  report: Report | SessionRoom['equipment'],
  labels: Record<string, string>,
): string {
  if (!report) return 'Nobody has reported this yet';
  const label = labels[report.state] ?? report.state;
  const time = formatTime(report.reportedAt);
  return report.old
    ? `${label} at ${time}, said ${report.reportedBy}. Nothing since, so this may have changed.`
    : `${label} at ${time}, said ${report.reportedBy}`;
}

/** The rooms of a session, reread while the page is open. The last answer
 * stays on screen, marked as such, while the server cannot be reached. */
export function useSessionRooms(occurrenceId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  const query = useSdkQuery(
    `${scopeKey}:session-rooms:${occurrenceId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/class-sessions/{occurrenceId}/rooms', {
          headers,
          signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
          params: { path: { occurrenceId } },
        }),
      ),
  );
  const last = useRef<{ key: string; data: SessionRooms } | undefined>(
    undefined,
  );
  const key = `${scopeKey}:${occurrenceId}`;
  if (query.data) last.current = { key, data: query.data };
  const unreached = isUnreached(query.error);
  if (query.error != null && !unreached) last.current = undefined;
  const kept =
    unreached && last.current?.key === key ? last.current.data : undefined;
  useVisibleRefresh(!query.loading, query.refetch, 15_000);
  return {
    data: query.data ?? kept,
    /** The server could not be reached, so `data` is from `data.readAt`. */
    unreached,
    error: query.error,
    loading: query.loading,
    refetch: query.refetch,
  };
}

/** Somebody who was there needs no reason. An absence does, excused or not. */
export const needsAbsenceReason = (state: string | undefined) =>
  state === 'absent' || state === 'excused';

export interface WaitingMark {
  participantId: string;
  revisionId: string;
  expectedHead: string | null;
  state: MarkState;
  runId?: string;
  explanation?: string;
  /** Sent at least once, so the server may already hold it. */
  tried?: boolean;
  /** What the person chose after this one was sent. */
  next?: { state: MarkState; explanation?: string };
  /** The server turned it down; it is not sent again. */
  problem?: string;
}

function without(
  mark: WaitingMark,
  ...keys: readonly ('next' | 'tried' | 'explanation')[]
): WaitingMark {
  const copy = { ...mark };
  for (const key of keys) delete copy[key];
  return copy;
}

/** Adds a choice to the waiting marks. A mark that may already have arrived
 * keeps its identity and is followed by the new choice. */
export function addMark(
  waiting: readonly WaitingMark[],
  mark: Omit<WaitingMark, 'tried' | 'next' | 'problem'>,
): WaitingMark[] {
  const held = waiting.find(
    (item) => item.participantId === mark.participantId && !item.problem,
  );
  const others = waiting.filter(
    (item) => item.participantId !== mark.participantId,
  );
  if (!held?.tried) return [...others, mark];
  const sent = without(held, 'next');
  if (held.state === mark.state && held.explanation === mark.explanation)
    return [...others, sent];
  const { state, explanation } = mark;
  return [
    ...others,
    { ...sent, next: { state, ...(explanation ? { explanation } : {}) } },
  ];
}

/** The waiting marks once the server accepted one. */
export function acceptMark(
  waiting: readonly WaitingMark[],
  revisionId: string,
  newId: () => string,
): WaitingMark[] {
  return waiting.flatMap((item): WaitingMark[] => {
    if (item.revisionId !== revisionId) return [item];
    if (!item.next) return [];
    return [
      {
        ...without(item, 'next', 'tried', 'explanation'),
        ...item.next,
        expectedHead: revisionId,
        revisionId: newId(),
      },
    ];
  });
}

const stored = (value: unknown): WaitingMark[] =>
  Array.isArray(value)
    ? value.filter(
        (item): item is WaitingMark =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as WaitingMark).participantId === 'string' &&
          typeof (item as WaitingMark).revisionId === 'string' &&
          typeof (item as WaitingMark).state === 'string',
      )
    : [];

/**
 * Attendance marks on their way to the server. Each keeps one revision id until
 * it is answered, so sending it again never records it twice. Marks without a
 * reason also survive a reload; a reason is never kept on the device.
 */
export function useWaitingMarks(
  occurrenceId: string,
  refetch: () => Promise<void>,
  onRecorded?: () => void,
) {
  const { client, headers } = useScopedSdk();
  const draftKey = useDeviceDraftKey('session-attendance')(occurrenceId);
  const [marks, setMarks] = useState<readonly WaitingMark[]>(() =>
    stored(
      readDeviceDraft<{ marks: WaitingMark[] }>(draftKey, occurrenceId)?.marks,
    ),
  );
  const latest = useRef(marks);
  const sending = useRef(false);
  const update = useCallback(
    (change: (current: readonly WaitingMark[]) => WaitingMark[]) => {
      latest.current = change(latest.current);
      setMarks(latest.current);
      if (!draftKey) return;
      const kept = latest.current.filter(
        (item) => !item.explanation && !item.next?.explanation,
      );
      if (kept.length)
        writeDeviceDraft(draftKey, occurrenceId, { marks: kept });
      else removeDeviceDraft(draftKey);
    },
    [draftKey, occurrenceId],
  );

  const send = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    let recorded = false;
    let read = false;
    try {
      for (;;) {
        const mark = latest.current.find((item) => !item.problem);
        if (!mark) break;
        update((current) =>
          current.map((item) =>
            item.revisionId === mark.revisionId
              ? { ...item, tried: true }
              : item,
          ),
        );
        try {
          unwrap(
            await client.POST(
              '/api/v1/session-participants/{participantId}/attendance',
              {
                headers,
                signal: AbortSignal.timeout(20_000),
                params: { path: { participantId: mark.participantId } },
                body: {
                  revisionId: mark.revisionId,
                  expectedHead: mark.expectedHead,
                  state: mark.state,
                  ...(mark.runId ? { runId: mark.runId } : {}),
                  ...(mark.explanation
                    ? { explanation: mark.explanation }
                    : {}),
                },
              },
            ),
          );
        } catch (cause) {
          if (isUnreached(cause)) break;
          read = true;
          update((current) =>
            current.map((item) => {
              if (item.revisionId !== mark.revisionId) return item;
              return {
                ...without(item, 'next'),
                problem: requestErrorMessage(
                  cause,
                  'This mark was not accepted.',
                ),
              };
            }),
          );
          continue;
        }
        recorded = true;
        update((current) => acceptMark(current, mark.revisionId, requestId));
      }
    } finally {
      sending.current = false;
    }
    if (recorded || read) await refetch().catch(() => undefined);
    if (recorded) onRecorded?.();
  }, [client, headers, onRecorded, refetch, update]);

  const unsent = marks.some((item) => !item.problem);
  useEffect(() => {
    if (!unsent) return undefined;
    const timer = window.setInterval(() => void send(), 10_000);
    const resume = () => void send();
    window.addEventListener('online', resume);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', resume);
    };
  }, [send, unsent]);

  return {
    marks,
    mark(mark: Omit<WaitingMark, 'revisionId'>) {
      update((current) =>
        addMark(current, { ...mark, revisionId: requestId() }),
      );
      void send();
    },
    /** Puts a refused mark aside, so the person can look and choose again. */
    dismiss(participantId: string) {
      update((current) =>
        current.filter(
          (item) => item.participantId !== participantId || !item.problem,
        ),
      );
    },
    send,
  };
}
