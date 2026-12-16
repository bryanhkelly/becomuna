import {
  Button,
  Notice,
  PageFrame,
  PageHeader,
  Panel,
  Stack,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { AccountAppearance } from '../components/account-appearance.js';
import { AccountChannelChoices } from '../components/account-channel-choices.js';
import { formatDateTime } from '../lib/format.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSession } from '../lib/session.js';

export function AccountSettingsPage() {
  const { session, scopeKey } = useSession();

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        title="Settings"
        subtitle="Manage your personal account and communication choices."
      />
      {session && isPersonalContext(session) ? (
        <Stack>
          <Panel title="Your account">
            <p>
              {session.actor.givenName} {session.actor.familyName}
            </p>
            <p>Session expires {formatDateTime(session.expiresAt)}</p>
            <Button asChild variant="secondary">
              <Link to="/me/professional-profile">My profile</Link>
            </Button>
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
