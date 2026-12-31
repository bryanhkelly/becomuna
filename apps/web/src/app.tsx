import {
  ActionDialog,
  Button,
  Inline,
  PageFrame,
  ProductAccountMenu,
  ProductContextSwitcher,
  ProductIcon,
  ProductShell,
  Notice,
  Spinner,
  type ProductNavigationItem,
} from '@becomuna/brentwood';
import { accountStartHref } from './lib/account-start.js';
import { AccountAccessPage } from '@becomuna/brentwood/pages';
import {
  Suspense,
  lazy,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  matchPath,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  TwoStepRequired,
  useAuthentication,
  useSession,
} from './lib/session.js';
import {
  AccountPreferencesProvider,
  useSavedDisplay,
} from './lib/account-preferences-context.js';
import { homeGreeting } from './lib/home-greeting.js';

import {
  classroomDisplayPairing,
  classroomFragmentAfterSignIn,
} from './lib/classroom-code.js';

import { RoleAcceptanceGate } from './components/role-acceptance-gate.js';
import { IdleSessionWarning } from './components/idle-session-warning.js';
import { usePersonalActivityCollection } from './lib/personal-activity-collection.js';
import { NotificationLink } from './components/notification-link.js';
import { NavigationSearch } from './components/navigation-search.js';
import { AskButton, AskPanel } from './components/ask/ask-panel.js';
import { AskProvider } from './components/ask/ask-provider.js';
import { useAsk } from './lib/ask-context.js';
import { isPersonalContext } from './lib/personal-context.js';

import {
  CampaignUnsubscribePage,
  ApplicationReferencePage,
  EventInvitationPage,
  PublicProgramInvitationPage,
  InvitationEmailStopPage,
  NotificationUnsubscribePage,
  ClassroomDisplayPage,
  GoLinkPage,
  PublicWebsite,
  PublicWebsitePage,
  PublicEventPage,
  PublicCredentialPage,
  PublicProgramPage,
  PublicProgramsPage,
  ProgramEmailStopPage,
  SharedOfferingPage,
  AuthCallbackPage,
  PublicDocumentPage,
  AccountStartPage,
  FamilyStartPage,
  SiteNewPage,
} from './route-pages.js';
import { publicDocumentLinks } from './content/public-documents.js';
import { showsOperation } from './lib/organization-structure.js';
import { useOrganizationStructure } from './lib/use-organization-structure.js';
import { webConfiguration } from './lib/config.js';
import { siteOwnDomain } from './lib/public-website.js';
import {
  buildPhoneNavigation,
  buildWorkspaceNavigation,
} from './workspace-navigation.js';
import { UrgentAlertBanner } from './components/urgent-alert-banner.js';
import { WorkRunBar } from './components/work-run-bar.js';
import { moreGroup } from './navigation-model.js';
import {
  UnsavedChangesGuard,
  useGuardedNavigate,
} from './components/unsaved-changes-guard.js';
import { confirmLeave } from './lib/unsaved-changes.js';
import { useInAppLinks } from './lib/in-app-links.js';
import { clearAddresses } from './lib/address.js';
import { SiteAddressNames } from './components/site-address.js';
import {
  accessFieldErrors,
  confirmationChecklist,
  newPasswordErrors,
  passwordChecklist,
  type AccessField,
} from './lib/new-password.js';

const RoleWorkspaceRoute = lazy(() =>
  import('./workspace-routes.js').then((module) => ({
    default: module.RoleWorkspaceRoute,
  })),
);
const WorkspaceRoutes = lazy(() =>
  import('./workspace-routes.js').then((module) => ({
    default: module.WorkspaceRoutes,
  })),
);

function modifiedClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

function accountAccessError(cause: unknown, fallback: string): string {
  if (cause instanceof TypeError) {
    return 'Could not reach Becomuna. Check your connection and try again. If the problem continues, contact your administrator.';
  }
  return cause instanceof Error ? cause.message : fallback;
}

type AccessView = 'password' | 'email-code' | 'password-reset' | 'invitation';

const accessTitles: Record<AccessView, string> = {
  password: 'Sign in to Becomuna',
  'email-code': 'Sign in with an email code',
  'password-reset': 'Reset your password',
  invitation: 'Accept an invitation',
};

/**
 * Account entry for people who are not signed in. The address they opened
 * is kept, so signing in lands on it; `?access=invitation` opens invitation
 * acceptance and is dropped once signed in.
 */
function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { error } = useSession();
  const {
    signIn,
    completeTwoStep,
    acceptInvitation,
    requestCode,
    verifyCode,
    resetPassword,
  } = useAuthentication();
  const params = new URLSearchParams(location.search);
  const invitationRequested = params.get('access') === 'invitation';
  params.delete('access');
  const remaining = params.toString();
  const returnPath = location.pathname + (remaining ? '?' + remaining : '');
  const [chosen, setChosen] = useState<AccessView>('password');
  const view: AccessView = invitationRequested ? 'invitation' : chosen;
  const [email, setEmail] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [invitationCode, setInvitationCode] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'info' | 'success';
    text: string;
  }>();
  const [problem, setProblem] = useState('');
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<AccessField | 'confirmation', string>>
  >({});
  // Set when a correct password needs the code emailed for two-step verification.
  const [twoStep, setTwoStep] = useState<{
    challengeId: string;
    destination: string;
  }>();

  /** Show a refusal beside the fields it names, or in the notice when it names none. */
  function refuse(cause: unknown, fallback: string) {
    const fields = accessFieldErrors(cause);
    // Signing in checks an existing password, so its length is not the advice.
    if (view === 'password' && fields.accessCode) {
      setProblem('The email or password is incorrect.');
      return;
    }
    setFieldErrors(fields);
    if (!Object.keys(fields).length)
      setProblem(accountAccessError(cause, fallback));
  }

  function edit(field: keyof typeof fieldErrors, set: (value: string) => void) {
    return (value: string) => {
      set(value);
      setFieldErrors((current) => ({ ...current, [field]: undefined }));
    };
  }

  function choose(next: AccessView) {
    setChosen(next);
    setTwoStep(undefined);
    setChallengeId('');
    setCode('');
    setAccessCode('');
    setConfirmation('');
    setInvitationCode('');
    setFeedback(undefined);
    setProblem('');
    setFieldErrors({});
    if (invitationRequested) {
      void navigate(returnPath + location.hash, { replace: true });
    }
  }

  async function sendCode() {
    if (view !== 'email-code' && view !== 'password-reset') return;
    setProblem('');
    setFieldErrors({});
    setPending(true);
    try {
      const id = await requestCode(
        email.trim(),
        view === 'password-reset' ? 'reset' : 'sign-in',
      );
      setCode('');
      setChallengeId(id);
      setFeedback({
        tone: 'info',
        text: 'If this email is linked to an eligible account, check your inbox for an 8-digit code. Use the newest code within 10 minutes.',
      });
    } catch (cause) {
      refuse(cause, 'Could not request a code. Try again.');
    } finally {
      setPending(false);
    }
  }

  /** A correct password on a two-step account: ask for the emailed code. */
  function askForTwoStepCode(cause: TwoStepRequired) {
    setTwoStep({
      challengeId: cause.challenge.challengeId,
      destination: cause.challenge.destination,
    });
    setCode('');
    setProblem('');
    setFeedback({
      tone: 'info',
      text: `We emailed an 8-digit code to ${cause.challenge.destination}. Enter it within 10 minutes to finish signing in.`,
    });
  }

  async function resendTwoStepCode() {
    setPending(true);
    try {
      await signIn(email, accessCode);
    } catch (cause) {
      if (cause instanceof TwoStepRequired) askForTwoStepCode(cause);
      else
        setProblem(
          accountAccessError(cause, 'Could not send a new code. Try again.'),
        );
    } finally {
      setPending(false);
    }
  }

  async function submit() {
    if (pending) return;
    const coded = view === 'email-code' || view === 'password-reset';
    if (coded && !challengeId) return sendCode();
    setProblem('');
    setFieldErrors({});
    if (view === 'password-reset' || view === 'invitation') {
      const invalid = newPasswordErrors(accessCode, confirmation);
      if (invalid.error || invalid.confirmationError) {
        setFieldErrors({
          ...(invalid.error ? { accessCode: invalid.error } : {}),
          ...(invalid.confirmationError
            ? { confirmation: invalid.confirmationError }
            : {}),
        });
        return;
      }
    }
    setPending(true);
    try {
      if (coded) {
        const proof = { email: email.trim(), challengeId, code };
        if (view === 'password-reset') {
          await resetPassword(proof, accessCode);
          choose('password');
          setFeedback({
            tone: 'success',
            text: 'Password updated. Sign in with your new password.',
          });
          return;
        }
        await verifyCode(proof);
      } else if (view === 'invitation') {
        await acceptInvitation(email, invitationCode, accessCode);
      } else if (twoStep) {
        await completeTwoStep({
          email: email.trim(),
          challengeId: twoStep.challengeId,
          code,
        });
      } else {
        try {
          await signIn(email, accessCode);
        } catch (cause) {
          if (!(cause instanceof TwoStepRequired)) throw cause;
          askForTwoStepCode(cause);
          return;
        }
      }
      const fragment = classroomFragmentAfterSignIn(
        location.pathname,
        location.hash,
      );
      await navigate(returnPath + fragment, { replace: true });
    } catch (cause) {
      refuse(cause, 'Could not complete sign-in. Try again.');
    } finally {
      setPending(false);
    }
  }

  const refusedFields = Object.values(fieldErrors).some(Boolean);
  const message = problem || (!feedback && !refusedFields && error?.message);
  const back = { label: 'Back to sign in', onSelect: () => choose('password') };
  return (
    <AccountAccessPage
      frameId="main-content"
      title={twoStep ? 'Enter your sign-in code' : accessTitles[view]}
      subtitle={
        view === 'password' && !twoStep
          ? 'Use the email address associated with your account, or the username a parent chose for you.'
          : 'Use the email address associated with your account.'
      }
      acceptsUsername={view === 'password' && !twoStep}
      method={
        view === 'invitation' ? 'invitation' : twoStep ? 'email-code' : view
      }
      email={email}
      onEmailChange={edit('email', setEmail)}
      {...(fieldErrors.email ? { emailError: fieldErrors.email } : {})}
      credential={accessCode}
      onCredentialChange={setAccessCode}
      {...(view === 'invitation'
        ? {
            invitation: {
              code: invitationCode,
              onCodeChange: edit('invitationCode', setInvitationCode),
              ...(fieldErrors.invitationCode
                ? { error: fieldErrors.invitationCode }
                : {}),
            },
          }
        : {})}
      {...(challengeId || twoStep
        ? {
            oneTimeCode: {
              value: code,
              onChange: edit('code', setCode),
              ...(fieldErrors.code ? { error: fieldErrors.code } : {}),
            },
          }
        : {})}
      {...(view === 'invitation' || (challengeId && view === 'password-reset')
        ? {
            newPassword: {
              value: accessCode,
              confirmation,
              onChange: edit('accessCode', setAccessCode),
              onConfirmationChange: edit('confirmation', setConfirmation),
              requirements: passwordChecklist(accessCode),
              confirmationRequirements: confirmationChecklist(
                accessCode,
                confirmation,
              ),
              ...(fieldErrors.accessCode
                ? { error: fieldErrors.accessCode }
                : {}),
              ...(fieldErrors.confirmation
                ? { confirmationError: fieldErrors.confirmation }
                : {}),
            },
          }
        : {})}
      onSubmit={() => void submit()}
      pending={pending}
      feedback={
        <>
          {feedback && (
            <Notice tone={feedback.tone} announcement="polite">
              {feedback.text}
            </Notice>
          )}
          {message && (
            <Notice tone="danger" announcement="assertive">
              {message}
            </Notice>
          )}
        </>
      }
      footerLinks={[
        { label: 'Find a program', href: '/public/programs' },
        ...publicDocumentLinks,
      ]}
      alternatives={
        twoStep
          ? [
              {
                label: 'Send a new code',
                onSelect: () => void resendTwoStepCode(),
              },
              back,
            ]
          : view === 'password'
            ? [
                {
                  label: 'Email me a code instead',
                  onSelect: () => choose('email-code'),
                },
                {
                  label: 'Forgot password?',
                  onSelect: () => choose('password-reset'),
                },
              ]
            : challengeId
              ? [
                  { label: 'Send a new code', onSelect: () => void sendCode() },
                  back,
                ]
              : [back]
      }
      {...(view === 'password' && !twoStep
        ? {
            entryPoints: [
              {
                id: 'invitation',
                prompt: 'Have an invitation code?',
                label: 'Accept an invitation',
                href:
                  location.pathname +
                  '?' +
                  new URLSearchParams([
                    ...new URLSearchParams(remaining),
                    ['access', 'invitation'],
                  ]).toString(),
              },
              {
                id: 'account',
                prompt: 'New to Becomuna?',
                label: 'Create an account',
                href: accountStartHref('personal', location.pathname),
              },
              {
                id: 'family',
                prompt: 'Enrolling a child?',
                label: 'Create a family account',
                href: accountStartHref('family', location.pathname),
              },
              {
                id: 'site',
                prompt: 'Running a school or program?',
                label: 'Create a site',
                href: '/site/new',
              },
            ],
          }
        : {})}
    />
  );
}

/** Accept only an assignment already issued to the authenticated actor. */
function RouteFocus() {
  const location = useLocation();
  const opened = useRef(false);
  useEffect(() => {
    window.requestAnimationFrame(() => {
      const first = !opened.current;
      opened.current = true;
      // The first page can finish loading after the person has started, in the
      // account menu for example. Only an unused page takes the focus then.
      const active = document.activeElement;
      if (first && active && active !== document.body) return;
      document.querySelector<HTMLElement>('#main-content h1')?.focus();
    });
  }, [location.pathname]);
  return null;
}

function ContextControls() {
  const {
    session,
    contexts,
    operations,
    operationsComplete,
    contextPending,
    selectContext,
    selectOrganization,
    selectOperation,
    operationId,
    error,
  } = useSession();
  const structure = useOrganizationStructure(
    session?.workspace.organizationId || undefined,
  );
  const navigate = useNavigate();
  const [confirmation, setConfirmation] = useState<{
    action: () => void | Promise<void>;
    label: string;
  }>();
  const [confirming, setConfirming] = useState(false);
  if (!session) return null;

  function confirmChange(action: () => void | Promise<void>, label: string) {
    setConfirmation({ action, label });
  }

  async function applyChange() {
    if (!confirmation || confirming) return;
    setConfirming(true);
    try {
      await confirmation.action();
      setConfirmation(undefined);
      await navigate('/', { replace: true });
    } catch {
      // The shared session error is rendered by the workspace control.
    } finally {
      setConfirming(false);
    }
  }

  return (
    <Inline wrap gap="standard">
      <ProductContextSwitcher
        label="Workspace"
        kind="workspace"
        options={session.organizations.map((item) => ({
          id: item.organizationId,
          label: item.name,
        }))}
        value={session.workspace.organizationId || ''}
        disabled={contextPending || session.organizations.length < 2}
        state={
          error
            ? { kind: 'failed', detail: error.message }
            : contextPending
              ? { kind: 'pending' }
              : { kind: 'idle' }
        }
        onChange={(id) => {
          const option = session.organizations.find(
            (item) => item.organizationId === id,
          );
          if (option) {
            confirmChange(() => selectOrganization(id), option.name);
          }
        }}
      />
      {showsOperation(operations.length, structure.data) ? (
        <ProductContextSwitcher
          label="Operation"
          kind="workspace"
          searchable={operations.length > 10}
          options={[
            ...operations.map((item) => ({ id: item.id, label: item.name })),
            ...(operationsComplete
              ? []
              : [
                  {
                    id: 'not-listed',
                    label: 'Some operations are not listed here.',
                    detail: 'Refresh the page to try again.',
                    disabled: true,
                  },
                ]),
          ]}
          value={operationId}
          disabled={contextPending || operations.length < 2}
          state={contextPending ? { kind: 'pending' } : { kind: 'idle' }}
          onChange={(id) => {
            const option = operations.find((item) => item.id === id);
            if (option) {
              confirmChange(() => selectOperation(id), option.name);
            }
          }}
        />
      ) : null}
      <ProductContextSwitcher
        label="Account context"
        kind="account"
        options={contexts.map((item) => ({
          id: item.grantId,
          label: `${item.givenName} ${item.familyName}`,
          detail: item.purpose || item.grantKind,
        }))}
        value={session.context.grantId}
        disabled={contextPending || contexts.length < 2}
        state={contextPending ? { kind: 'pending' } : { kind: 'idle' }}
        onChange={(id) => {
          const option = contexts.find((item) => item.grantId === id);
          if (option) {
            confirmChange(
              () => selectContext(id),
              `${option.givenName} ${option.familyName}`,
            );
          }
        }}
      />
      <ActionDialog
        open={Boolean(confirmation)}
        title="Switch workspace context?"
        description={`Switch to ${confirmation?.label ?? ''}? Unfinished work on this page will be left behind.`}
        confirmLabel="Switch context"
        pending={confirming}
        onConfirm={() => void applyChange()}
        onClose={() => {
          if (!confirming) setConfirmation(undefined);
        }}
      />
    </Inline>
  );
}

const accountDestinations: Record<string, string> = {
  profile: '/me/settings/profile',
  settings: '/me/settings',
  help: '/help',
};

function AuthenticatedShell({ children }: { children: ReactNode }) {
  const { scopeKey } = useSession();
  return (
    <AskProvider key={scopeKey}>
      <WorkspaceShell>{children}</WorkspaceShell>
    </AskProvider>
  );
}

function WorkspaceShell({ children }: { children: ReactNode }) {
  const ask = useAsk();
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const { session, signOut, scopeKey } = useSession();
  const location = useLocation();
  const navigate = useGuardedNavigate();
  usePersonalActivityCollection();
  useInAppLinks();
  useEffect(() => clearAddresses, []);
  const groups = useMemo(
    () => (session ? buildWorkspaceNavigation(session, location.pathname) : []),
    [session, location.pathname],
  );
  const phoneItems = useMemo(
    () => (session ? buildPhoneNavigation(session, groups) : []),
    [session, groups],
  );
  const savedDisplay = useSavedDisplay();
  // More starts folded; a group holding the current page stays open.
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<string[]>([
    moreGroup.id,
  ]);
  const foldable = groups.some((group) => group.id === moreGroup.id);
  if (!session) return null;
  const canViewPersonalActivity = isPersonalContext(session);

  function navigateApp(
    item: ProductNavigationItem,
    event: MouseEvent<HTMLAnchorElement>,
  ) {
    if (modifiedClick(event)) return;
    event.preventDefault();
    void navigate(item.href);
  }

  return (
    <ProductShell
      {...(location.pathname === '/'
        ? {
            homePresentation: {
              ...homeGreeting(session.actor.givenName, savedDisplay),
              wallpaper: true,
            },
          }
        : {})}
      groups={groups}
      mobileDestinations={phoneItems}
      onNavigate={navigateApp}
      {...(foldable
        ? {
            collapsedGroupIds,
            onGroupToggle: (id: string) =>
              setCollapsedGroupIds((ids) =>
                ids.includes(id)
                  ? ids.filter((item) => item !== id)
                  : [...ids, id],
              ),
          }
        : {})}
      context={<ContextControls />}
      supportPanelRef={setDock}
      supportPanelOccupied={ask.open && location.pathname !== '/ask'}
      onSupportPanelRequest={() => ask.setOpen(false)}
      actions={
        <>
          <NavigationSearch session={session} />
          <AskButton />
          <NotificationLink key={scopeKey} />
        </>
      }
      account={
        <ProductAccountMenu
          name={`${session.actor.givenName} ${session.actor.familyName}`}
          {...(session.workspace.roles.length
            ? { detail: session.workspace.roles.join(', ') }
            : {})}
          label="Account menu"
          items={[
            ...(canViewPersonalActivity
              ? [
                  {
                    id: 'profile',
                    label: 'My profile',
                    icon: <ProductIcon name="user" />,
                  },
                  {
                    id: 'settings',
                    label: 'Settings',
                    icon: <ProductIcon name="settings" />,
                  },
                ]
              : []),
            {
              id: 'help',
              label: 'Help',
              icon: <ProductIcon name="help" />,
            },
            {
              id: 'sign-out',
              label: 'Sign out',
              icon: <ProductIcon name="signOut" />,
              separatorBefore: true,
            },
          ]}
          onSelect={(id) => {
            if (id === 'sign-out') {
              confirmLeave(() => void signOut());
              return;
            }
            const destination = accountDestinations[id];
            if (destination) void navigate(destination);
          }}
        />
      }
    >
      <AskPanel dock={dock} />
      <UrgentAlertBanner key={`${scopeKey}:urgent-alert`} />
      <WorkRunBar />
      <AccountPreferencesProvider>{children}</AccountPreferencesProvider>
      <IdleSessionWarning key={scopeKey} />
      <UnsavedChangesGuard />
      <SiteAddressNames />
    </ProductShell>
  );
}

/** The saved sign-in could not be checked, so it is kept and tried again. */
function SessionRetry() {
  const { reload, signOut } = useSession();
  return (
    <PageFrame id="main-content" tabIndex={-1}>
      <h1 tabIndex={-1}>We could not open your workspace</h1>
      <Notice tone="attention">
        You are still signed in, but Becomuna did not answer. Check your
        connection and try again.
      </Notice>
      <Inline>
        <Button type="button" onClick={() => void reload()}>
          Try again
        </Button>
        <Button type="button" variant="outline" onClick={() => void signOut()}>
          Sign out
        </Button>
      </Inline>
    </PageFrame>
  );
}

/** Everything but the website itself, sign-in included, opens on Becomuna. */
function OpenInApplication() {
  const { pathname, search, hash } = useLocation();
  useEffect(() => {
    if (webConfiguration.appOrigin) {
      window.location.replace(
        webConfiguration.appOrigin + pathname + search + hash,
      );
    }
  }, [pathname, search, hash]);
  return <Spinner label="Opening Becomuna…" />;
}

export function App() {
  const { session, restoring, restoreFailed, scopeKey } = useSession();
  const location = useLocation();
  const [pairedDisplayRunId, setPairedDisplayRunId] = useState<string>();

  // A site's own domain shows its website and nothing else of Becomuna.
  const ownDomain = siteOwnDomain(
    window.location.hostname,
    webConfiguration.appOrigin,
  );
  if (ownDomain) {
    return location.pathname === '/' ? (
      <PublicWebsite key={ownDomain} hostname={ownDomain} />
    ) : (
      <OpenInApplication />
    );
  }

  if (matchPath('/go/:code', location.pathname)) {
    return (
      <Routes>
        <Route path="/go/:code" element={<GoLinkPage />} />
      </Routes>
    );
  }

  if (matchPath('/unsubscribe/notifications/:token', location.pathname)) {
    return (
      <Routes>
        <Route
          path="/unsubscribe/notifications/:token"
          element={<NotificationUnsubscribePage />}
        />
      </Routes>
    );
  }

  // An outside guest has no account: the emailed link is enough.
  if (
    matchPath('/event-invitations/:token', location.pathname) ||
    matchPath('/unsubscribe/invitations/:token', location.pathname) ||
    matchPath('/unsubscribe/programs/:token', location.pathname)
  ) {
    return (
      <Routes>
        <Route
          path="/event-invitations/:token"
          element={<EventInvitationPage />}
        />
        <Route
          path="/unsubscribe/invitations/:token"
          element={<InvitationEmailStopPage />}
        />
        <Route
          path="/unsubscribe/programs/:token"
          element={<ProgramEmailStopPage />}
        />
      </Routes>
    );
  }

  // Someone asked for a reference has no account either.
  if (matchPath('/application-references/:token', location.pathname)) {
    return (
      <Routes>
        <Route
          path="/application-references/:token"
          element={<ApplicationReferencePage />}
        />
      </Routes>
    );
  }

  if (matchPath('/unsubscribe/:token', location.pathname)) {
    return (
      <Routes>
        <Route
          path="/unsubscribe/:token"
          element={<CampaignUnsubscribePage />}
        />
      </Routes>
    );
  }

  // An award's page is public to whoever holds its link.
  if (matchPath('/verify/:code', location.pathname)) {
    return (
      <Routes>
        <Route path="/verify/:code" element={<PublicCredentialPage />} />
      </Routes>
    );
  }

  // A program's live page is public: no session, no workspace.
  if (
    matchPath('/public/programs', location.pathname) ||
    matchPath('/public/programs/:programId', location.pathname)
  ) {
    return (
      <Routes>
        <Route path="/public/programs" element={<PublicProgramsPage />} />
        <Route
          path="/public/programs/:programId"
          element={<PublicProgramPage />}
        />
      </Routes>
    );
  }

  if (
    matchPath('/public/websites/:hostname', location.pathname) ||
    matchPath('/public/websites/:hostname/events/:eventId', location.pathname)
  ) {
    return (
      <Routes>
        <Route
          path="/public/websites/:hostname/events/:eventId"
          element={<PublicEventPage />}
        />
        <Route
          path="/public/websites/:hostname"
          element={<PublicWebsitePage />}
        />
      </Routes>
    );
  }

  const displayMatch = matchPath(
    '/classroom/display/:runId',
    location.pathname,
  );
  const displayPairing =
    displayMatch?.params.runId &&
    classroomDisplayPairing(location.hash, displayMatch.params.runId);
  // The display page removes the pairing fragment after reading it; keep the
  // anonymous projector route for the run that arrived with a valid pairing.
  if (
    displayPairing &&
    displayMatch?.params.runId &&
    displayMatch.params.runId !== pairedDisplayRunId
  ) {
    setPairedDisplayRunId(displayMatch.params.runId);
  }
  const anonymousDisplay = Boolean(
    displayMatch &&
    (displayPairing || displayMatch.params.runId === pairedDisplayRunId),
  );

  if (restoring) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <h1 tabIndex={-1}>Restoring your session</h1>
        <Spinner label="Opening your workspace." />
      </PageFrame>
    );
  }
  if (!session) {
    if (anonymousDisplay) {
      return (
        <Routes>
          <Route
            path="/classroom/display/:runId"
            element={<ClassroomDisplayPage />}
          />
        </Routes>
      );
    }
    return (
      <Routes>
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route
          path="/site/new"
          element={
            <Suspense fallback={<Spinner label="Loading…" />}>
              <SiteNewPage />
            </Suspense>
          }
        />
        <Route
          path="/start"
          element={
            <Suspense fallback={<Spinner label="Loading…" />}>
              <AccountStartPage />
            </Suspense>
          }
        />
        <Route
          path="/start/family"
          element={
            <Suspense fallback={<Spinner label="Loading…" />}>
              <FamilyStartPage />
            </Suspense>
          }
        />
        <Route
          path="/privacy"
          element={
            <Suspense fallback={<Spinner label="Loading…" />}>
              <PublicDocumentPage kind="privacy" signedIn={false} />
            </Suspense>
          }
        />
        <Route
          path="/terms"
          element={
            <Suspense fallback={<Spinner label="Loading…" />}>
              <PublicDocumentPage kind="terms" signedIn={false} />
            </Suspense>
          }
        />
        <Route
          path="/help"
          element={
            <Suspense fallback={<Spinner label="Loading…" />}>
              <PublicDocumentPage kind="help" signedIn={false} />
            </Suspense>
          }
        />
        <Route
          path="/program-invitations/:token"
          element={
            restoreFailed ? (
              <SessionRetry />
            ) : (
              <Suspense fallback={<Spinner label="Loading…" />}>
                <PublicProgramInvitationPage signIn={<SignInPage />} />
              </Suspense>
            )
          }
        />
        <Route
          path="/discover/:deploymentId"
          element={
            restoreFailed ? (
              <SessionRetry />
            ) : (
              <Suspense fallback={<Spinner label="Loading…" />}>
                <SharedOfferingPage signIn={<SignInPage />} />
              </Suspense>
            )
          }
        />
        <Route
          path="*"
          element={restoreFailed ? <SessionRetry /> : <SignInPage />}
        />
      </Routes>
    );
  }

  if (displayMatch) {
    return (
      <Routes key={scopeKey}>
        <Route
          path="/classroom/display/:runId"
          element={
            <RoleWorkspaceRoute kind="instructional">
              <ClassroomDisplayPage />
            </RoleWorkspaceRoute>
          }
        />
      </Routes>
    );
  }

  const workspace = (
    <AuthenticatedShell key={scopeKey}>
      <Suspense fallback={<Spinner label="Loading workspace…" />}>
        <RouteFocus />
        <WorkspaceRoutes />
      </Suspense>
    </AuthenticatedShell>
  );
  // This page already lists the same offers inside the workspace.
  return matchPath('/me/role-invitation', location.pathname) ? (
    workspace
  ) : (
    <RoleAcceptanceGate key={`entry:${scopeKey}`}>
      {workspace}
    </RoleAcceptanceGate>
  );
}
