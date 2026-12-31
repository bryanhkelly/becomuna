/**
 * What a person typed into a long form and has not saved, kept on this device
 * so a closed tab or a lost connection does not lose it. It belongs to one
 * account, the person they act for, one workspace, one form and one record. It
 * goes when the form is saved or given up, when the session ends here, when
 * someone else signs in, and after a day.
 *
 * Never for passwords, health, safety, custody, support or payment details.
 */
const keyPrefix = 'becomuna.draft.v1:';
export const draftLifetimeMs = 24 * 60 * 60 * 1000;
const longestDraft = 60_000;

/** The forms that keep a draft on the device. Read the rule above to add one. */
export type DraftForm =
  | 'application-details'
  | 'program-setup'
  | 'assignment'
  | 'assignment-answer'
  | 'class-announcement'
  | 'organization-announcement'
  | 'new-message'
  | 'message-reply'
  /** Marks waiting to be sent: record ids and states, no names. */
  | 'session-attendance';

export interface DraftScope {
  accountId: string;
  /** Whom the account acts for: itself, or someone it represents. */
  personId: string;
  organizationId: string;
}

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function deviceDraftKey(
  scope: DraftScope,
  form: DraftForm,
  record: string,
): string | undefined {
  if (!scope.accountId || !scope.personId || !record) return undefined;
  return (
    keyPrefix +
    [
      scope.accountId,
      scope.personId,
      scope.organizationId || '-',
      form,
      record,
    ].join(':')
  );
}

/** A short mark of the values a form started from, not the values. */
function mark(text: string) {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1)
    hash = (Math.imul(hash, 33) ^ text.charCodeAt(index)) >>> 0;
  return `${text.length}.${hash.toString(36)}`;
}

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function parse(text: string | null) {
  if (!text) return undefined;
  try {
    const value = JSON.parse(text) as Record<string, unknown> | null;
    return value &&
      typeof value['savedAt'] === 'number' &&
      typeof value['base'] === 'string' &&
      value['values'] &&
      typeof value['values'] === 'object'
      ? {
          savedAt: value['savedAt'],
          base: value['base'],
          values: value['values'],
        }
      : undefined;
  } catch {
    return undefined;
  }
}

const expired = (savedAt: number, now: number) =>
  now - savedAt >= draftLifetimeMs || savedAt > now + 60_000;

/** The draft of this form, if it began from the same saved values. */
export function readDeviceDraft<T extends object>(
  key: string | undefined,
  base: string,
  storage: DraftStorage | null = browserStorage(),
  now = Date.now(),
): Partial<T> | undefined {
  if (!key || !storage) return undefined;
  try {
    const found = parse(storage.getItem(key));
    if (!found) return undefined;
    if (expired(found.savedAt, now)) {
      storage.removeItem(key);
      return undefined;
    }
    return found.base === mark(base) ? found.values : undefined;
  } catch {
    return undefined;
  }
}

export function writeDeviceDraft(
  key: string,
  base: string,
  values: object,
  storage: DraftStorage | null = browserStorage(),
  now = Date.now(),
) {
  const text = JSON.stringify({ savedAt: now, base: mark(base), values });
  if (!storage || text.length > longestDraft) return;
  try {
    storage.setItem(key, text);
  } catch {
    // Storage may be full or unavailable; the form still works without it.
  }
}

export function removeDeviceDraft(
  key: string,
  storage: DraftStorage | null = browserStorage(),
) {
  try {
    storage?.removeItem(key);
  } catch {
    // Nothing was kept.
  }
}

/** Removes drafts past their time and, when named, those of other accounts. */
export function pruneDeviceDrafts(
  accountId?: string,
  storage: Storage | null = browserStorage(),
  now = Date.now(),
) {
  removeWhere(storage, (key, text) => {
    if (accountId && !key.startsWith(`${keyPrefix}${accountId}:`)) return true;
    const found = parse(text);
    return !found || expired(found.savedAt, now);
  });
}

/** Removes every draft on this device, whenever a session ends here. */
export function clearDeviceDrafts(storage: Storage | null = browserStorage()) {
  removeWhere(storage, () => true);
}

function removeWhere(
  storage: Storage | null,
  remove: (key: string, text: string | null) => boolean,
) {
  if (!storage) return;
  try {
    const keys = Array.from({ length: storage.length }, (_, index) =>
      storage.key(index),
    ).filter((key): key is string => Boolean(key?.startsWith(keyPrefix)));
    for (const key of keys)
      if (remove(key, storage.getItem(key))) storage.removeItem(key);
  } catch {
    return;
  }
}
