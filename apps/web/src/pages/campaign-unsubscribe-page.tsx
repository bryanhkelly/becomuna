import {
  Button,
  EmptyState,
  Notice,
  PageFrame,
  PageHeader,
} from '@becomuna/brentwood';
import { decodeUuidPathParam } from '@becomuna/sdk';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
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
