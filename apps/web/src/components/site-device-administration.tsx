import {
  Button,
  DirectoryTable,
  Inline,
  Notice,
  Panel,
  QueryState,
  RecordFacts,
  Stack,
  StatusBadge,
  Typography,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useRef, useState } from 'react';
import { unwrap } from '../lib/api.js';
import {
  forgetClassroomDevice,
  newDeviceKey,
  readClassroomDevice,
  saveClassroomDevice,
} from '../lib/classroom-device.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import { OperationForm, formText } from './operation-form.js';

type Device =
  paths['/api/v1/sites/{siteId}/devices']['get']['responses'][200]['content']['application/json']['items'][number];
type DeviceState = Device['state'];

const stateLabel: Record<DeviceState, string> = {
  active: 'Active',
  suspended: 'Suspended',
  retired: 'Retired',
};

function categoriesFrom(value: unknown) {
  return [
    ...new Set(
      formText(value)
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The form's retry key names the record, so a retried save is a replay. */
function commandIdFrom(value: unknown) {
  const key = formText(value);
  return uuidPattern.test(key) ? key : crypto.randomUUID();
}

/** Registered classroom devices and the site's device policy. Suspending or
 * retiring a device ends its open classroom connections at once. */
export function SiteDeviceAdministration({ siteId }: { siteId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const path = { siteId };
  const [thisDevice, setThisDevice] = useState(readClassroomDevice);
  // A retried registration resends the same device id and key.
  const pendingKey = useRef<{ deviceId: string; deviceKey: string }>(undefined);
  const devices = useSdkQuery(
    `${scopeKey}:site-devices:${siteId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/sites/{siteId}/devices', {
          headers,
          signal,
          params: { path },
        }),
      ),
  );
  const policy = useSdkQuery(
    `${scopeKey}:site-device-policy:${siteId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/sites/{siteId}/device-policy', {
          headers,
          signal,
          params: { path },
        }),
      ),
  );
  const stateChange = useSdkMutation<{
    deviceId: string;
    state: DeviceState;
  }>();
  const current = policy.data?.policy ?? null;
  const thisDeviceHere = thisDevice?.siteId === siteId ? thisDevice : null;

  async function setState(deviceId: string, state: DeviceState) {
    await stateChange.execute(
      async () =>
        unwrap(
          await client.POST('/api/v1/sites/{siteId}/devices/{deviceId}/state', {
            headers,
            params: { path: { siteId, deviceId } },
            body: { state },
          }),
        ),
      { refresh: [devices.refetch] },
    );
  }

  const columns: DirectoryColumn<Device>[] = [
    {
      id: 'label',
      title: 'Device',
      render: (device) =>
        device.deviceId === thisDeviceHere?.deviceId
          ? `${device.label} (this device)`
          : device.label,
    },
    { id: 'category', title: 'Category', render: (device) => device.category },
    {
      id: 'managed',
      title: 'Managed',
      render: (device) => (device.managed ? 'Managed' : 'Unmanaged'),
    },
    {
      id: 'state',
      title: 'Status',
      render: (device) => (
        <StatusBadge tone={device.state === 'active' ? 'success' : 'danger'}>
          {stateLabel[device.state]}
        </StatusBadge>
      ),
    },
    {
      id: 'lastSeen',
      title: 'Last paired',
      render: (device) =>
        device.lastSeenAt ? dateTime(device.lastSeenAt) : 'Never',
    },
    {
      id: 'connections',
      title: 'Open connections',
      render: (device) => String(device.openConnections),
    },
    {
      id: 'actions',
      title: 'Actions',
      render: (device) =>
        device.state === 'retired' ? (
          'None'
        ) : (
          <Inline>
            {device.state === 'active' ? (
              <Button
                variant="outline"
                disabled={stateChange.pending}
                onClick={() => void setState(device.deviceId, 'suspended')}
              >
                Suspend {device.label}
              </Button>
            ) : (
              <Button
                variant="outline"
                disabled={stateChange.pending}
                onClick={() => void setState(device.deviceId, 'active')}
              >
                Reactivate {device.label}
              </Button>
            )}
            <Button
              variant="outline"
              disabled={stateChange.pending}
              onClick={() => void setState(device.deviceId, 'retired')}
            >
              Retire {device.label}
            </Button>
          </Inline>
        ),
    },
  ];

  return (
    <Stack>
      <Panel
        title="Classroom devices"
        description="Shared devices registered to this site. A registered device pairs with a running classroom only while it is active and the site policy allows its category."
      >
        <Stack>
          <MutationNotice
            error={stateChange.error}
            refreshError={stateChange.refreshError}
            accepted={stateChange.accepted ? 'Device status changed.' : null}
          />
          <DirectoryTable
            label="Registered classroom devices"
            caption="Devices registered to this site."
            rows={devices.data?.items ?? []}
            columns={columns}
            rowKey={(device) => device.deviceId}
            loading={devices.loading ? 'Loading devices.' : false}
            {...(devices.error instanceof Error
              ? {
                  error: devices.error.message,
                  onRetry: () => void devices.refetch(),
                }
              : {})}
          />
          {thisDeviceHere ? (
            <Notice tone="info">
              This browser is registered here as {thisDeviceHere.label}.
              Learners can choose “Site-registered device” in Classroom Connect
              on it.
            </Notice>
          ) : (
            <Stack gap="compact">
              <Typography as="h3">Register this device</Typography>
              <Typography as="p">
                Register the browser you are using now, for example a classroom
                tablet. It keeps its own device key; nobody needs to copy it.
              </Typography>
              <OperationForm
                draftKey={`register-device:${siteId}`}
                fields={[
                  {
                    name: 'label',
                    label: 'Device name',
                    required: true,
                  },
                  {
                    name: 'category',
                    label: 'Category',
                    required: true,
                    ...(current
                      ? {
                          type: 'select' as const,
                          options: current.allowedCategories.map((item) => ({
                            value: item,
                            label: item,
                          })),
                        }
                      : {}),
                  },
                  {
                    name: 'managed',
                    label: 'Managed by the organization',
                    type: 'checkbox',
                  },
                ]}
                submitLabel="Register this device"
                successLabel="Device registered."
                refresh={[devices.refetch]}
                onSubmit={async (values) => {
                  const deviceId = commandIdFrom(values['idempotencyKey']);
                  if (pendingKey.current?.deviceId !== deviceId) {
                    pendingKey.current = {
                      deviceId,
                      deviceKey: newDeviceKey(),
                    };
                  }
                  const { deviceKey } = pendingKey.current;
                  const label = formText(values['label']).trim();
                  const result = unwrap(
                    await client.POST('/api/v1/sites/{siteId}/devices', {
                      headers,
                      params: { path },
                      body: {
                        deviceId,
                        deviceKey,
                        label,
                        category: formText(values['category']).trim(),
                        managed: values['managed'] === true,
                      },
                    }),
                  );
                  const registration = { deviceId, siteId, label, deviceKey };
                  saveClassroomDevice(registration);
                  setThisDevice(registration);
                  return result;
                }}
              />
            </Stack>
          )}
          {thisDevice ? (
            <Inline>
              <Button
                variant="outline"
                onClick={() => {
                  forgetClassroomDevice();
                  setThisDevice(null);
                }}
              >
                Forget this device’s registration
              </Button>
            </Inline>
          ) : null}
        </Stack>
      </Panel>
      <Panel
        title="Device policy"
        description="A new revision applies to pairings from now on; devices already connected keep the revision they paired under."
      >
        <QueryState
          loading={policy.loading ? 'Loading device policy.' : undefined}
          error={
            policy.error instanceof Error ? policy.error.message : undefined
          }
          onRetry={() => void policy.refetch()}
        >
          <Stack>
            {current ? (
              <RecordFacts
                label="Current device policy"
                columns={2}
                items={[
                  {
                    id: 'revision',
                    label: 'Revision',
                    value: String(current.revision),
                  },
                  {
                    id: 'since',
                    label: 'In effect since',
                    value: dateTime(current.validFrom),
                  },
                  {
                    id: 'categories',
                    label: 'Allowed categories',
                    value: current.allowedCategories.join(', '),
                  },
                  {
                    id: 'idle',
                    label: 'Idle timeout',
                    value: `${current.idleTimeoutMinutes} minutes`,
                  },
                  {
                    id: 'shared',
                    label: 'Shared device required',
                    value: current.sharedDeviceRequired ? 'Yes' : 'No',
                  },
                  {
                    id: 'managed',
                    label: 'Managed device for assessments',
                    value: current.managedAssessmentsRequired ? 'Yes' : 'No',
                  },
                ]}
              />
            ) : (
              <Notice tone="attention">
                This site has no device policy. Registered devices cannot pair
                until one is set.
              </Notice>
            )}
            <OperationForm
              draftKey={`device-policy:${siteId}:${current?.revision ?? 0}`}
              fields={[
                {
                  name: 'categories',
                  label: 'Allowed categories (comma separated)',
                  initialValue: current?.allowedCategories.join(', ') ?? '',
                  required: true,
                  validate: (value) =>
                    categoriesFrom(value).length > 0 &&
                    categoriesFrom(value).length <= 20
                      ? undefined
                      : 'List between 1 and 20 categories.',
                },
                {
                  name: 'idle',
                  label: 'Idle timeout in minutes',
                  type: 'number',
                  initialValue: String(current?.idleTimeoutMinutes ?? 15),
                  required: true,
                  validate: (value) => {
                    const minutes = Number(formText(value));
                    return Number.isInteger(minutes) &&
                      minutes >= 1 &&
                      minutes <= 1440
                      ? undefined
                      : 'Use a whole number from 1 to 1440.';
                  },
                },
                {
                  name: 'shared',
                  label: 'Require a shared device',
                  type: 'checkbox',
                  initialValue: current?.sharedDeviceRequired ?? false,
                },
                {
                  name: 'managed',
                  label: 'Require a managed device for assessments',
                  type: 'checkbox',
                  initialValue: current?.managedAssessmentsRequired ?? false,
                },
              ]}
              submitLabel={current ? 'Save new policy revision' : 'Set policy'}
              successLabel="Device policy saved."
              refresh={[policy.refetch]}
              onSubmit={async (values) =>
                unwrap(
                  await client.PUT('/api/v1/sites/{siteId}/device-policy', {
                    headers,
                    params: { path },
                    body: {
                      policyId: commandIdFrom(values['idempotencyKey']),
                      expectedRevision: current?.revision ?? 0,
                      sharedDeviceRequired: values['shared'] === true,
                      managedAssessmentsRequired: values['managed'] === true,
                      idleTimeoutMinutes: Number(formText(values['idle'])),
                      allowedCategories: categoriesFrom(values['categories']),
                    },
                  }),
                )
              }
            />
          </Stack>
        </QueryState>
      </Panel>
    </Stack>
  );
}
