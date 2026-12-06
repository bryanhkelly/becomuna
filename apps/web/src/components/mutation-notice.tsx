import { WorkspaceNotice } from '@becomuna/brentwood';
import { ApiRequestError } from '../lib/api-error.js';

function message(error: unknown): string {
  if (error instanceof ApiRequestError && error.body)
    return `${error.message} (${error.body.correlationId})`;
  return error instanceof Error ? error.message : 'The command failed.';
}

export function MutationNotice({
  error,
  refreshError,
}: {
  error: unknown;
  refreshError: unknown;
}) {
  return (
    <>
      {error != null ? (
        <WorkspaceNotice tone="danger" announcement="assertive">
          <strong>Command not applied.</strong> {message(error)}
        </WorkspaceNotice>
      ) : null}
      {refreshError != null ? (
        <WorkspaceNotice tone="attention">
          The command was accepted, but the refreshed view could not be loaded.
          Refresh before submitting again.
        </WorkspaceNotice>
      ) : null}
    </>
  );
}
