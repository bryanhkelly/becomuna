import {
  Button,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  RecordFacts,
  Stack,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { AccountAppearance } from '../components/account-appearance.js';
import { AccountChannelChoices } from '../components/account-channel-choices.js';
import { formatDateTime } from '../lib/format.js';
import { isPersonalContext } from '../lib/personal-context.js';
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

  return (
    <PageFrame id="main-content" width="standard" tabIndex={-1}>
      <PageHeader
        title="Settings"
        subtitle="Your personal preferences do not change institutional policy."
        breadcrumbs={<Link to="/">Return to workspace</Link>}
      />
      {session && personal ? (
        <Stack>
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
            <Button asChild variant="secondary">
              <Link to="/me/professional-profile">My profile</Link>
            </Button>
          </Panel>
          <Panel
            title="Sign-in & security"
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
          <AccountAppearance />
          <AccountChannelChoices key={scopeKey} />
        </Stack>
      ) : (
        <Notice tone="info">
          Switch to your own account context to manage personal settings.
        </Notice>
      )}
    </PageFrame>
  );
}
