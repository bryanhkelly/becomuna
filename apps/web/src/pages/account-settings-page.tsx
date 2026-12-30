import { organizationSectionPath } from '../lib/organization-sections.js';
import {
  Button,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  ProductIcon,
  RecordFacts,
  SettingsList,
  Stack,
} from '@becomuna/brentwood';
import {
  AccountAppearancePreview,
  AccountIdentityCard,
  AccountSettingsPage as AccountSettingsLayout,
  type AccountSettingsGroup,
} from '@becomuna/brentwood/pages';
import { hasWorkspaceExperience } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { AccountAppearance } from '../components/account-appearance.js';
import { NotificationPreferences } from '../components/notification-preferences.js';
import { NotificationDigest } from '../components/notification-digest.js';
import { NotificationMutes } from '../components/notification-mutes.js';
import { NotificationQuietHours } from '../components/notification-quiet-hours.js';
import { NotificationPushDevice } from '../components/notification-push-device.js';
import { AccountDevicesPanel } from '../components/account-devices-panel.js';
import { AccountSessionsPanel } from '../components/account-sessions-panel.js';
import { UnrecognizedSignInReview } from '../components/unrecognized-sign-in-review.js';
import { CalendarFeedPanel } from '../components/calendar-feed-panel.js';
import {
  AccessibilityPanel,
  LanguageRegionPanel,
} from '../components/account-preference-panels.js';
import {
  AccountClosurePanel,
  DataExportPanel,
} from '../components/account-data-panel.js';
import { AccountSitesPanel } from '../components/account-sites-panel.js';
import {
  PasswordPanel,
  TwoStepVerificationPanel,
} from '../components/account-security-settings.js';
import {
  PersonalInformationPanel,
  SignInEmailPanel,
} from '../components/personal-information-panel.js';
import { AccountGuardians } from '../components/program-approval.js';
import { MyPurchases } from '../components/my-purchases.js';
import { PersonalActivity } from '../components/personal-activity.js';
import { RoleInvitationsPanel } from '../components/role-invitations-panel.js';
import { useDeviceAppearance } from '../lib/device-appearance-context.js';
import { formatDateTime } from '../lib/format.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSession } from '../lib/session.js';

/**
 * Each section's label, description and search keywords. Keywords name the
 * individual settings inside a section, so searching for one finds it.
 */
const sections = {
  profile: {
    label: 'My profile',
    description:
      'Your name, contact details, sign-in email and public profile.',
    icon: 'user',
    keywords:
      'name first last preferred phone email address change professional profile public',
  },
  security: {
    label: 'Sign-in & security',
    description: 'Review how you sign in and manage access to your account.',
    icon: 'security',
    keywords:
      'password change two-step verification 2fa code sessions sign out other devices browsers unrecognized sign-in login',
  },
  appearance: {
    label: 'Appearance',
    description:
      'Personalize the way your workspace looks and uses available space.',
    icon: 'appearance',
    keywords:
      'theme dark light mode density compact comfortable sync all devices',
  },
  language: {
    label: 'Language & region',
    description: 'How dates and times are written, and your time zone.',
    icon: 'language',
    keywords:
      'locale regional format time zone date format clock 12-hour 24-hour',
  },
  accessibility: {
    label: 'Accessibility',
    description: 'Motion, text size, contrast and links.',
    icon: 'accessibility',
    keywords:
      'reduce motion animation larger text size font high contrast underline links',
  },
  notifications: {
    label: 'Notifications',
    description: 'Choose which updates you receive and how they reach you.',
    icon: 'notifications',
    keywords:
      'email push browser digest summary quiet hours do not disturb alerts channels',
  },
  calendar: {
    label: 'Calendar & scheduling',
    description: 'Show your Becomuna calendar in another calendar app.',
    icon: 'calendar',
    keywords:
      'subscribe subscription feed ics google apple outlook calendar address',
  },
  organizations: {
    label: 'My organizations',
    description:
      'Review your organizations, workspace access and role invitations.',
    icon: 'organization',
    keywords: 'invitation invitations accept role roles membership workspace',
  },
  sites: {
    label: 'Saved sites',
    description:
      'Choose your home church or community, the sites you follow, and which may receive your contact details.',
    icon: 'site',
    keywords: 'favorite saved sites contact share email phone',
  },
  family: {
    label: 'Family & dependents',
    description: 'Review family and dependent relationships.',
    icon: 'people',
    keywords: 'children guardian dependents household',
  },
  activity: {
    label: 'My activity',
    description:
      'Your class and event history and what was recorded while you used Becomuna.',
    icon: 'security',
    keywords:
      'history participation classes events recorded download export clear delete privacy',
  },
  data: {
    label: 'Your data',
    description: 'Download a copy of your data or close your account.',
    icon: 'security',
    keywords:
      'download export copy data portability close delete account deactivate',
  },
  purchases: {
    label: 'Purchases & receipts',
    description:
      'Your receipts, balances and the access your purchases give you.',
    icon: 'billing',
    keywords: 'billing payments invoices receipts orders access entitlements',
  },
} as const;

type SectionId = keyof typeof sections;

const overviewDescription =
  'Manage your account and personalize your Becomuna experience. Your personal preferences do not change institutional policy.';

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

/** `section` names a section whose route is declared on its own, such as
 * /me/settings/activity, so it can carry its own activity policy. */
export function AccountSettingsPage({ section: fixed }: { section?: string }) {
  const params = useParams();
  const requested = fixed ?? params['section'];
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
        ids: ['appearance', 'language', 'accessibility'],
      },
      {
        title: 'Communications',
        description: 'Manage updates and availability',
        ids: ['notifications', 'calendar'],
      },
      {
        title: 'Relationships',
        description: 'Your organizations and connections',
        ids: canUseFamily
          ? ['organizations', 'sites', 'family']
          : ['organizations', 'sites'],
      },
      {
        title: 'Privacy & data',
        description: 'Your activity and personal information',
        ids: ['activity', 'data'],
      },
      {
        title: 'Billing',
        description: 'Your payments and purchases',
        ids: ['purchases'],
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
          item.keywords,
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
      <Stack>
        <PersonalInformationPanel />
        <SignInEmailPanel />
        <AccountGuardians />
        <AccountIdentityCard
          name={`${session.actor.givenName} ${session.actor.familyName}`}
          detail="Your own account"
          profileHref="/me/professional-profile?tab=edit"
          profileLabel="Edit professional profile"
        />
      </Stack>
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
        <PasswordPanel />
        <TwoStepVerificationPanel />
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
        <NotificationMutes />
      </Stack>
    ) : current === sections.language ? (
      <LanguageRegionPanel />
    ) : current === sections.accessibility ? (
      <AccessibilityPanel />
    ) : current === sections.data ? (
      <Stack>
        <DataExportPanel />
        <AccountClosurePanel />
      </Stack>
    ) : current === sections.calendar ? (
      <CalendarFeedPanel />
    ) : current === sections.organizations ? (
      <Stack>
        <RoleInvitationsPanel />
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
                <Link to={organizationSectionPath(organizationId, 'settings')}>
                  Organization settings
                </Link>
              </Button>
            ) : null}
          </Stack>
        </Panel>
      </Stack>
    ) : current === sections.sites ? (
      <AccountSitesPanel />
    ) : current === sections.activity ? (
      <PersonalActivity />
    ) : current === sections.purchases ? (
      <MyPurchases />
    ) : (
      <Panel
        title="Family & dependents"
        description="Records for the children in your care."
      >
        <Button asChild variant="secondary">
          <Link to="/family">Open family</Link>
        </Button>
      </Panel>
    );

  if (!session || !personal) {
    return (
      <PageFrame
        id="main-content"
        width="standard"
        alignment="center"
        tabIndex={-1}
      >
        <PageHeader title="Settings" subtitle={overviewDescription} />
        <Notice tone="info">
          Personal settings are available in your own account context.
        </Notice>
      </PageFrame>
    );
  }

  return (
    <AccountSettingsLayout
      frameId="main-content"
      title={current?.label ?? 'Settings'}
      subtitle={current?.description ?? overviewDescription}
      groups={groups}
      query={query}
      onQueryChange={setQuery}
      workspaceHref="/"
      {...(section === 'overview'
        ? {}
        : { currentId: section, overviewHref: '/me/settings' })}
    >
      {section === 'overview' ? undefined : detail}
    </AccountSettingsLayout>
  );
}
