import {
  Button,
  Inline,
  Link as TextLink,
  Notice,
  PageFrame,
  PageHeader,
  Spinner,
  Stack,
} from '@becomuna/brentwood';
import { classifyNotification, decodeUuidPathParam } from '@becomuna/sdk';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import {
  notificationDestination,
  notificationWorkspace,
} from '../lib/notification-presentation.js';
import {
  useNotificationActions,
  useNotificationAudience,
} from '../lib/notifications.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { workspaceStep } from '../lib/notification-workspace.js';

/**
 * Opens one notification from anywhere: an email, a phone alert or the bell in
 * another workspace. It changes to the workspace the notification belongs to,
 * marks it read and goes to what it is about. Changing the workspace mounts
 * this page again, so each visit takes the next step.
 */
export function NotificationOpen() {
  const id = decodeUuidPathParam(useParams()['notificationId'] ?? '') ?? '';
  const scoped = useScopedSdk();
  const { client, scopeKey, contextPending } = scoped;
  const { selectContext, selectOrganization, selectOperation } = scoped;
  const audience = useNotificationAudience();
  const actions = useNotificationActions();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  const taken = useRef('');
  const query = useSdkQuery(
    `${scopeKey}:notification:${id}`,
    async (signal) => {
      if (!id) return null;
      const result = await client.GET(
        '/api/v1/me/notifications/{notificationId}',
        { signal, params: { path: { notificationId: id } } },
      );
      return result.response.status === 404 ? null : unwrap(result);
    },
  );
  const notification = query.data;
  const subject = notification ? classifyNotification(notification) : undefined;
  const destination = subject
    ? notificationDestination(subject, audience, notification?.context)
    : '/notifications';
  const step = workspaceStep(
    subject ? notificationWorkspace(subject, destination) : {},
    scoped,
  );
  const stepKey = `${scopeKey}:${step.kind}:${'id' in step ? step.id : ''}`;

  useEffect(() => {
    if (!notification || contextPending || failed) return;
    if (step.kind === 'choose' || taken.current === stepKey) return;
    taken.current = stepKey;
    const change = async () => {
      if (step.kind === 'context') await selectContext(step.id);
      else if (step.kind === 'organization') await selectOrganization(step.id);
      else if (step.kind === 'operation') selectOperation(step.id);
      else {
        // Opening the page matters more than recording that it was read.
        if (notification.state === 'unread')
          await actions.setStatus(notification.id, 'read');
        void navigate(destination, { replace: true });
      }
    };
    void change().catch(() => setFailed(true));
  });

  const all = (
    <TextLink asChild>
      <Link to="/notifications">See all notifications</Link>
    </TextLink>
  );
  return (
    <PageFrame id="main-content" tabIndex={-1}>
      <PageHeader title="Open notification" />
      <Stack>
        {failed ? (
          <Notice tone="danger">
            The workspace could not be changed.{' '}
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                taken.current = '';
                setFailed(false);
              }}
            >
              Try again
            </Button>
          </Notice>
        ) : query.error ? (
          <Notice tone="danger">
            The notification could not be loaded.{' '}
            <Button
              type="button"
              variant="secondary"
              onClick={() => void query.refetch()}
            >
              Try again
            </Button>
          </Notice>
        ) : notification === null ? (
          <Notice tone="attention">
            This notification was not found. It may have been sent to a
            different account. {all}
          </Notice>
        ) : step.kind === 'choose' ? (
          <>
            <p>Choose where to open it.</p>
            <Inline>
              {step.organizations.map((item) => (
                <Button
                  key={item.organizationId}
                  type="button"
                  variant="outline"
                  disabled={contextPending}
                  onClick={() =>
                    void selectOrganization(item.organizationId).catch(() =>
                      setFailed(true),
                    )
                  }
                >
                  {item.name}
                </Button>
              ))}
            </Inline>
          </>
        ) : (
          <Spinner label="Opening notification…" />
        )}
      </Stack>
    </PageFrame>
  );
}
