/** The message of a failure, or the fallback when it carries none. */
export function messageOf(error: unknown): string | undefined;
export function messageOf(error: unknown, fallback: string): string;
export function messageOf(error: unknown, fallback?: string) {
  return error instanceof Error ? error.message : fallback;
}

/** The field prop for a message, absent when there is none. */
export function errorProp(message: string | undefined) {
  return message ? { error: message } : {};
}
