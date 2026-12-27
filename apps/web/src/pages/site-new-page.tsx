import {
  Button,
  Inline,
  Notice,
  PageFrame,
  Stack,
  Spinner,
} from '@becomuna/brentwood';
import {
  type SiteFoundingDraft,
  AccountAccessPage,
  SiteCreationPage,
} from '@becomuna/brentwood/pages';
import { useEffect, useRef, useState } from 'react';
import { publicDocumentLinks } from '../content/public-documents.js';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { unfinishedSite, useMySites, useOpenSite } from '../lib/my-sites.js';
import { launchStudioHref } from '../lib/site-paths.js';
import { ApiRequestError, unwrap } from '../lib/api.js';
import {
  confirmationChecklist,
  newPasswordErrors,
  passwordChecklist,
  type NewPasswordErrors,
} from '../lib/new-password.js';
import { useAuthentication, useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type SiteKind = 'physical' | 'virtual';

/** The browser's own time zone; the site's settings can change it later. */
function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function launchHref(site: { organizationId: string; siteId: string }) {
  return `/organizations/${site.organizationId}/sites/${site.siteId}/launch`;
}

function problemText(cause: unknown, fallback: string): string {
  if (cause instanceof TypeError) {
    return 'Could not reach Becomuna. Check your connection and try again.';
  }
  if (cause instanceof ApiRequestError && cause.body?.correlationId) {
    return `${cause.message} Reference: ${cause.body.correlationId}`;
  }
  return cause instanceof Error ? cause.message : fallback;
}

const subtitle =
  'Start with the basics. Launch Studio guides you through the rest. Creating a site does not publish a website or open enrollment.';

function emptyDraft(): SiteFoundingDraft {
  return {
    siteName: '',
    organizationName: '',
    delivery: 'in-person',
    timeZone: browserTimeZone(),
  };
}

function siteKind(draft: SiteFoundingDraft): SiteKind {
  return draft.delivery === 'online' ? 'virtual' : 'physical';
}

function siteNameError(draft: SiteFoundingDraft): string | undefined {
  return draft.siteName.trim().length < 2
    ? 'Enter a site name of at least 2 characters.'
    : undefined;
}

/** The site details the API takes, with an organization name only when it differs. */
function siteDetails(draft: SiteFoundingDraft) {
  const organizationName = draft.organizationName.trim();
  return {
    siteName: draft.siteName.trim(),
    ...(organizationName ? { organizationName } : {}),
    timezone: draft.timeZone,
    siteKind: siteKind(draft),
  };
}

/**
 * Create a site. Anyone can: a new person confirms their email with a code
 * and chooses a password; a signed-in person goes straight to creating it.
 * Either way they become administrator of a new organization that holds the
 * site, and continue in its Launch Studio. Creating a site publishes nothing
 * and opens no enrollment.
 */
export function SiteNewPage() {
  const { session } = useSession();
  return session ? <SignedInSiteNew /> : <SiteSignupForm />;
}

/**
 * A signed-in person whose site setup is unfinished continues it in Launch
 * Studio instead of starting another site. When that site is in the selected
 * workspace, Launch Studio opens directly. When it is in another
 * organization, the person chooses, since continuing switches the workspace.
 * `?another=1` creates another site anyway. If their sites can't be read, the
 * form is still offered.
 */
function SignedInSiteNew() {
  const [search] = useSearchParams();
  const { session } = useSession();
  const another = search.get('another') === '1';
  const sites = useMySites(!another);
  const open = useOpenSite();
  const started = useRef(false);
  const site = sites.data ? unfinishedSite(sites.data) : undefined;
  const here = site?.organizationId === session?.workspace.organizationId;
  useEffect(() => {
    if (started.current || !site || !here) return;
    started.current = true;
    void open(site, launchStudioHref(site));
  });
  if (another || sites.error != null || (sites.data && !site)) {
    return <SignedInSiteForm />;
  }
  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <h1 tabIndex={-1}>
        {site && !here ? 'Finish setting up your site' : 'Create your site'}
      </h1>
      {site && !here ? (
        <Stack gap="standard">
          <p>
            {site.siteName}, in {site.organizationName}, isn&apos;t set up yet.
            Continue in Launch Studio, or create another site.
          </p>
          <Inline gap="compact">
            <Button
              type="button"
              onClick={() => void open(site, launchStudioHref(site))}
            >
              Continue setting up {site.siteName}
            </Button>
            <Button type="button" variant="outline" asChild>
              <Link to="/site/new?another=1">Create another site</Link>
            </Button>
          </Inline>
        </Stack>
      ) : (
        <Spinner
          label={
            site
              ? `Returning to ${site.siteName} in Launch Studio.`
              : 'Checking for a site you have already started.'
          }
        />
      )}
    </PageFrame>
  );
}

function SiteSignupForm() {
  const navigate = useNavigate();
  const { requestSiteSignup, completeSiteSignup } = useAuthentication();
  const [draft, setDraft] = useState(emptyDraft);
  const [givenName, setGivenName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [email, setEmail] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const [nameError, setNameError] = useState<string>();
  const [passwordErrors, setPasswordErrors] = useState<NewPasswordErrors>({});

  async function sendCode() {
    setProblem('');
    const invalid = siteNameError(draft);
    setNameError(invalid);
    if (invalid) return;
    setPending(true);
    try {
      const id = await requestSiteSignup({
        email: email.trim(),
        givenName: givenName.trim(),
        familyName: familyName.trim(),
        ...siteDetails(draft),
      });
      setCode('');
      setChallengeId(id);
    } catch (cause) {
      setProblem(problemText(cause, 'Could not send a code. Try again.'));
    } finally {
      setPending(false);
    }
  }

  async function submit() {
    if (pending) return;
    if (!challengeId) return sendCode();
    const invalid = newPasswordErrors(accessCode, confirmation);
    setPasswordErrors(invalid);
    if (invalid.error || invalid.confirmationError) return;
    setProblem('');
    setPending(true);
    try {
      const site = await completeSiteSignup(challengeId, {
        email: email.trim(),
        code,
        accessCode,
      });
      await navigate(launchHref(site), { replace: true });
    } catch (cause) {
      setProblem(problemText(cause, 'Your site was not created. Try again.'));
    } finally {
      setPending(false);
    }
  }

  return (
    <AccountAccessPage
      footerLinks={publicDocumentLinks}
      frameId="main-content"
      title="Create your site"
      subtitle={subtitle}
      method="site-registration"
      site={{
        draft,
        onChange: (next) => {
          setDraft(next);
          setNameError(undefined);
        },
        ...(nameError ? { siteNameError: nameError } : {}),
      }}
      registration={{
        firstName: givenName,
        lastName: familyName,
        onFirstNameChange: setGivenName,
        onLastNameChange: setFamilyName,
      }}
      email={email}
      onEmailChange={setEmail}
      {...(challengeId
        ? {
            oneTimeCode: { value: code, onChange: setCode },
            newPassword: {
              value: accessCode,
              confirmation,
              onChange: (value) => {
                setAccessCode(value);
                setPasswordErrors({});
              },
              onConfirmationChange: (value) => {
                setConfirmation(value);
                setPasswordErrors({});
              },
              requirements: passwordChecklist(accessCode),
              confirmationRequirements: confirmationChecklist(
                accessCode,
                confirmation,
              ),
              ...passwordErrors,
            },
          }
        : {})}
      onSubmit={() => void submit()}
      pending={pending}
      feedback={
        <>
          {challengeId && (
            <Notice tone="info" announcement="polite">
              If {email.trim()} can be used for a new account, we sent it an
              8-digit code. Use the newest code within 10 minutes. Already have
              an account? Sign in, then create your site from there.
            </Notice>
          )}
          {problem && (
            <Notice tone="danger" announcement="assertive">
              {problem}
            </Notice>
          )}
        </>
      }
      {...(challengeId
        ? {
            alternatives: [
              { label: 'Send a new code', onSelect: () => void sendCode() },
              {
                label: 'Change details',
                onSelect: () => {
                  setChallengeId('');
                  setProblem('');
                },
              },
            ],
          }
        : {
            entryPoints: [
              {
                id: 'sign-in',
                prompt: 'Already have an account?',
                label: 'Sign in',
                href: '/',
              },
            ],
          })}
    />
  );
}

function SignedInSiteForm() {
  const navigate = useNavigate();
  const { client, selectOrganization } = useScopedSdk();
  const [draft, setDraft] = useState(emptyDraft);
  // One set of identifiers per intent, so a retried submission cannot
  // create a second site.
  const [intent, setIntent] = useState(() => ({
    organizationId: crypto.randomUUID(),
    operationId: crypto.randomUUID(),
    siteId: crypto.randomUUID(),
  }));
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const [nameError, setNameError] = useState<string>();

  async function submit() {
    if (pending) return;
    setProblem('');
    const invalid = siteNameError(draft);
    setNameError(invalid);
    if (invalid) return;
    setPending(true);
    try {
      const site = unwrap(
        await client.POST('/api/v1/me/sites', {
          headers: { 'Idempotency-Key': intent.siteId },
          body: { ...intent, ...siteDetails(draft) },
        }),
      );
      // The site exists now; a failed workspace switch must not read as a
      // failed creation. Its Launch Studio page names the organization.
      try {
        await selectOrganization(site.organizationId);
      } catch {
        // The person can switch workspace from the shell.
      }
      await navigate(launchHref(site));
    } catch (cause) {
      setProblem(problemText(cause, 'Your site was not created. Try again.'));
    } finally {
      setPending(false);
    }
  }

  return (
    <SiteCreationPage
      frameId="main-content"
      title="Create your site"
      subtitle={subtitle}
      draft={draft}
      onChange={(next) => {
        setDraft(next);
        setNameError(undefined);
        setIntent({
          organizationId: crypto.randomUUID(),
          operationId: crypto.randomUUID(),
          siteId: crypto.randomUUID(),
        });
      }}
      {...(nameError ? { siteNameError: nameError } : {})}
      ownershipNote="You will administer the new organization that holds this site. It is separate from any organization you already belong to."
      onSubmit={() => void submit()}
      pending={pending}
      {...(problem ? { error: problem } : {})}
      cancel={{ label: 'Back to organizations', href: '/organizations' }}
    />
  );
}
