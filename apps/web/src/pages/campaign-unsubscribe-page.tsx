import {
  Button,
  EmptyState,
  Notice,
  PageFrame,
  PageHeader,
} from '@becomuna/brentwood';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { publicApi } from '../lib/api.js';

type UnsubscribeState =
  | { status: 'ready' }
  | { status: 'pending' }
  | { status: 'done'; organizationName: string }
  | { status: 'invalid' }
  | { status: 'failed' };

/**
 * Public page behind the link in campaign email. Opening it changes nothing;
 * only the button records the unsubscribe, so link scanners cannot.
 */
export function CampaignUnsubscribePage() {
  const { token: tokenParam = '' } = useParams();
  const token = decodeUuidPathParam(tokenParam);
  const [state, setState] = useState<UnsubscribeState>({ status: 'ready' });

  if (!token) {
    return (
      <PageFrame id="main-content" width="reading" tabIndex={-1}>
        <EmptyState title="Unsubscribe link not valid" kind="records" />
      </PageFrame>
    );
  }

  async function unsubscribe(value: string) {
    setState({ status: 'pending' });
    try {
      const result = await publicApi().POST(
        '/api/v1/public/campaign-unsubscribes/{token}',
        { params: { path: { token: value } } },
      );
      if (result.data) {
        setState({
          status: 'done',
          organizationName: result.data.organizationName,
        });
      } else {
        setState({
          status: result.response.status === 404 ? 'invalid' : 'failed',
        });
      }
    } catch {
      setState({ status: 'failed' });
    }
  }

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader title="Unsubscribe from email" />
      {state.status === 'done' ? (
        <Notice tone="success" announcement="polite">
          You will no longer receive campaign email from{' '}
          {state.organizationName}. Account and learning notifications are not
          affected; change those in your notification settings.
        </Notice>
      ) : state.status === 'invalid' ? (
        <Notice tone="danger" announcement="assertive">
          This unsubscribe link is not valid.
        </Notice>
      ) : (
        <>
          <p>
            Stop campaign email from the organization that sent this message.
            Account and learning notifications are not affected.
          </p>
          {state.status === 'failed' ? (
            <Notice tone="danger" announcement="assertive">
              Your choice was not saved. Try again.
            </Notice>
          ) : null}
          <Button
            type="button"
            disabled={state.status === 'pending'}
            onClick={() => void unsubscribe(token)}
          >
            {state.status === 'pending' ? 'Unsubscribing' : 'Unsubscribe'}
          </Button>
        </>
      )}
    </PageFrame>
  );
}

type NotificationEmailChoice =
  | 'alerts'
  | 'learning'
  | 'communications'
  | 'purchases'
  | 'schedule'
  | 'summary';

const notificationChoiceText: Record<NotificationEmailChoice, string> = {
  alerts: 'You will no longer receive action-needed email.',
  learning: 'You will no longer receive learning update email.',
  communications: 'You will no longer receive message email.',
  purchases: 'You will no longer receive purchase email.',
  schedule: 'You will no longer receive schedule and reminder email.',
  summary: 'Your email summary is turned off.',
};

type NotificationUnsubscribeState =
  | { status: 'ready' }
  | { status: 'pending' }
  | { status: 'done'; choice: NotificationEmailChoice }
  | { status: 'invalid' }
  | { status: 'failed' };

/**
 * Public page behind the link in optional notification email and summaries.
 * Opening it changes nothing; only the button turns that kind of email off,
 * so link scanners cannot. Turning it back on needs sign-in.
 */
export function NotificationUnsubscribePage() {
  const { token: tokenParam = '' } = useParams();
  const token = decodeUuidPathParam(tokenParam);
  const [state, setState] = useState<NotificationUnsubscribeState>({
    status: 'ready',
  });

  if (!token) {
    return (
      <PageFrame id="main-content" width="reading" tabIndex={-1}>
        <EmptyState title="Unsubscribe link not valid" kind="records" />
      </PageFrame>
    );
  }

  async function unsubscribe(value: string) {
    setState({ status: 'pending' });
    try {
      const result = await publicApi().POST(
        '/api/v1/public/notification-unsubscribes/{token}',
        { params: { path: { token: value } } },
      );
      if (result.data) {
        setState({ status: 'done', choice: result.data.choice });
      } else {
        setState({
          status: result.response.status === 404 ? 'invalid' : 'failed',
        });
      }
    } catch {
      setState({ status: 'failed' });
    }
  }

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader title="Stop this kind of email" />
      {state.status === 'done' ? (
        <Notice tone="success" announcement="polite">
          {notificationChoiceText[state.choice]} You still see these updates in
          Becomuna, and account, security and official-record email continues.
          To turn it back on, sign in and open your{' '}
          <Link to="/me/settings/notifications">notification settings</Link>.
        </Notice>
      ) : state.status === 'invalid' ? (
        <Notice tone="danger" announcement="assertive">
          This unsubscribe link is not valid.
        </Notice>
      ) : (
        <>
          <p>
            Stop email like the one that brought you here. You will still see
            these updates in Becomuna, and account, security and official-record
            email is not affected.
          </p>
          {state.status === 'failed' ? (
            <Notice tone="danger" announcement="assertive">
              Your choice was not saved. Try again.
            </Notice>
          ) : null}
          <Button
            type="button"
            disabled={state.status === 'pending'}
            onClick={() => void unsubscribe(token)}
          >
            {state.status === 'pending' ? 'Unsubscribing' : 'Unsubscribe'}
          </Button>
        </>
      )}
    </PageFrame>
  );
}

/**
 * Public page behind the link in event invitation email. It stops invitations
 * from every organizer to the address that received the link.
 */
export function InvitationEmailStopPage() {
  return (
    <EmailStopPage
      title="Stop invitations and reference requests"
      about="Stop event invitations and requests for references from everyone who uses Becomuna."
      done="Becomuna will not send event invitations or reference requests to your address again."
    />
  );
}

/** Public page behind the link in email about a program someone asked about.
 * It stops only that organization's email about its programs. */
export function ProgramEmailStopPage() {
  return (
    <EmailStopPage
      title="Stop email about programs"
      about="Stop email about programs from the organization that sent this message. What you asked them stays with them, and they can still answer you."
      done="You will not get more email about this organization’s programs, unless you ask for it again on one of their pages."
    />
  );
}

function EmailStopPage({
  title,
  about,
  done,
}: {
  title: string;
  about: string;
  done: string;
}) {
  const { token: tokenParam = '' } = useParams();
  const token = decodeUuidPathParam(tokenParam);
  const [status, setStatus] = useState<
    'ready' | 'pending' | 'done' | 'invalid' | 'failed'
  >('ready');

  if (!token) {
    return (
      <PageFrame id="main-content" width="reading" tabIndex={-1}>
        <EmptyState title="Link not valid" kind="records" />
      </PageFrame>
    );
  }

  async function stop(value: string) {
    setStatus('pending');
    try {
      const { response } = await publicApi().POST(
        '/api/v1/public/event-invitation-email-stops/{token}',
        { params: { path: { token: value } } },
      );
      setStatus(
        response.ok ? 'done' : response.status === 404 ? 'invalid' : 'failed',
      );
    } catch {
      setStatus('failed');
    }
  }

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader title={title} />
      {status === 'done' ? (
        <Notice tone="success" announcement="polite">
          {done}
        </Notice>
      ) : status === 'invalid' ? (
        <Notice tone="danger" announcement="assertive">
          This link is not valid.
        </Notice>
      ) : (
        <>
          <p>{about}</p>
          {status === 'failed' ? (
            <Notice tone="danger" announcement="assertive">
              Your choice was not saved. Try again.
            </Notice>
          ) : null}
          <Button
            type="button"
            disabled={status === 'pending'}
            onClick={() => void stop(token)}
          >
            {status === 'pending' ? 'Stopping' : 'Stop these emails'}
          </Button>
        </>
      )}
    </PageFrame>
  );
}
