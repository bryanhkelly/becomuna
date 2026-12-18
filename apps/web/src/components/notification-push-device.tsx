import { Field, Notice, Panel, Stack, Switch } from '@becomuna/brentwood';
import { useEffect, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import {
  applicationServerKey,
  pushDeviceState,
  pushSubscriptionBody,
  pushSupported,
  pushWorkerPath,
} from '../lib/web-push.js';
import { MutationNotice } from './mutation-notice.js';

const stateText = {
  unsupported: 'This browser cannot receive push notifications.',
  unavailable: 'Push notifications are not available yet.',
  blocked:
    'This browser blocks notifications from Becomuna. Allow them in the browser’s site settings, then turn push on.',
  on: 'Push is on for this browser.',
  off: 'Push is off for this browser.',
} as const;

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration =
    await navigator.serviceWorker.getRegistration(pushWorkerPath);
  return registration ? registration.pushManager.getSubscription() : null;
}

/**
 * Turns web push on or off for this browser. The browser subscribes with the
 * server's VAPID key and the subscription is registered with the API; which
 * notifications are pushed follows the notification preferences.
 */
export function NotificationPushDevice() {
  const { client, scopeKey } = useScopedSdk();
  const saved = useSdkQuery(`${scopeKey}:push-subscriptions`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/push-subscriptions', { signal })),
  );
  const supported = pushSupported();
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [permission, setPermission] = useState<string | undefined>(() =>
    supported ? Notification.permission : undefined,
  );
  useEffect(() => {
    if (!supported) return;
    let live = true;
    void currentSubscription().then(
      (subscription) => {
        if (live) setEndpoint(subscription?.endpoint ?? null);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [supported, saved.data]);
  const mutation = useSdkMutation<unknown>();
  const registered = (saved.data?.items ?? []).map((item) => item.endpoint);
  const state = pushDeviceState({
    supported,
    publicKey: saved.data?.publicKey,
    permission,
    endpoint,
    registered,
  });
  const others = registered.filter((item) => item !== endpoint).length;

  function turnOn(publicKey: string) {
    void mutation.execute(
      async (idempotencyKey) => {
        const granted = await Notification.requestPermission();
        setPermission(granted);
        if (granted !== 'granted')
          throw new Error('Notifications were not allowed in this browser.');
        const registration =
          await navigator.serviceWorker.register(pushWorkerPath);
        await navigator.serviceWorker.ready;
        const subscription =
          (await registration.pushManager.getSubscription()) ??
          (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: applicationServerKey(publicKey),
          }));
        const body = pushSubscriptionBody(
          subscription.toJSON(),
          navigator.userAgent,
        );
        if (!body) throw new Error('This browser did not give a push key.');
        const result = unwrap(
          await client.PUT('/api/v1/me/push-subscriptions', {
            body: { ...body, idempotencyKey },
          }),
        );
        setEndpoint(body.endpoint);
        return result;
      },
      { intent: 'push:on', refresh: [saved.refetch] },
    );
  }

  function turnOff() {
    void mutation.execute(
      async () => {
        const subscription = await currentSubscription();
        if (!subscription) return { removed: false };
        const result = unwrap(
          await client.POST('/api/v1/me/push-subscriptions/removal', {
            body: { endpoint: subscription.endpoint },
          }),
        );
        await subscription.unsubscribe();
        setEndpoint(null);
        return result;
      },
      { intent: 'push:off', refresh: [saved.refetch] },
    );
  }

  const publicKey = saved.data?.publicKey ?? null;
  const description =
    others > 0
      ? `${stateText[state]} It is also on for ${others} other ${others === 1 ? 'browser' : 'browsers'}.`
      : stateText[state];
  return (
    <Panel
      title="Push notifications"
      description="Security notices and emergencies are always pushed. Other notifications follow your preferences above. Receipts and records are never pushed, and quiet hours hold all but security and emergency pushes."
    >
      <Stack>
        <Field
          label="Push to this browser"
          layout="row"
          description={description}
        >
          <Switch
            checked={state === 'on'}
            disabled={
              saved.loading ||
              mutation.pending ||
              !saved.data ||
              state === 'unsupported' ||
              state === 'unavailable' ||
              state === 'blocked'
            }
            onChange={(event) => {
              if (event.target.checked && publicKey) turnOn(publicKey);
              else if (!event.target.checked) turnOff();
            }}
          />
        </Field>
        {saved.error instanceof Error ? (
          <Notice tone="danger">
            Your push settings could not be loaded: {saved.error.message}
          </Notice>
        ) : null}
        <MutationNotice
          error={mutation.error}
          refreshError={mutation.refreshError}
          accepted={mutation.accepted ? 'Push setting saved.' : undefined}
        />
      </Stack>
    </Panel>
  );
}
