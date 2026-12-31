import { useCallback } from 'react';
import { deviceDraftKey, type DraftForm } from './device-draft-storage.js';
import { useSession } from './session.js';

/** Builds the keys of one form's drafts for the signed-in person. */
export function useDeviceDraftKey(form: DraftForm) {
  const { session } = useSession();
  const accountId = session?.accountId ?? '';
  const personId = session?.context.representedPersonId ?? '';
  const organizationId = session?.workspace.organizationId ?? '';
  return useCallback(
    (record: string) =>
      deviceDraftKey({ accountId, personId, organizationId }, form, record),
    [accountId, personId, organizationId, form],
  );
}
