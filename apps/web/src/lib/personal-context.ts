export interface PersonalIdentity {
  actor: { personId: string };
  context: { grantKind: string; representedPersonId: string };
}

/** Personal history is the actor's own history, never delegated authority. */
export function isPersonalContext(session: PersonalIdentity | undefined) {
  return (
    session?.context.grantKind === 'self' &&
    session.context.representedPersonId === session.actor.personId
  );
}
