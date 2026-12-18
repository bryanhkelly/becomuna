import {
  Button,
  Field,
  Inline,
  Input,
  Notice,
  Panel,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { invalidateSdkQuery, useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useIdentityConfirmation } from './identity-confirmation.js';

function failure(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

export interface SignInDevice {
  id: string;
  label: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  current: boolean;
  activeSessions: number;
}

/** The name a device is shown by: the person's own label, else when it was
 * first used. Nothing is derived from the browser. */
export function deviceName(device: SignInDevice): string {
  if (device.label) return device.label;
  return device.current
    ? 'This device'
    : `Device first used ${formatDateTime(device.firstSeenAt)}`;
}

/** Devices this account has signed in from. A person can name one, and forget
 * one they no longer use, which signs it out; its next sign-in alerts again. */
export function AccountDevicesPanel() {
  const { client, scopeKey } = useScopedSdk();
  const key = `${scopeKey}:account-devices`;
  const inventory = useSdkQuery(
    key,
    async (signal) =>
      unwrap(await client.GET('/api/v1/auth/devices', { signal })).data,
  );
  const rename = useSdkMutation<{ id: string; label: string | null }>();
  const forget = useSdkMutation<{ revokedCount: number }>();
  const [editing, setEditing] = useState<string>();
  const [draft, setDraft] = useState('');
  const [outcome, setOutcome] = useState<string>();
  const [confirmFailure, setFailure] = useState<unknown>();
  const { confirmThen, dialog } = useIdentityConfirmation();
  const refresh = [
    () => invalidateSdkQuery(key),
    () => invalidateSdkQuery(`${scopeKey}:account-sessions`),
  ];

  async function saveName(deviceId: string) {
    setOutcome(undefined);
    const label = draft.trim() || null;
    const accepted = await rename.execute(
      async () =>
        unwrap(
          await client.PATCH('/api/v1/auth/devices/{deviceId}', {
            params: { path: { deviceId } },
            body: { label },
          }),
        ),
      { intent: `rename-device:${deviceId}`, refresh },
    );
    if (accepted) {
      setEditing(undefined);
      setOutcome(label ? `Device named ${label}.` : 'Device name cleared.');
    }
  }

  async function forgetDevice(device: SignInDevice) {
    setOutcome(undefined);
    setFailure(undefined);
    await confirmThen(async () => {
      const accepted = await forget.execute(
        async () =>
          unwrap(
            await client.DELETE('/api/v1/auth/devices/{deviceId}', {
              params: { path: { deviceId: device.id } },
            }),
          ),
        { intent: `forget-device:${device.id}`, refresh },
      );
      if (accepted) {
        const count = accepted.revokedCount;
        setOutcome(
          `${deviceName(device)} is forgotten${
            count > 0
              ? ` and signed out of ${count} ${count === 1 ? 'session' : 'sessions'}`
              : ''
          }.`,
        );
      }
    });
  }

  const error = rename.error ?? forget.error ?? confirmFailure;
  const devices = inventory.data ?? [];
  return (
    <Panel
      title="Your devices"
      description="Browsers this account has signed in from. Forget a device you no longer use; it is signed out, and its next sign-in sends you an alert."
    >
      <Stack>
        {error !== undefined ? (
          <Notice tone="danger">
            {failure(error, 'The device could not be changed. Try again.')}
          </Notice>
        ) : outcome ? (
          <Notice tone="success">{outcome}</Notice>
        ) : null}
        {inventory.data === undefined && inventory.loading ? (
          <p>Loading devices.</p>
        ) : inventory.data === undefined && inventory.error !== undefined ? (
          <Notice tone="danger">
            {failure(inventory.error, 'Devices could not be loaded.')}
          </Notice>
        ) : devices.length === 0 ? (
          <p>No devices are recorded for this account yet.</p>
        ) : (
          <ul className="workspace-list">
            {devices.map((device) => (
              <li key={device.id}>
                <Stack>
                  <strong>{deviceName(device)}</strong>
                  <span>
                    Last used{' '}
                    <time dateTime={device.lastSeenAt}>
                      {formatDateTime(device.lastSeenAt)}
                    </time>
                    {' · '}
                    {device.activeSessions === 1
                      ? '1 active sign-in'
                      : `${device.activeSessions} active sign-ins`}
                  </span>
                  {editing === device.id ? (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void saveName(device.id);
                      }}
                    >
                      <Stack>
                        <Field
                          label="Device name"
                          description="For example, Work laptop. Leave empty to clear it."
                        >
                          <Input
                            value={draft}
                            maxLength={60}
                            onChange={(event) => setDraft(event.target.value)}
                          />
                        </Field>
                        <Inline>
                          <Button type="submit" disabled={rename.pending}>
                            Save name
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setEditing(undefined)}
                          >
                            Cancel
                          </Button>
                        </Inline>
                      </Stack>
                    </form>
                  ) : (
                    <Inline>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setEditing(device.id);
                          setDraft(device.label ?? '');
                        }}
                      >
                        Rename
                      </Button>
                      {device.current ? null : (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={forget.pending}
                          onClick={() =>
                            void forgetDevice(device).catch(setFailure)
                          }
                        >
                          Forget device
                        </Button>
                      )}
                    </Inline>
                  )}
                </Stack>
              </li>
            ))}
          </ul>
        )}
      </Stack>
      {dialog}
    </Panel>
  );
}
