/** Like messageOf, but an empty message also uses the fallback. */
export function failure(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}
