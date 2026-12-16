import {
  ActionDialog,
  Button,
  Field,
  Input,
  PageFrame,
  ProductContextSwitcher,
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

import { isPersonalContext } from './lib/personal-context.js';

import {
  ClassroomDisplayPage,
  GoLinkPage,
  PublicWebsitePage,
  AuthCallbackPage,
} from './route-pages.js';
import { RoleWorkspaceRoute, WorkspaceRoutes } from './workspace-routes.js';
import { buildWorkspaceNavigation } from './workspace-navigation.js';

function modifiedClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { error } = useSession();
  const { signIn, acceptInvitation } = useAuthentication();
  const [mode, setMode] = useState<'existing' | 'invitation'>('existing');
  const [email, setEmail] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [invitationCode, setInvitationCode] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      if (mode === 'invitation') {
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
    } catch {
      // SessionProvider exposes the rejected authentication outcome.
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
        <h1 tabIndex={-1}>Sign in to your workspace</h1>
        <p>
          Access your learning, teaching, and community workspaces.
        </p>
        <SegmentedControl
          label="Access method"
          value={mode}
          disabled={pending}
          options={[
            { value: 'existing', label: 'Sign in' },
            { value: 'invitation', label: 'Accept invitation' },
          ]}
          onValueChange={(value) => {
            if (value === 'existing' || value === 'invitation') setMode(value);
          }}
        />
        <form className="form-stack" onSubmit={(event) => void submit(event)}>
          <Field label="Email" required>
            <Input
              autoComplete="email"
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
          <Field label="Private access code" required>
            <Input
              autoComplete={
                mode === 'invitation' ? 'new-password' : 'current-password'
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
          {error ? (
            <Notice tone="danger" announcement="assertive">
              {error.message}
            </Notice>
          ) : null}
          <Button type="submit" loading={pending} disabled={pending}>
            {mode === 'invitation' ? 'Accept access invitation' : 'Sign in'}
          </Button>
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
    <div className="context-controls">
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
    </div>
  );
}

function AuthenticatedShell({ children }: { children: ReactNode }) {
  const { session, signOut } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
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
      account={
        <div className="account-summary">
          <strong>{`${session.actor.givenName} ${session.actor.familyName}`}</strong>
          <span>
            {session.workspace.roles.join(', ') || 'No workspace role'}
          </span>
          {canViewPersonalActivity ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void navigate('/me/professional-profile')}
              >
                My profile
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void navigate('/me/settings')}
              >
                Settings
              </Button>
            </>
          ) : null}
          {canViewPersonalActivity ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void navigate('/me/role-invitation')}
            >
              Accept role invitation
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void signOut()}
          >
            Sign out
          </Button>
        </div>
      }
    >
      {children}
    </ProductShell>
  );
}

export function App() {
  const { session, restoring, scopeKey } = useSession();
  const location = useLocation();

  if (matchPath('/go/:code', location.pathname)) {
    return (
      <Routes>
        <Route path="/go/:code" element={<GoLinkPage />} />
      </Routes>
    );
  }

  if (matchPath('/public/websites/:hostname', location.pathname)) {
    return (
      <Routes>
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

  if (restoring) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <h1 tabIndex={-1}>Restoring your session</h1>
        <Spinner label="Checking your authorized workspace." />
      </PageFrame>
    );
  }
  if (!session) {
    if (displayMatch && displayPairing) {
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
