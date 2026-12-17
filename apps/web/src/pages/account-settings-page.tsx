import {
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  RecordFacts,
  Stack,
} from '@becomuna/brentwood';
import { AccountAppearance } from '../components/account-appearance.js';
import { AccountChannelChoices } from '../components/account-channel-choices.js';
import { SettingsDirectory } from '../components/settings-directory.js';
import {
  SettingsPageIndex,
  SettingsSection,
  useSettingsHash,
} from '../components/settings-location.js';
import { formatDateTime } from '../lib/format.js';
import { isPersonalContext } from '../lib/personal-context.js';
import {
  personalSettingsGroups,
  settingsContextFromSession,
} from '../lib/settings-catalog.js';
import { useSession } from '../lib/session.js';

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

export function AccountSettingsPage() {
  const { session, scopeKey } = useSession();
  const personal = Boolean(session && isPersonalContext(session));
  useSettingsHash(personal);
  const context = session ? settingsContextFromSession(session) : undefined;
  const groups = context ? personalSettingsGroups(context) : [];
  const sections = [
    { id: 'account', label: 'Account' },
    { id: 'session', label: 'Session' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'communications', label: 'Communications' },
    ...groups.map((group) => ({ id: group.id, label: group.title })),
  ];

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        title="Settings"
        subtitle="Account, current session, appearance and communication choices."
      />
      {session && personal ? (
        <Stack>
          <SettingsPageIndex items={sections} />
          <SettingsSection id="account">
            <Panel title="Your account">
              <RecordFacts
                label="Account"
                columns={2}
                items={[
                  {
                    id: 'name',
                    label: 'Name',
                    value: `${session.actor.givenName} ${session.actor.familyName}`,
                  },
                  {
                    id: 'context',
                    label: 'Context',
                    value: 'Your own account',
                  },
                ]}
              />
            </Panel>
          </SettingsSection>
          <SettingsSection id="session">
            <Panel
              title="Current session"
              description="This page shows the session you are using now."
            >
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
              <p>Sign out from the account menu ends this session.</p>
            </Panel>
          </SettingsSection>
          <SettingsSection id="appearance">
            <AccountAppearance />
          </SettingsSection>
          <SettingsSection id="communications">
            <AccountChannelChoices key={scopeKey} />
          </SettingsSection>
          <SettingsDirectory groups={groups} />
        </Stack>
      ) : (
        <Notice tone="info">
          Switch to your own account context to manage personal settings.
        </Notice>
      )}
    </PageFrame>
  );
}
