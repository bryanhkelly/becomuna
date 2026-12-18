import {
  Button,
  Field,
  Input,
  Notice,
  PageFrame,
  SegmentedControl,
  Typography,
} from '@becomuna/brentwood';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiRequestError, unwrap } from '../lib/api.js';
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

/**
 * Create a site. Anyone can: a new person confirms their email with a code
 * and chooses a password; a signed-in person goes straight to creating it.
 * Either way they become administrator of a new organization that holds the
 * site, and continue in its Launch Studio. Creating a site publishes nothing
 * and opens no enrollment.
 */
export function SiteNewPage() {
  const { session } = useSession();
  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <div className="sign-in-panel">
        <Typography as="p" variant="caption" tone="muted">
          Becomuna
        </Typography>
        <h1 tabIndex={-1}>Create your site</h1>
        <p>
          Start with the basics. Launch Studio guides you through the rest.
          Creating a site does not publish a website or open enrollment.
        </p>
        {session ? <SignedInSiteForm /> : <SiteSignupForm />}
      </div>
    </PageFrame>
  );
}

function SiteFields({
  siteName,
  organizationName,
  siteKind,
  pending,
  onSiteName,
  onOrganizationName,
  onSiteKind,
}: {
  siteName: string;
  organizationName: string;
  siteKind: SiteKind;
  pending: boolean;
  onSiteName: (value: string) => void;
  onOrganizationName: (value: string) => void;
  onSiteKind: (value: SiteKind) => void;
}) {
  return (
    <>
      <Field
        label="Site name"
        required
        description="The name of the learning community you are creating."
      >
        <Input
          autoComplete="organization"
          required
          minLength={2}
          maxLength={160}
          disabled={pending}
          value={siteName}
          onChange={(event) => onSiteName(event.target.value)}
        />
      </Field>
      <Field
        label="Organization name"
        description="Only if the organization responsible for the site has a different name."
      >
        <Input
          minLength={2}
          maxLength={160}
          disabled={pending}
          value={organizationName}
          onChange={(event) => onOrganizationName(event.target.value)}
        />
      </Field>
      <SegmentedControl
        label="How will learning happen?"
        value={siteKind}
        disabled={pending}
        options={[
          { value: 'physical', label: 'In person' },
          { value: 'virtual', label: 'Online' },
        ]}
        onValueChange={(value) => {
          if (value === 'physical' || value === 'virtual') onSiteKind(value);
        }}
      />
      <p>
        Time zone: {browserTimeZone()}. You can change it in the site’s
        settings.
      </p>
    </>
  );
}

function SiteSignupForm() {
  const navigate = useNavigate();
  const { requestSiteSignup, completeSiteSignup } = useAuthentication();
  const [siteName, setSiteName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [siteKind, setSiteKind] = useState<SiteKind>('physical');
  const [givenName, setGivenName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [email, setEmail] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');

  async function sendCode() {
    setProblem('');
    setPending(true);
    try {
      const trimmedOrganization = organizationName.trim();
      const id = await requestSiteSignup({
        email: email.trim(),
        givenName: givenName.trim(),
        familyName: familyName.trim(),
        siteName: siteName.trim(),
        ...(trimmedOrganization
          ? { organizationName: trimmedOrganization }
          : {}),
        timezone: browserTimeZone(),
        siteKind,
      });
      setCode('');
      setChallengeId(id);
    } catch (cause) {
      setProblem(problemText(cause, 'Could not send a code. Try again.'));
    } finally {
      setPending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!challengeId) return sendCode();
    if (accessCode !== confirmation) {
      setProblem('The passwords do not match.');
      return;
    }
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
    <form className="form-stack" onSubmit={(event) => void submit(event)}>
      {!challengeId ? (
        <>
          <SiteFields
            siteName={siteName}
            organizationName={organizationName}
            siteKind={siteKind}
            pending={pending}
            onSiteName={setSiteName}
            onOrganizationName={setOrganizationName}
            onSiteKind={setSiteKind}
          />
          <Field label="First name" required>
            <Input
              autoComplete="given-name"
              required
              maxLength={80}
              disabled={pending}
              value={givenName}
              onChange={(event) => setGivenName(event.target.value)}
            />
          </Field>
          <Field label="Last name" required>
            <Input
              autoComplete="family-name"
              required
              maxLength={80}
              disabled={pending}
              value={familyName}
              onChange={(event) => setFamilyName(event.target.value)}
            />
          </Field>
          <Field label="Email" required>
            <Input
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              disabled={pending}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
        </>
      ) : (
        <>
          <Notice tone="info" announcement="polite">
            If {email.trim()} can be used for a new account, we sent it an
            8-digit code. Use the newest code within 10 minutes. Already have an
            account? Sign in, then create your site from there.
          </Notice>
          <Field label="One-time code" required>
            <Input
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{8}"
              maxLength={8}
              required
              disabled={pending}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </Field>
          <Field label="Choose a password" required>
            <Input
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={256}
              disabled={pending}
              value={accessCode}
              onChange={(event) => setAccessCode(event.target.value)}
            />
          </Field>
          <p>Use 12–256 characters without leading or trailing spaces.</p>
          <Field label="Confirm password" required>
            <Input
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={256}
              disabled={pending}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </Field>
        </>
      )}
      {problem && (
        <Notice tone="danger" announcement="assertive">
          {problem}
        </Notice>
      )}
      <Button type="submit" loading={pending} disabled={pending}>
        {challengeId ? 'Create site' : 'Email me a code'}
      </Button>
      {challengeId ? (
        <>
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => void sendCode()}
          >
            Send a new code
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              setChallengeId('');
              setProblem('');
            }}
          >
            Change details
          </Button>
        </>
      ) : (
        <p>
          Already have an account? <Link to="/">Sign in</Link>
        </p>
      )}
    </form>
  );
}

function SignedInSiteForm() {
  const navigate = useNavigate();
  const { client, selectOrganization } = useScopedSdk();
  const [siteName, setSiteName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [siteKind, setSiteKind] = useState<SiteKind>('physical');
  // One set of identifiers per intent, so a retried submission cannot
  // create a second site.
  const [intent, setIntent] = useState(() => ({
    organizationId: crypto.randomUUID(),
    operationId: crypto.randomUUID(),
    siteId: crypto.randomUUID(),
  }));
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');

  function changed<T>(set: (value: T) => void) {
    return (value: T) => {
      set(value);
      setIntent({
        organizationId: crypto.randomUUID(),
        operationId: crypto.randomUUID(),
        siteId: crypto.randomUUID(),
      });
    };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setProblem('');
    setPending(true);
    try {
      const trimmedOrganization = organizationName.trim();
      const site = unwrap(
        await client.POST('/api/v1/me/sites', {
          headers: { 'Idempotency-Key': intent.siteId },
          body: {
            ...intent,
            siteName: siteName.trim(),
            ...(trimmedOrganization
              ? { organizationName: trimmedOrganization }
              : {}),
            timezone: browserTimeZone(),
            siteKind,
          },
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
    <form className="form-stack" onSubmit={(event) => void submit(event)}>
      <SiteFields
        siteName={siteName}
        organizationName={organizationName}
        siteKind={siteKind}
        pending={pending}
        onSiteName={changed(setSiteName)}
        onOrganizationName={changed(setOrganizationName)}
        onSiteKind={changed(setSiteKind)}
      />
      <p>
        You will administer the new organization that holds this site. It is
        separate from any organization you already belong to.
      </p>
      {problem && (
        <Notice tone="danger" announcement="assertive">
          {problem}
        </Notice>
      )}
      <Button type="submit" loading={pending} disabled={pending}>
        Create site
      </Button>
    </form>
  );
}
