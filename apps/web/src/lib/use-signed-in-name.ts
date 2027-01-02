import { useSession } from './session.js';

/** The signed-in person's name, as others in a live meeting see it. */
export function useSignedInName(): string {
  const actor = useSession().session?.actor;
  return actor ? `${actor.givenName} ${actor.familyName}`.trim() : 'You';
}
