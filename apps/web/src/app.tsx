import {
  ActionDialog,
  Button,
  Field,
  Inline,
  Input,
  PageFrame,
  ProductAccountMenu,
  ProductContextSwitcher,
  ProductIcon,
  ProductShell,
  Notice,
  SegmentedControl,
  Spinner,
  type ProductNavigationItem,
  Typography,
} from '@becomuna/brentwood';
import {
  Suspense,
  useEffect,
  useMemo,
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
import { useAuthentication, useSession } from './lib/session.js';

import {
  classroomDisplayPairing,
  classroomFragmentAfterSignIn,
} from './lib/classroom-code.js';

import { IdleSessionWarning } from './components/idle-session-warning.js';
import { usePersonalActivityCollection } from './lib/personal-activity-collection.js';
import { NotificationLink } from './components/notification-link.js';
import { NavigationSearch } from './components/navigation-search.js';
import { isPersonalContext } from './lib/personal-context.js';

import {
  CampaignUnsubscribePage,
  ClassroomDisplayPage,
  GoLinkPage,
  PublicWebsitePage,
  PublicEventPage,
  AuthCallbackPage,
} from './route-pages.js';
import { RoleWorkspaceRoute, WorkspaceRoutes } from './workspace-routes.js';
import { buildWorkspaceNavigation } from './workspace-navigation.js';
import {
  UnsavedChangesGuard,
  useGuardedNavigate,
} from './components/unsaved-changes-guard.js';
import { confirmLeave } from './lib/unsaved-changes.js';
import { useInAppLinks } from './lib/in-app-links.js';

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

function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { error } = useSession();
  const { signIn, acceptInvitation, requestCode, verifyCode, resetPassword } =
    useAuthentication();
  const [purpose, setPurpose] = useState<'sign-in' | 'reset'>();
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [feedback, setFeedback] = useState('');
  const [problem, setProblem] = useState('');
  const [confirmation, setConfirmation] = useState('');
  function changeMethod(next?: 'sign-in' | 'reset') {
    setPurpose(next);
    setCode('');
    setChallengeId('');
    setAccessCode('');
    setConfirmation('');
    setFeedback('');
    setProblem('');
    setInvitationCode('');
  }
  async function sendCode() {
    if (!purpose) return;
    setProblem('');
    setPending(true);
    try {
      const id = await requestCode(email.trim(), purpose);
      setCode('');
      setChallengeId(id);
      setFeedback(
        'If this email is linked to an eligible account, check your inbox for an 8-digit code. Use the newest code within 10 minutes.',
      );
    } catch (cause) {
      setProblem(
        accountAccessError(cause, 'Could not request a code. Try again.'),
      );
    } finally {
      setPending(false);
    }
  }
  const [mode, setMode] = useState<'existing' | 'invitation'>('existing');
  const [email, setEmail] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [invitationCode, setInvitationCode] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (purpose && !challengeId) return sendCode();
    setProblem('');
    setPending(true);
    try {
      if (purpose) {
        const proof = { email: email.trim(), challengeId, code };
        if (purpose === 'reset') {
          if (accessCode !== confirmation) {
            setProblem('The passwords do not match.');
            return;
          }
          await resetPassword(proof, accessCode);
          changeMethod();
          setFeedback('Password updated. Sign in with your new password.');
          return;
        }
        await verifyCode(proof);
      } else if (mode === 'invitation') {
        await acceptInvitation(email, invitationCode, accessCode);
      } else {
        await signIn(email, accessCode);
      }
      const fragment = classroomFragmentAfterSignIn(
        location.pathname,
        location.hash,
      );
      await navigate(`${location.pathname}${location.search}${fragment}`, {
        replace: true,
      });
    } catch (cause) {
      setProblem(
        accountAccessError(cause, 'Could not complete sign-in. Try again.'),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <div className="sign-in-panel">
        <Typography as="p" variant="caption" tone="muted">
          Becomuna
        </Typography>
        <h1 tabIndex={-1}>
          {purpose === 'reset'
            ? 'Reset your password'
            : purpose
              ? 'Sign in with an email code'
              : 'Sign in to your workspace'}
        </h1>
        <p>Use the email address associated with your account.</p>
        {!purpose && (
          <SegmentedControl
            label="Access method"
            value={mode}
            disabled={pending}
            options={[
              { value: 'existing', label: 'Sign in' },
              { value: 'invitation', label: 'Accept invitation' },
            ]}
            onValueChange={(value) => {
              if (value === 'existing' || value === 'invitation') {
                changeMethod();
                setMode(value);
              }
            }}
          />
        )}
        <form className="form-stack" onSubmit={(event) => void submit(event)}>
          <Field label="Email" required>
            <Input
              autoComplete="email"
              readOnly={Boolean(challengeId)}
              disabled={pending}
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          {mode === 'invitation' ? (
            <Field label="Invitation code" required>
              <Input
                autoComplete="one-time-code"
                disabled={pending}
                required
                minLength={24}
                maxLength={128}
                value={invitationCode}
                onChange={(event) => setInvitationCode(event.target.value)}
              />
            </Field>
          ) : null}
          {feedback && (
            <Notice tone="info" announcement="polite">
              {feedback}
            </Notice>
          )}
          {challengeId && (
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
          )}
          {(!purpose || (purpose === 'reset' && challengeId)) && (
            <>
              <Field
                label={purpose ? 'New password' : 'Private access code'}
                required
              >
                <Input
                  autoComplete={
                    purpose || mode === 'invitation'
                      ? 'new-password'
                      : 'current-password'
                  }
                  type="password"
                  disabled={pending}
                  required
                  minLength={12}
                  maxLength={256}
                  value={accessCode}
                  onChange={(event) => setAccessCode(event.target.value)}
                />
              </Field>
              {purpose && (
                <>
                  <p>
                    Use 12–256 characters without leading or trailing spaces.
                  </p>
                  <Field label="Confirm new password" required>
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
            </>
          )}
          {(problem || (!purpose && !feedback && error)) && (
            <Notice tone="danger" announcement="assertive">
              {problem || error?.message}
            </Notice>
          )}
          <Button type="submit" loading={pending} disabled={pending}>
            {purpose && !challengeId
              ? 'Email me a code'
              : purpose === 'reset'
                ? 'Reset password'
                : mode === 'invitation'
                  ? 'Accept access invitation'
                  : 'Sign in'}
          </Button>
          {purpose ? (
            <>
              {challengeId && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => void sendCode()}
                >
                  Send a new code
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => changeMethod()}
              >
                Back to sign in
              </Button>
            </>
          ) : (
            mode === 'existing' && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => changeMethod('reset')}
                >
                  Forgot password?
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => changeMethod('sign-in')}
                >
                  Sign in with an email code
                </Button>
              </>
            )
          )}
        </form>
      </div>
    </PageFrame>
  );
}

/** Accept only an assignment already issued to the authenticated actor. */
function RouteFocus() {
  const location = useLocation();
  useEffect(() => {
    window.requestAnimationFrame(() => {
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
    contextPending,
    selectContext,
    selectOrganization,
    selectOperation,
    operationId,
    error,
  } = useSession();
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
      {operations.length ? (
        <ProductContextSwitcher
          label="Operation"
          kind="workspace"
          options={operations.map((item) => ({
            id: item.id,
            label: item.name,
          }))}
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
  profile: '/me/professional-profile',
  activity: '/me/activity',
  purchases: '/me/purchases',
  settings: '/me/settings',
  'role-invitation': '/me/role-invitation',
};

function AuthenticatedShell({ children }: { children: ReactNode }) {
  const { session, signOut, scopeKey } = useSession();
  const location = useLocation();
  const navigate = useGuardedNavigate();
  usePersonalActivityCollection();
  useInAppLinks();
  const groups = useMemo(
    () => (session ? buildWorkspaceNavigation(session, location.pathname) : []),
    [session, location.pathname],
  );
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
      groups={groups}
      onNavigate={navigateApp}
      context={<ContextControls />}
      actions={
        <>
          <NavigationSearch groups={groups} />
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
                    id: 'activity',
                    label: 'My activity',
                    icon: <ProductIcon name="evidence" />,
                  },
                  {
                    id: 'purchases',
                    label: 'My purchases',
                    icon: <ProductIcon name="evidence" />,
                  },
                  {
                    id: 'settings',
                    label: 'Settings',
                    icon: <ProductIcon name="settings" />,
                  },
                  {
                    id: 'role-invitation',
                    label: 'Accept role invitation',
                    icon: <ProductIcon name="organization" />,
                  },
                ]
              : []),
            {
              id: 'sign-out',
              label: 'Sign out',
              icon: <ProductIcon name="signOut" />,
              separatorBefore: canViewPersonalActivity,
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
      {children}
      <IdleSessionWarning key={scopeKey} />
      <UnsavedChangesGuard />
    </ProductShell>
  );
}

export function App() {
  const { session, restoring, scopeKey } = useSession();
  const location = useLocation();
  const [pairedDisplayRunId, setPairedDisplayRunId] = useState<string>();

  if (matchPath('/go/:code', location.pathname)) {
    return (
      <Routes>
        <Route path="/go/:code" element={<GoLinkPage />} />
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
        <Spinner label="Checking your authorized workspace." />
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
        <Route path="*" element={<SignInPage />} />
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

  return (
    <AuthenticatedShell key={scopeKey}>
      <Suspense fallback={<Spinner label="Loading workspace…" />}>
        <RouteFocus />
        <WorkspaceRoutes />
      </Suspense>
    </AuthenticatedShell>
  );
}
