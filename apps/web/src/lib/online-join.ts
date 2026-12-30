import type { MeetingSchedule } from './meeting-availability.js';

const storageKey = 'becomuna.online-class-connection';

/**
 * Remembers, for this tab, the class connection made by joining online. Such a
 * connection has no classroom device, so the device check cannot confirm it;
 * the classroom state read from the API does.
 */
export function rememberOnlineJoin(connectionId: string) {
  try {
    window.sessionStorage.setItem(storageKey, connectionId);
  } catch {
    // Without storage the page treats the connection as a classroom device.
  }
}

export function isOnlineJoin(connectionId: string | null | undefined) {
  if (!connectionId) return false;
  try {
    return window.sessionStorage.getItem(storageKey) === connectionId;
  } catch {
    return false;
  }
}

/**
 * Whether to offer joining without a pairing code. A blended class also has a
 * room, so a code entered there means the learner is in it.
 */
export function offersOnlineJoin(
  session: MeetingSchedule | undefined,
  hasCode: boolean,
): boolean {
  if (session?.state !== 'in_progress') return false;
  return (
    session.deliveryMode === 'online_live' ||
    (session.deliveryMode === 'blended' && !hasCode)
  );
}
