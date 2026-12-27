import { apiHeaders, unwrap } from './api.js';
import { relationshipLabel } from './my-people-presentation.js';
import { isPersonalContext } from './personal-context.js';
import { useSdkQuery } from './query.js';
import type { useSession } from './session.js';
import { useScopedSdk } from './use-scoped-sdk.js';

type Session = NonNullable<ReturnType<typeof useSession>['session']>;

export type Contact = {
  personId: string;
  displayName: string;
  relationship: string;
  about: string | null;
  organizationId: string;
  guardiansCanRead: boolean;
};

/** Someone to write to, with what connects them: "Guardian of Theo Minor". */
export function contactOption(contact: Contact) {
  const label = relationshipLabel(contact.relationship);
  return {
    value: contact.personId,
    label: contact.displayName,
    description:
      contact.about && contact.relationship === 'guardian'
        ? `${label} of ${contact.about}`
        : contact.about
          ? `${label} for ${contact.about}`
          : label,
  };
}

/** Said before writing and in the conversation, to both people. */
export const guardiansCanReadText = 'Guardians can read this conversation.';

/**
 * Whether the reader is somewhere they can write from: an organization they
 * chose, or none because they hold no staff role anywhere.
 */
export function canUseMessages(session: Session | undefined) {
  return (
    isPersonalContext(session) &&
    Boolean(
      session?.workspace.organizationId || session?.workspace.state === 'none',
    )
  );
}

/** People the reader may write to where they are working now. */
export function useMessageContacts(filter: {
  enabled?: boolean;
  search?: string;
  personId?: string;
}) {
  const { client, context, scopeKey } = useScopedSdk();
  const { enabled = true, search, personId } = filter;
  return useSdkQuery(
    `${scopeKey}:private-message-contacts:${enabled}:${personId ?? ''}:${search ?? ''}`,
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET('/api/v1/me/message-contacts', {
              headers: apiHeaders(context),
              signal,
              params: {
                query: {
                  limit: 50,
                  ...(search ? { search } : {}),
                  ...(personId ? { personId } : {}),
                },
              },
            }),
          )
        : { items: [], nextCursor: null },
  );
}

/** Opens Messages with this person chosen, only when the reader may write to
 * them now. `organizationId` is where the person was found, if known. */
export function useMessageHref(
  personId: string | undefined,
  organizationId?: string,
) {
  const { session } = useScopedSdk();
  const contacts = useMessageContacts({
    enabled: Boolean(personId) && canUseMessages(session),
    ...(personId ? { personId } : {}),
  });
  return contacts.data?.items.some(
    (item) =>
      item.personId === personId &&
      (!organizationId || item.organizationId === organizationId),
  )
    ? `/messages?${new URLSearchParams({ person: personId ?? '' }).toString()}`
    : undefined;
}
