import { useEffect, useRef } from 'react';
import { removeDeviceDraft, writeDeviceDraft } from './device-draft-storage.js';
import {
  isDiscardingUnsavedChanges,
  subscribeUnsavedChanges,
} from './unsaved-changes.js';

/**
 * Keeps a form's unsaved values under `key` while they differ from what it
 * started from, and removes them once they are saved or given up. A form
 * without a key keeps nothing.
 */
export function useKeepDeviceDraft(
  owner: symbol,
  key: string | undefined,
  base: string,
  values: object,
  dirty: boolean,
) {
  const kept = useRef<string>(undefined);
  const text = JSON.stringify(values);
  useEffect(() => {
    if (!key) return;
    if (dirty) {
      writeDeviceDraft(key, base, JSON.parse(text) as object);
      kept.current = key;
    } else if (kept.current === key) {
      removeDeviceDraft(key);
      kept.current = undefined;
    }
  }, [key, base, text, dirty]);
  useEffect(
    () =>
      subscribeUnsavedChanges(() => {
        // Leaving without saving was the person's own choice.
        if (kept.current && isDiscardingUnsavedChanges(owner)) {
          removeDeviceDraft(kept.current);
          kept.current = undefined;
        }
      }),
    [owner],
  );
}
