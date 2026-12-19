import {
  ActionDialog,
  Button,
  Notice,
  Panel,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDate } from '../lib/format.js';
import { invalidateSdkQuery, useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useIdentityConfirmation } from './identity-confirmation.js';

type Feedback = { tone: 'success' | 'danger'; text: string } | undefined;

/** Saves the export the server already returned to this person as a JSON file. */
function saveJson(data: unknown, filename: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json;charset=utf-8',
    }),
  );
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Download a copy of everything on the account. */
export function DataExportPanel() {
  const { client } = useScopedSdk();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();

  async function download() {
    setPending(true);
    setFeedback(undefined);
    try {
      const exported = unwrap(await client.GET('/api/v1/me/data-export', {}));
      saveJson(
        exported,
        `becomuna-account-${exported.exportedAt.slice(0, 10)}.json`,
      );
      setFeedback({
        tone: 'success',
        text: exported.complete
          ? 'Your data was downloaded.'
          : 'Your data was downloaded. Some long lists were cut short; download again later or contact support for the rest.',
      });
    } catch (cause) {
      setFeedback({
        tone: 'danger',
        text: requestErrorMessage(cause, 'Your data could not be downloaded.'),
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel
      title="Download your data"
      description="A JSON file with your profile, settings, notification choices, classes and events, purchases, recorded activity and sign-ins. Files and media you uploaded are not included."
    >
      <Stack>
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() => void download()}
        >
          {pending ? 'Preparing…' : 'Download my data'}
        </Button>
        {feedback ? (
          <Notice
            tone={feedback.tone}
            announcement={feedback.tone === 'danger' ? 'assertive' : 'polite'}
          >
            {feedback.text}
          </Notice>
        ) : null}
      </Stack>
    </Panel>
  );
}

/**
 * Ask to close the account. Closing is scheduled 30 days out and can be
 * cancelled until then.
 */
export function AccountClosurePanel() {
  const { client, scopeKey } = useScopedSdk();
  const { confirmThen, dialog } = useIdentityConfirmation();
  const key = `${scopeKey}:account-closure`;
  const closure = useSdkQuery(key, async (signal) =>
    unwrap(await client.GET('/api/v1/me/account-closure', { signal })),
  );
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const scheduled =
    closure.data?.state === 'scheduled' ? closure.data.closure : null;

  async function request() {
    setPending(true);
    setFeedback(undefined);
    try {
      await confirmThen(async () => {
        unwrap(await client.POST('/api/v1/me/account-closure', {}));
        await invalidateSdkQuery(key);
        setAsking(false);
        setFeedback({
          tone: 'success',
          text: 'Closure requested. We emailed you the date and how to cancel.',
        });
      });
    } catch (cause) {
      setFeedback({
        tone: 'danger',
        text: requestErrorMessage(cause, 'The request was not made.'),
      });
    } finally {
      setPending(false);
    }
  }

  async function cancel() {
    setPending(true);
    setFeedback(undefined);
    try {
      unwrap(await client.DELETE('/api/v1/me/account-closure', {}));
      await invalidateSdkQuery(key);
      setFeedback({
        tone: 'success',
        text: 'Closure cancelled. Your account stays open.',
      });
    } catch (cause) {
      setFeedback({
        tone: 'danger',
        text: requestErrorMessage(cause, 'The closure was not cancelled.'),
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel
      title="Close your account"
      description="Ask for your account to be closed. The request is scheduled 30 days ahead so you can change your mind. Records organizations must keep, such as transcripts and receipts, stay with them."
    >
      <Stack>
        {closure.error ? (
          <Notice tone="danger">
            {requestErrorMessage(closure.error, 'Could not load this.')}
          </Notice>
        ) : null}
        {scheduled ? (
          <>
            <Notice tone="attention">
              Your account is scheduled to close on{' '}
              {formatDate(scheduled.scheduledFor)}. You can cancel until then.
            </Notice>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => void cancel()}
            >
              Cancel closure
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="destructive"
            disabled={pending || !closure.data}
            onClick={() => setAsking(true)}
          >
            Close my account
          </Button>
        )}
        {feedback ? (
          <Notice
            tone={feedback.tone}
            announcement={feedback.tone === 'danger' ? 'assertive' : 'polite'}
          >
            {feedback.text}
          </Notice>
        ) : null}
      </Stack>
      <ActionDialog
        open={asking}
        title="Close your account?"
        description="Your closure request will be scheduled 30 days from today. Until then you can sign in and cancel it. Download your data first if you want a copy."
        confirmLabel="Request closure"
        destructive
        pending={pending}
        onConfirm={() => void request()}
        onClose={() => setAsking(false)}
      />
      {dialog}
    </Panel>
  );
}
