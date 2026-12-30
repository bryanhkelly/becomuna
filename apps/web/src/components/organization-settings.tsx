import { Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';
import { OrganizationNativeMediaPanel } from './organization-native-media-panel.js';
import { OrganizationSecurityEventsPanel } from './organization-security-events-panel.js';
import { OrganizationLogoSetting } from './organization-logo-setting.js';
import { OrganizationStructureSetting } from './organization-structure-setting.js';
import { OfficialRecordsSetting } from './official-records-setting.js';
import { SafetyReportingSetting } from './safety-reporting-setting.js';
import { SafetyAlertSetting } from './safety-alert-setting.js';
import { OrganizationSessionPolicyPanel } from './organization-session-policy-panel.js';

const timezones = [
  { value: 'America/Los_Angeles', label: 'Pacific' },
  { value: 'America/Chicago', label: 'Central' },
  { value: 'America/New_York', label: 'Eastern' },
] as const;

/** How the organization is reached, its time zone, sign-in and media rules. */
export function OrganizationSettings({
  organizationId,
  canManage,
}: {
  organizationId: string;
  /** Settings belong to the whole organization, not to one site's leader. */
  canManage: boolean;
}) {
  return canManage ? (
    <Stack>
      <OrganizationStructureSetting organizationId={organizationId} />
      <ContactSettings organizationId={organizationId} />
      <OrganizationLogoSetting organizationId={organizationId} />
      <OrganizationSessionPolicyPanel organizationId={organizationId} />
      <OfficialRecordsSetting organizationId={organizationId} />
      <SafetyReportingSetting organizationId={organizationId} />
      <SafetyAlertSetting organizationId={organizationId} />
      <OrganizationSecurityEventsPanel organizationId={organizationId} />
      <OrganizationNativeMediaPanel organizationId={organizationId} />
    </Stack>
  ) : (
    <Notice tone="info">
      Changing organization settings needs a role for the whole organization.
      Your site has its own, in Site settings.
    </Notice>
  );
}

function ContactSettings({ organizationId }: { organizationId: string }) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const settings = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:settings:true`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/settings', {
          headers,
          signal,
          params: { path: { organizationId } },
        }),
      ),
  );
  const saved = settings.data;
  return (
    <Panel
      title="Contact and time zone"
      description="How to reach the organization, and the time zone it works in."
    >
      <QueryState
        loading={
          settings.loading && !saved
            ? 'Reading organization settings.'
            : undefined
        }
        error={
          settings.error instanceof Error ? settings.error.message : undefined
        }
        onRetry={() => void settings.refetch()}
      >
        {saved ? (
          <OperationForm
            compact
            draftKey={`${saved.email}:${saved.timezone}`}
            submitLabel="Save settings"
            successLabel="Organization settings saved."
            renderResult={() => null}
            fields={[
              {
                name: 'email',
                label: 'Organization contact email',
                required: true,
                initialValue: saved.email ?? '',
                validate: (value) =>
                  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formText(value).trim())
                    ? undefined
                    : 'Enter an email address like office@example.org.',
              },
              {
                name: 'timezone',
                label: 'Time zone',
                type: 'select',
                required: true,
                initialValue: saved.timezone ?? 'America/Los_Angeles',
                options: timezones,
              },
            ]}
            onSubmit={async (values) => {
              const timezone = timezones.find(
                (item) => item.value === formText(values['timezone']),
              );
              if (!timezone)
                throw new Error('Choose Pacific, Central or Eastern.');
              return unwrap(
                await client.PUT(
                  '/api/v1/organizations/{organizationId}/settings',
                  {
                    headers: {
                      ...headers,
                      'Idempotency-Key': values.idempotencyKey,
                    },
                    params: { path: { organizationId } },
                    body: {
                      id: values.idempotencyKey,
                      email: formText(values['email']).trim(),
                      timezone: timezone.value,
                    },
                  },
                ),
              );
            }}
          />
        ) : null}
      </QueryState>
    </Panel>
  );
}
