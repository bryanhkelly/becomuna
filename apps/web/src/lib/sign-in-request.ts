/** Router state of a link that means to sign in, such as Apply on a public
 * page. It stays with the history entry, so a reload keeps the choice. */
export const signInRequest = { signIn: true } as const;

export function asksToSignIn(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    'signIn' in state &&
    state.signIn === true
  );
}
