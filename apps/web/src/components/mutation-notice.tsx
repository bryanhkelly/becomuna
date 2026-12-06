import { Notice } from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import { ApiRequestError } from '../lib/api-error.js';

function message(error: unknown): string {
  if (error instanceof ApiRequestError && error.body)
    return `${error.message} (${error.body.correlationId})`;
  return error instanceof Error ? error.message : 'The command failed.';
}

export function MutationNotice({
  error,
  refreshError,
  accepted,
}: {
  error: unknown;
  refreshError: unknown;
  accepted?: ReactNode;
}) {
  return (
    <>
      {accepted != null ? (
        <Notice tone="success" announcement="polite">
          {accepted}
        </Notice>
      ) : null}
      {error != null ? (
        <Notice tone="danger" announcement="assertive">
          <strong>Command not applied.</strong> {message(error)}
        </Notice>
      ) : null}
      {refreshError != null ? (
        <Notice tone="attention" announcement="polite">
          The command was accepted, but the refreshed view could not be loaded.
          Refresh before submitting again.
        </Notice>
      ) : null}
    </>
  );
}
