import {
  Button,
  Field,
  Inline,
  Input,
  Notice,
  Panel,
  Stack,
} from '@becomuna/brentwood';
import { useEffect, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDateTime } from '../lib/format.js';
import { invalidateSdkQuery, useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useIdentityConfirmation } from './identity-confirmation.js';

type Feedback = { tone: 'success' | 'danger' | 'info'; text: string };

function Message({ feedback }: { feedback: Feedback | undefined }) {
  return feedback ? (
    <Notice
      tone={feedback.tone}
      announcement={feedback.tone === 'danger' ? 'assertive' : 'polite'}
    >
      {feedback.text}
    </Notice>
  ) : null;
}

function usePersonalInformation() {
  const { client, scopeKey } = useScopedSdk();
  const key = `${scopeKey}:personal-information`;
  const query = useSdkQuery(key, async (signal) =>
    unwrap(await client.GET('/api/v1/me/personal-information', { signal })),
  );
  return { ...query, key, client };
}

/** Name, preferred name and contact phone on the person's own account. */
export function PersonalInformationPanel() {
  const info = usePersonalInformation();
  const [givenName, setGivenName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [preferredName, setPreferredName] = useState('');
  const [phone, setPhone] = useState('');
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();

  useEffect(() => {
    if (!info.data) return;
    setGivenName(info.data.givenName);
    setFamilyName(info.data.familyName);
    setPreferredName(info.data.preferredName ?? '');
    setPhone(info.data.phone ?? '');
  }, [info.data]);

  async function save() {
    setPending(true);
    setFeedback(undefined);
    try {
      unwrap(
        await info.client.PUT('/api/v1/me/personal-information', {
          body: {
            givenName: givenName.trim(),
            familyName: familyName.trim(),
            preferredName: preferredName.trim() || null,
            phone: phone.trim() || null,
          },
        }),
      );
      await invalidateSdkQuery(info.key);
      setFeedback({ tone: 'success', text: 'Personal information saved.' });
    } catch (cause) {
      setFeedback({
        tone: 'danger',
        text: requestErrorMessage(cause, 'Your changes were not saved.'),
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel
      title="Personal information"
      description="Your name as organizations see it on records and rosters. Your phone is for contact; it is not used to sign in."
    >
      {info.error ? (
        <Notice tone="danger">
          {requestErrorMessage(info.error, 'Could not load your information.')}
        </Notice>
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Stack>
          <Field label="First name">
            <Input
              autoComplete="given-name"
              value={givenName}
              onChange={(event) => setGivenName(event.target.value)}
              required
            />
          </Field>
          <Field label="Last name">
            <Input
              autoComplete="family-name"
              value={familyName}
              onChange={(event) => setFamilyName(event.target.value)}
              required
            />
          </Field>
          <Field
            label="Preferred name"
            description="Optional. The name you would like people to use."
          >
            <Input
              autoComplete="nickname"
              value={preferredName}
              onChange={(event) => setPreferredName(event.target.value)}
            />
          </Field>
          <Field label="Phone" description="Optional.">
            <Input
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
            />
          </Field>
          <Button
            type="submit"
            disabled={
              pending || !info.data || !givenName.trim() || !familyName.trim()
            }
          >
            {pending ? 'Saving…' : 'Save personal information'}
          </Button>
          <Message feedback={feedback} />
        </Stack>
      </form>
    </Panel>
  );
}

/**
 * Change the sign-in email: a code goes to the new address, and the change
 * happens only when that code is entered here.
 */
export function SignInEmailPanel() {
  const info = usePersonalInformation();
  const { confirmThen, dialog } = useIdentityConfirmation();
  const [email, setEmail] = useState('');
  const [change, setChange] = useState<{ id: string; email: string }>();
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();

  async function request() {
    setPending(true);
    setFeedback(undefined);
    try {
      await confirmThen(async () => {
        const started = unwrap(
          await info.client.POST('/api/v1/me/email-change', {
            body: { email: email.trim() },
          }),
        );
        setChange({ id: started.emailChangeId, email: started.email });
        setCode('');
        setFeedback({
          tone: 'info',
          text: `We sent an 8-digit code to ${started.email}. Enter it within 10 minutes.`,
        });
      });
    } catch (cause) {
      setFeedback({
        tone: 'danger',
        text: requestErrorMessage(cause, 'The code could not be sent.'),
      });
    } finally {
      setPending(false);
    }
  }

  async function confirm() {
    if (!change) return;
    setPending(true);
    setFeedback(undefined);
    try {
      unwrap(
        await info.client.POST('/api/v1/me/email-change/confirmation', {
          body: { emailChangeId: change.id, code: code.trim() },
        }),
      );
      setChange(undefined);
      setEmail('');
      setCode('');
      await invalidateSdkQuery(info.key);
      setFeedback({
        tone: 'success',
        text: 'Your sign-in email changed. We let your previous address know.',
      });
    } catch (cause) {
      setFeedback({
        tone: 'danger',
        text: requestErrorMessage(cause, 'The code was not accepted.'),
      });
    } finally {
      setPending(false);
    }
  }

  const pendingChange = info.data?.pendingEmailChange;
  return (
    <Panel
      title="Sign-in email"
      description={
        info.data
          ? `You sign in with ${info.data.email}. Account email, such as security notices, goes there too.`
          : 'The address you sign in with.'
      }
    >
      <Stack>
        {pendingChange && !change ? (
          <Notice tone="info">
            A change to {pendingChange.email} is waiting for its code until{' '}
            {formatDateTime(pendingChange.expiresAt)}. Request a new code to
            continue.
          </Notice>
        ) : null}
        {change ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            <Stack>
              <Field label={`Code sent to ${change.email}`}>
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  required
                />
              </Field>
              <Inline>
                <Button type="submit" disabled={pending || !code.trim()}>
                  Confirm new email
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    setChange(undefined);
                    setFeedback(undefined);
                  }}
                >
                  Cancel
                </Button>
              </Inline>
            </Stack>
          </form>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void request();
            }}
          >
            <Stack>
              <Field label="New sign-in email">
                <Input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </Field>
              <Button type="submit" disabled={pending || !email.trim()}>
                Send confirmation code
              </Button>
            </Stack>
          </form>
        )}
        <Message feedback={feedback} />
      </Stack>
      {dialog}
    </Panel>
  );
}
