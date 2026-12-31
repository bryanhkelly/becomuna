import { becomunaError, type BecomunaErrorBody } from '@becomuna/sdk';

export class ApiRequestError extends Error {
  readonly body: BecomunaErrorBody | undefined;

  constructor(error: unknown) {
    const body = becomunaError(error);
    super(body?.message || 'The request could not be completed.');
    this.name = 'ApiRequestError';
    this.body = body;
  }
}

const accessGuidance: Partial<Record<BecomunaErrorBody['code'], string>> = {
  forbidden:
    'You do not have permission for this in the current workspace. Ask an organization administrator for access, or switch to a workspace where you hold this role.',
  unauthenticated: 'Your session has ended. Sign in again to continue.',
  confirmation_required: 'Confirm it is you to continue.',
  context_required:
    'Choose the organization or operation this applies to, then try again.',
};

/** True for an authorization, session or workspace-selection refusal. */
export function isAccessRefusal(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    error.body !== undefined &&
    error.body.code in accessGuidance
  );
}

/** Answers that mean the server stored nothing. */
const refusals: readonly string[] = [
  'context_required',
  'forbidden',
  'invalid_precondition',
  'invalid_request',
  'not_found',
  'unauthenticated',
];

/** True when a first try was turned down, rather than left uncertain. */
export function isDefiniteRefusal(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    error.body !== undefined &&
    refusals.includes(error.body.code)
  );
}

/**
 * Plain-language explanation of a failed request. Access refusals say what the
 * person can do next; the server remains the authority on what was refused.
 * Other failures keep the server's message. A correlation ID is appended when
 * the server supplied one so support can trace the exact request.
 */
export function requestErrorMessage(
  error: unknown,
  fallback = 'The request could not be completed.',
): string {
  if (error instanceof ApiRequestError && error.body) {
    const guidance = accessGuidance[error.body.code] ?? error.message;
    return `${guidance} (Reference ${error.body.correlationId})`;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

/** The server says only "not found" when a step is still missing, so that it
 * reveals nothing. Where the caller knows which step that is, it says so. */
export function explainNotFound(error: unknown, explanation: string): unknown {
  return error instanceof ApiRequestError && error.body?.code === 'not_found'
    ? new Error(explanation, { cause: error })
    : error;
}

/** Return a response's data, or throw its error as an ApiRequestError. */
export function unwrap<T>(result: { data?: T; error?: unknown }) {
  if (result.error) {
    throw new ApiRequestError(result.error);
  }
  if (result.data === undefined) {
    throw new ApiRequestError(undefined);
  }
  return result.data;
}

/** Only recognized temporary server responses can retain a prior read. Unknown
 * errors (including malformed authorization responses) fail closed. */
export function isTransientReadFailure(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    error.body !== undefined &&
    ['unavailable', 'internal_error', 'rate_limited'].includes(error.body.code)
  );
}

/** What went wrong on an account form, with the reference support can find. */
export function problemText(cause: unknown, fallback: string): string {
  if (cause instanceof TypeError) {
    return 'Could not reach Becomuna. Check your connection and try again.';
  }
  if (cause instanceof ApiRequestError && cause.body?.correlationId) {
    return `${cause.message} Reference: ${cause.body.correlationId}`;
  }
  return cause instanceof Error ? cause.message : fallback;
}
