import {
  Button,
  Field,
  Input,
  Notice,
  Panel,
  Stack,
  Switch,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDateTime } from '../lib/format.js';
import {
  confirmationChecklist,
  newPasswordErrors,
  passwordChecklist,
  type NewPasswordErrors,
} from '../lib/new-password.js';
import { invalidateSdkQuery, useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useIdentityConfirmation } from './identity-confirmation.js';

type Feedback = { tone: 'success' | 'danger'; text: string } | undefined;

function FeedbackNotice({ feedback }: { feedback: Feedback }) {
  return feedback ? (
    <Notice
      tone={feedback.tone}
      announcement={feedback.tone === 'danger' ? 'assertive' : 'polite'}
    >
      {feedback.text}
    </Notice>
  ) : null;
}

/**
 * Change the password while signed in. With a password, the current one is
 * required; a person who joined without one sets a first password after
 * confirming it is them. Other sign-ins end unless they keep them.
 */
export function PasswordPanel() {
  const { client, scopeKey } = useScopedSdk();
  const { confirmThen, dialog } = useIdentityConfirmation();
  const info = useSdkQuery(`${scopeKey}:personal-information`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/personal-information', { signal })),
  );
  const hasPassword = info.data?.hasPassword ?? true;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [errors, setErrors] = useState<NewPasswordErrors>({});
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();

  async function save() {
    setFeedback(undefined);
    const invalid = newPasswordErrors(next, repeat);
    setErrors(invalid);
    if (invalid.error || invalid.confirmationError) return;
    setPending(true);
    const command = async () => {
      const result = unwrap(
        await client.POST('/api/v1/me/password', {
          body: {
            ...(hasPassword ? { currentPassword: current } : {}),
            newPassword: next,
            signOutOtherSessions: signOutOthers,
          },
        }),
      );
      setCurrent('');
      setNext('');
      setRepeat('');
      setFeedback({
        tone: 'success',
        text:
          result.signedOutSessions > 0
            ? `Password changed. ${result.signedOutSessions} other sign-in${result.signedOutSessions === 1 ? '' : 's'} ended.`
            : 'Password changed.',
      });
      await invalidateSdkQuery(`${scopeKey}:personal-information`);
    };
    try {
      // A first password needs a recent confirmation; a change proves the
      // current password instead.
      if (hasPassword) await command();
      else await confirmThen(command);
    } catch (cause) {
      setFeedback({
        tone: 'danger',
        text: requestErrorMessage(cause, 'The password was not changed.'),
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel
      title={hasPassword ? 'Change password' : 'Set a password'}
      description={
        hasPassword
          ? 'Enter your current password, then the new one. We email you when it changes.'
          : 'You sign in with emailed codes. Set a password to sign in with it as well.'
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Stack>
          {hasPassword ? (
            <Field label="Current password">
              <Input
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(event) => setCurrent(event.target.value)}
                required
              />
            </Field>
          ) : null}
          <Field
            label="New password"
            requirements={passwordChecklist(next)}
            {...(errors.error ? { error: errors.error } : {})}
          >
            <Input
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(event) => {
                setNext(event.target.value);
                setErrors({});
              }}
              required
            />
          </Field>
          <Field
            label="Repeat new password"
            requirements={confirmationChecklist(next, repeat)}
            {...(errors.confirmationError
              ? { error: errors.confirmationError }
              : {})}
          >
            <Input
              type="password"
              autoComplete="new-password"
              value={repeat}
              onChange={(event) => {
                setRepeat(event.target.value);
                setErrors({});
              }}
              required
            />
          </Field>
          <Field
            label="Sign out everywhere else"
            description="End every other sign-in on your account. Recommended if you think someone else knows your password."
          >
            <Switch
              checked={signOutOthers}
              onChange={(event) => setSignOutOthers(event.target.checked)}
            />
          </Field>
          <Button
            type="submit"
            disabled={pending || !next || (hasPassword && !current)}
          >
            {pending
              ? 'Saving…'
              : hasPassword
                ? 'Change password'
                : 'Set password'}
          </Button>
          <FeedbackNotice feedback={feedback} />
        </Stack>
      </form>
      {dialog}
    </Panel>
  );
}

/**
 * Two-step verification: with it on, signing in with a password also needs a
 * code emailed to the sign-in address.
 */
export function TwoStepVerificationPanel() {
  const { client, scopeKey } = useScopedSdk();
  const { confirmThen, dialog } = useIdentityConfirmation();
  const key = `${scopeKey}:two-step-verification`;
  const state = useSdkQuery(key, async (signal) =>
    unwrap(await client.GET('/api/v1/me/two-step-verification', { signal })),
  );
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const enabled = state.data?.enabled ?? false;

  async function change(next: boolean) {
    setPending(true);
    setFeedback(undefined);
    try {
      await confirmThen(async () => {
        unwrap(
          await client.PUT('/api/v1/me/two-step-verification', {
            body: { enabled: next },
          }),
        );
        await invalidateSdkQuery(key);
        setFeedback({
          tone: 'success',
          text: next
            ? 'Two-step verification is on. Your next password sign-in will ask for an emailed code.'
            : 'Two-step verification is off.',
        });
      });
    } catch (cause) {
      setFeedback({
        tone: 'danger',
        text: requestErrorMessage(cause, 'The change was not saved.'),
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel
      title="Two-step verification"
      description="When you sign in with your password, also enter a code we email you. Someone who learns your password still cannot sign in without your email."
    >
      <Stack>
        {state.error ? (
          <Notice tone="danger">
            {requestErrorMessage(state.error, 'Could not load this setting.')}
          </Notice>
        ) : null}
        {state.data && !state.data.available && !enabled ? (
          <Notice tone="info">
            Set a password first. Two-step verification protects password
            sign-in.
          </Notice>
        ) : null}
        <Field
          label="Ask for an emailed code at sign-in"
          description={
            enabled && state.data?.destination
              ? `Codes go to ${state.data.destination}${state.data.enabledAt ? `. On since ${formatDateTime(state.data.enabledAt)}` : ''}.`
              : 'Codes go to your sign-in email address.'
          }
        >
          <Switch
            checked={enabled}
            disabled={
              pending ||
              !state.data ||
              (!state.data.available && !state.data.enabled)
            }
            onChange={(event) => void change(event.target.checked)}
          />
        </Field>
        <FeedbackNotice feedback={feedback} />
      </Stack>
      {dialog}
    </Panel>
  );
}
