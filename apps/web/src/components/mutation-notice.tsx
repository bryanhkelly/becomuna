import { Notice } from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';

function message(error: unknown): string {
  return requestErrorMessage(error, 'The change could not be saved.');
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
          <strong>Changes were not saved.</strong> {message(error)}
        </Notice>
      ) : null}
      {refreshError != null ? (
        <Notice tone="attention" announcement="polite">
          Your changes were saved, but this page could not refresh. Reload it
          before making another change.
        </Notice>
      ) : null}
    </>
  );
}
