import {
  AccountAppearancePreview,
  AccountIdentityCard,
  AccountPageNavigation,
  AccountSettingsDirectory,
  Button,
  Field,
  Input,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  ProductIcon,
  RecordFacts,
  SettingsList,
  Stack,
  type AccountSettingsGroup,
} from '@becomuna/brentwood';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { AccountAppearance } from '../components/account-appearance.js';
import { NotificationPreferences } from '../components/notification-preferences.js';
import { NotificationDigest } from '../components/notification-digest.js';
import { NotificationQuietHours } from '../components/notification-quiet-hours.js';
import { NotificationPushDevice } from '../components/notification-push-device.js';
import { AccountChannelChoices } from '../components/account-channel-choices.js';
import { AccountDevicesPanel } from '../components/account-devices-panel.js';
import { AccountSessionsPanel } from '../components/account-sessions-panel.js';
import { UnrecognizedSignInReview } from '../components/unrecognized-sign-in-review.js';
import { useDeviceAppearance } from '../lib/device-appearance-context.js';
import { formatDateTime } from '../lib/format.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSession } from '../lib/session.js';

const sections = {
  profile: {
    label: 'My profile',
    description: 'Manage how your profile appears to others.',
    icon: 'user',
  },
  security: {
    label: 'Sign-in & security',
    description: 'Review how you sign in and manage access to your account.',
    icon: 'security',
  },
  appearance: {
    label: 'Appearance',
    description:
      'Personalize the way your workspace looks and uses available space.',
    icon: 'appearance',
  },
  notifications: {
    label: 'Notifications',
    description: 'Choose which updates you receive and how they reach you.',
    icon: 'notifications',
  },
  organizations: {
    label: 'My organizations',
    description: 'Review your organization relationships and workspace access.',
    icon: 'organization',
  },
  family: {
    label: 'Family & dependents',
    description: 'Review family and dependent relationships.',
    icon: 'people',
  },
} as const;

type SectionId = keyof typeof sections;

const overviewDescription =
  'Manage your account and personalize your Becomuna experience.';

function sessionMethodLabel(method: string) {
  switch (method) {
    case 'password':
      return 'Password';
    case 'email_otp':
      return 'Email code';
    case 'oidc':
      return 'External sign-in';
    default:
      return method;
  }
}

function isSection(value: string | undefined): value is SectionId {
  return value !== undefined && Object.hasOwn(sections, value);
}

export function AccountSettingsPage() {
  const { section: requested } = useParams();
  // A new sign-in alert links here with the sign-in to review.
  const [search, setSearch] = useSearchParams();
  const reviewing = search.get('review');
  const reviewSessionId =
    reviewing && /^[0-9a-f-]{36}$/i.test(reviewing) ? reviewing : undefined;
  const { session } = useSession();
  const { appearance } = useDeviceAppearance();
  const [query, setQuery] = useState('');
  const personal = Boolean(session && isPersonalContext(session));
  const section = requested ?? 'overview';
  const canUseFamily = Boolean(
    session && hasWorkspaceExperience(session.workspace, 'family'),
  );
  const organizationId = session?.workspace.organizationId;
  const canManageOrganization = Boolean(
    session &&
    session.workspace.state === 'resolved' &&
    organizationId &&
    !session.workspace.siteScoped &&
    session.workspace.capabilities.includes('manage_organization'),
  );

  const groups = useMemo(() => {
    const catalog: {
      title: string;
      description: string;
      ids: readonly SectionId[];
    }[] = [
      {
        title: 'Account',
        description: 'Your identity, profile and account security',
        ids: ['profile', 'security'],
      },
      {
        title: 'Preferences',
        description: 'Personalize your experience',
        ids: ['appearance'],
      },
      {
        title: 'Communications',
        description: 'Manage updates and availability',
        ids: ['notifications'],
      },
      {
        title: 'Relationships',
        description: 'Your organizations and connections',
        ids: canUseFamily ? ['organizations', 'family'] : ['organizations'],
      },
    ];
    const needle = query.trim().toLowerCase();
    return catalog.map((group) => ({
      title: group.title,
      description: group.description,
      items: group.ids.flatMap((id) => {
        const item = sections[id];
        const match = [
          group.title,
          group.description,
          item.label,
          item.description,
        ]
          .join(' ')
          .toLowerCase();
        if (needle && !match.includes(needle)) return [];
        return [
          {
            id,
            label: item.label,
            description: item.description,
            href: `/me/settings/${id}`,
            icon: <ProductIcon name={item.icon} />,
          },
        ];
      }),
    })) satisfies AccountSettingsGroup[];
  }, [canUseFamily, query]);

  if (requested && !isSection(requested)) {
    return <Navigate to="/me/settings" replace />;
  }

  const current = isSection(requested) ? sections[requested] : undefined;
  const detail =
    !session || !personal || !current ? null : current === sections.profile ? (
      <AccountIdentityCard
        name={`${session.actor.givenName} ${session.actor.familyName}`}
        detail="Your own account"
        profileHref="/me/professional-profile"
        profileLabel="My profile"
      />
    ) : current === sections.security ? (
      <Stack>
        {reviewSessionId ? (
          <UnrecognizedSignInReview
            key={reviewSessionId}
            sessionId={reviewSessionId}
            onDone={() => setSearch({}, { replace: true })}
          />
        ) : null}
        <Panel
          title="This session"
          description="How you signed in on this device."
        >
          <SettingsList>
            <RecordFacts
              label="Current session"
              columns={2}
              items={[
                {
                  id: 'method',
                  label: 'Sign-in method',
                  value: sessionMethodLabel(session.authenticationMethod),
                },
                {
                  id: 'expires',
                  label: 'Expires',
                  value: formatDateTime(session.expiresAt),
                },
              ]}
            />
          </SettingsList>
        </Panel>
        <AccountSessionsPanel />
        <AccountDevicesPanel />
      </Stack>
    ) : current === sections.appearance ? (
      <Stack>
        <AccountAppearancePreview
          theme={appearance.theme}
          density={appearance.density}
        />
        <AccountAppearance />
      </Stack>
    ) : current === sections.notifications ? (
      <Stack>
        <NotificationPreferences />
        <NotificationPushDevice />
        <NotificationDigest />
        <NotificationQuietHours />
        <AccountChannelChoices />
      </Stack>
    ) : current === sections.organizations ? (
      <Panel
        title="My organizations"
        description="Organization settings are separate from this account."
      >
        <Stack>
          <Button asChild variant="secondary">
            <Link to="/organizations">Review organizations</Link>
          </Button>
          {canManageOrganization && organizationId ? (
            <Button asChild variant="secondary">
              <Link to={`/organizations/${organizationId}/settings`}>
                Organization settings
              </Link>
            </Button>
          ) : null}
        </Stack>
      </Panel>
    ) : (
      <Panel
        title="Family & dependents"
        description="Family records stay with the people you are authorized to represent."
      >
        <Button asChild variant="secondary">
          <Link to="/family">Open family</Link>
        </Button>
      </Panel>
    );

  return (
    <PageFrame
      id="main-content"
      width="standard"
      alignment="center"
      tabIndex={-1}
    >
      <PageHeader
        title={current?.label ?? 'Settings'}
        subtitle={current?.description ?? overviewDescription}
        breadcrumbs={
          <AccountPageNavigation
            workspaceHref="/"
            {...(section === 'overview'
              ? {}
              : { overviewHref: '/me/settings' })}
          />
        }
      />
      {session && personal ? (
        <Stack>
          {section === 'overview' ? (
            <Notice tone="info">
              Your personal preferences do not change institutional policy.
            </Notice>
          ) : null}
          <AccountSettingsDirectory
            emptyMessage="No settings match your search."
            groups={groups}
            search={
              <Field
                label="Find a setting"
                visuallyHiddenLabel={section === 'overview'}
              >
                <Input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search settings"
                />
              </Field>
            }
            {...(section === 'overview' ? {} : { currentId: section })}
          >
            {section === 'overview' ? null : detail}
          </AccountSettingsDirectory>
        </Stack>
      ) : (
        <Notice tone="info">
          Personal settings are available in your own account context.
        </Notice>
      )}
    </PageFrame>
  );
}
