import type { paths } from '@becomuna/sdk';
import { signInHeaders } from './device-marker.js';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createBecomunaClient } from '@becomuna/sdk';
import { apiHeaders, createApi, unwrap } from './api.js';
import { useApiContext } from './api-context.js';
import { clearQueryCache } from './query.js';
import {
  clearAllRecentDestinations,
  clearNamedRecentDestinations,
} from './recent-destinations.js';
import {
  clearDeviceDrafts,
  pruneDeviceDrafts,
} from './device-draft-storage.js';
import {
  type OperationChoice,
  readOperationChoices,
  selectableOperations,
} from './operation-choices.js';
import { clearDeferredRoleAcceptance } from './role-acceptance.js';
import { namedScope } from './session-scope.js';
import {
  createSessionEndMonitor,
  installSessionEndMonitor,
  sessionEndMessage,
  sessionEndReason,
  sessionRefused,
  type SessionEndReason,
} from './session-ended.js';

export type SessionData =
  paths['/api/v1/auth/sessions/current']['get']['responses'][200]['content']['application/json'];
export type AuthContext =
  paths['/api/v1/auth/contexts']['get']['responses'][200]['content']['application/json']['items'][number];

export interface SessionValue {
  session: SessionData | undefined;
  contexts: AuthContext[];
  operations: OperationChoice[];
  /** False when some operations could not be listed to choose from. */
  operationsComplete: boolean;
  restoring: boolean;
  /** The saved session could not be checked; it is kept for `reload`. */
  restoreFailed: boolean;
  contextPending: boolean;
  error: Error | undefined;
  selectContext: (grantId: string) => Promise<void>;
  selectOrganization: (organizationId: string) => Promise<void>;
  selectOperation: (operationId: string) => void;
  operationId: string;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
  scopeKey: string;
  headers: ReturnType<typeof apiHeaders>;
  organizationHeaders: {
    'x-becomuna-organization'?: string;
  };
}

type EmailProof =
  paths['/api/v1/auth/email-sessions']['post']['requestBody']['content']['application/json'];
/** A correct password on an account with two-step verification: a code was
 * emailed to the sign-in address and completeTwoStep finishes signing in. */
export class TwoStepRequired extends Error {
  constructor(
    readonly challenge: {
      challengeId: string;
      destination: string;
      expiresAt: string;
    },
    message: string,
  ) {
    super(message);
    this.name = 'TwoStepRequired';
  }
}

export interface AuthenticationValue {
  requestCode: (email: string, purpose: 'reset' | 'sign-in') => Promise<string>;
  verifyCode: (proof: EmailProof) => Promise<SessionData>;
  resetPassword: (proof: EmailProof, accessCode: string) => Promise<void>;
  signIn: (email: string, accessCode: string) => Promise<SessionData>;
  /** Redeems the emailed code after signIn threw TwoStepRequired. */
  completeTwoStep: (proof: EmailProof) => Promise<SessionData>;
  acceptInvitation: (
    email: string,
    invitationCode: string,
    accessCode: string,
  ) => Promise<SessionData>;
  /** Emails a code to a person creating a site; returns its challenge id. */
  requestSiteSignup: (input: SiteSignupRequest) => Promise<string>;
  /** Emails a code to an adult creating a family account. */
  requestAccountSignup: (input: AccountSignupRequest) => Promise<string>;
  /** Asks a parent to open an account for a child under 13. */
  requestChildAccount: (input: ChildAccountRequest) => Promise<void>;
  /** Redeems the code: creates the account and signs in. */
  completeAccountSignup: (
    challengeId: string,
    proof: { email: string; code: string; accessCode: string },
  ) => Promise<SessionData>;
  /** Redeems the code: creates the account and site, and signs in. */
  completeSiteSignup: (
    challengeId: string,
    proof: { email: string; code: string; accessCode: string },
  ) => Promise<SitePlacement>;
}

export type SiteSignupRequest =
  paths['/api/v1/site-signups']['post']['requestBody']['content']['application/json'];
export type AccountSignupRequest =
  paths['/api/v1/account-signups']['post']['requestBody']['content']['application/json'];
export type ChildAccountRequest =
  paths['/api/v1/child-account-requests']['post']['requestBody']['content']['application/json'];
export type SitePlacement =
  paths['/api/v1/site-signups/{challengeId}/completion']['post']['responses'][201]['content']['application/json']['site'];

interface ExternalAuthenticationValue {
  completeExternalSignIn: (providerCredential: string) => Promise<SessionData>;
}

type OperationChoices = Awaited<ReturnType<typeof readOperationChoices>>;
const NO_OPERATIONS: OperationChoices = { items: [], complete: true };

const SessionContext = createContext<SessionValue | null>(null);
const AuthenticationContext = createContext<AuthenticationValue | null>(null);
const ExternalAuthenticationContext =
  createContext<ExternalAuthenticationValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const { context, client, update } = useApiContext();
  const headers = useMemo(() => apiHeaders(context), [context]);
  const [session, setSession] = useState<SessionData>();
  const [contexts, setContexts] = useState<AuthContext[]>([]);
  const [operations, setOperations] = useState<OperationChoices>(NO_OPERATIONS);
  const [restoring, setRestoring] = useState(Boolean(context.accessToken));
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [contextPending, setContextPending] = useState(false);
  const [error, setError] = useState<Error>();

  const loadOperations = useCallback(
    async (next: SessionData, credential: string) => {
      const organizationId = next.workspace.organizationId;
      const selectable = selectableOperations(next);
      if (!organizationId || !selectable.length) return NO_OPERATIONS;
      const scopedClient = createApi({
        ...context,
        accessToken: credential,
        organizationId,
        operationId: '',
      });
      return readOperationChoices(selectable, async (cursor) =>
        unwrap(
          await scopedClient.GET(
            '/api/v1/organizations/{organizationId}/operations',
            {
              headers: { 'x-becomuna-organization': organizationId },
              params: {
                path: { organizationId },
                query: { limit: 99, ...(cursor ? { cursor } : {}) },
              },
            },
          ),
        ),
      );
    },
    [context],
  );

  const loadContexts = useCallback(
    async (organizationId: string, credential: string) => {
      const scoped = {
        ...context,
        accessToken: credential,
        organizationId,
        operationId: '',
      };
      // The session is valid without its list of other contexts.
      const resolved = await createApi(scoped)
        .GET('/api/v1/auth/contexts', { headers: apiHeaders(scoped) })
        .catch(() => undefined);
      return resolved?.data?.items ?? [];
    },
    [context],
  );

  // The credential acceptSession just loaded a workspace for. Its first
  // refresh keeps the workspace on screen: replacing it with the restoring
  // page would close open menus and discard anything already typed.
  const acceptedCredential = useRef('');
  // Counts session changes, so a read that started before the person signed
  // out or switched cannot bring the earlier session back.
  const sessionChange = useRef(0);

  const acceptSession = useCallback(
    async (next: SessionData) => {
      if (!next.credential) {
        throw new Error('The session was not issued an API credential.');
      }
      const organizationId = next.workspace.organizationId || '';
      const [availableOperations, availableContexts] = await Promise.all([
        loadOperations(next, next.credential),
        loadContexts(organizationId, next.credential),
      ]);
      const operationId =
        next.workspace.operationId ||
        (availableOperations.items.length === 1
          ? (availableOperations.items[0]?.id ?? '')
          : '');
      if (next.credential !== context.accessToken) {
        acceptedCredential.current = next.credential;
      }
      sessionChange.current += 1;
      update({
        accessToken: next.credential,
        organizationId,
        operationId,
      });
      clearQueryCache();
      setOperations(availableOperations);
      setContexts(availableContexts);
      setSession(next);
      return next;
    },
    [context.accessToken, loadContexts, loadOperations, update],
  );

  const reload = useCallback(async () => {
    if (!context.accessToken) {
      setSession(undefined);
      setContexts([]);
      setRestoreFailed(false);
      setRestoring(false);
      return;
    }
    const accepted = acceptedCredential.current === context.accessToken;
    acceptedCredential.current = '';
    if (!accepted) setRestoring(true);
    const change = ++sessionChange.current;
    const superseded = () => sessionChange.current !== change;
    setRestoreFailed(false);
    setError(undefined);
    let status: number | undefined;
    try {
      const response = await client.GET('/api/v1/auth/sessions/current', {
        headers,
      });
      status = response.response.status;
      const next = unwrap(response);
      const availableOperations = await loadOperations(
        next,
        context.accessToken,
      );
      if (superseded()) return;
      const operationId =
        next.workspace.operationId ||
        (availableOperations.items.length === 1
          ? (availableOperations.items[0]?.id ?? '')
          : context.operationId);
      setOperations(availableOperations);
      if (operationId !== context.operationId) {
        update({ operationId });
      }
      setSession(next);
      // The session is valid without its list of other contexts.
      const resolved = await client
        .GET('/api/v1/auth/contexts', { headers })
        .catch(() => undefined);
      if (superseded()) return;
      setContexts(resolved?.data?.items ?? []);
    } catch (cause) {
      if (superseded()) return;
      if (!sessionRefused(status)) {
        setRestoreFailed(true);
        return;
      }
      const nextError =
        cause instanceof Error
          ? cause
          : new Error('The session could not be restored.');
      clearAllRecentDestinations();
      clearDeviceDrafts();
      update({ accessToken: '', organizationId: '', operationId: '' });
      setSession(undefined);
      setContexts([]);
      setOperations(NO_OPERATIONS);
      setError(nextError);
    } finally {
      setRestoring(false);
    }
  }, [client, context.accessToken, context.operationId, headers, update]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Whoever signs in here never finds what someone else had been writing.
  const accountId = session?.accountId;
  useEffect(() => {
    clearNamedRecentDestinations();
    if (accountId) pruneDeviceDrafts(accountId);
  }, [accountId]);

  // Ends the session on this page without a server call: used when the
  // server already ended it or its expiry has passed.
  const endLocally = useCallback(
    (reason: SessionEndReason = 'ended') => {
      sessionChange.current += 1;
      clearAllRecentDestinations();
      clearDeviceDrafts();
      clearDeferredRoleAcceptance();
      clearQueryCache();
      update({ accessToken: '', organizationId: '', operationId: '' });
      setSession(undefined);
      setContexts([]);
      setOperations(NO_OPERATIONS);
      setError(new Error(sessionEndMessage(reason)));
    },
    [update],
  );

  const baseUrl = context.baseUrl;
  const [endMonitor] = useState(() => {
    const confirmation = { baseUrl };
    const monitor = createSessionEndMonitor({
      async confirm(credential) {
        // Unobserved client: the confirming read must not report itself.
        const probe = createBecomunaClient({
          baseUrl: confirmation.baseUrl.replace(/\/$/, ''),
          accessToken: () => credential,
        });
        const { response } = await probe.GET('/api/v1/auth/sessions/current');
        return {
          status: response.status,
          reason: sessionEndReason(response),
        };
      },
      onEnded: (_credential, reason) => ended.current(reason),
    });
    return { monitor, confirmation };
  });
  const ended = useRef(endLocally);
  useEffect(() => {
    ended.current = endLocally;
    endMonitor.confirmation.baseUrl = baseUrl;
    endMonitor.monitor.setCredential(context.accessToken);
  }, [baseUrl, context.accessToken, endLocally, endMonitor]);
  useEffect(() => installSessionEndMonitor(endMonitor.monitor), [endMonitor]);

  useEffect(() => {
    if (!session) return;
    const remaining = new Date(session.expiresAt).getTime() - Date.now();
    if (remaining <= 0) {
      endLocally('expired');
      return;
    }
    const timer = window.setTimeout(
      () => endLocally('expired'),
      Math.min(remaining, 2_147_000_000),
    );
    return () => window.clearTimeout(timer);
  }, [endLocally, session]);

  const completeExternalSignIn = useCallback(
    async (providerCredential: string) => {
      setRestoring(true);
      setError(undefined);
      try {
        const response = await client.POST('/api/v1/auth/sessions', {
          headers: signInHeaders(),
          body: { idToken: providerCredential },
        });
        return await acceptSession(unwrap(response));
      } catch (cause) {
        const nextError =
          cause instanceof Error
            ? cause
            : new Error('Organizational sign-in could not be completed.');
        setError(nextError);
        throw nextError;
      } finally {
        setRestoring(false);
      }
    },
    [acceptSession, client],
  );

  const signIn = useCallback(
    async (email: string, accessCode: string) => {
      setError(undefined);
      try {
        const response = await client.POST('/api/v1/auth/sessions', {
          headers: signInHeaders(),
          body: { email, accessCode },
        });
        const refusal = response.error as
          | {
              code?: string;
              message?: string;
              twoStep?: {
                challengeId: string;
                destination: string;
                expiresAt: string;
              };
            }
          | undefined;
        if (refusal?.code === 'two_step_required' && refusal.twoStep)
          throw new TwoStepRequired(
            refusal.twoStep,
            refusal.message ||
              'Enter the code sent to your email to finish signing in.',
          );
        return await acceptSession(unwrap(response));
      } catch (cause) {
        if (cause instanceof TwoStepRequired) throw cause;
        const nextError =
          cause instanceof Error
            ? cause
            : new Error('Sign-in could not be completed.');
        setError(nextError);
        throw nextError;
      }
    },
    [acceptSession, client],
  );

  const acceptInvitation = useCallback(
    async (email: string, invitationCode: string, accessCode: string) => {
      setError(undefined);
      try {
        const response = await client.POST('/api/v1/auth/registrations', {
          headers: signInHeaders(),
          // Both are usually pasted, often with a stray space or line break.
          body: {
            email: email.trim(),
            invitationCode: invitationCode.trim(),
            accessCode,
          },
        });
        return await acceptSession(unwrap(response));
      } catch (cause) {
        const nextError =
          cause instanceof Error
            ? cause
            : new Error('The access invitation could not be accepted.');
        setError(nextError);
        throw nextError;
      }
    },
    [acceptSession, client],
  );

  const selectContext = useCallback(
    async (grantId: string) => {
      setContextPending(true);
      setError(undefined);
      try {
        const response = await client.POST('/api/v1/auth/context', {
          headers,
          body: { grantId },
        });
        await acceptSession(unwrap(response));
      } catch (cause) {
        const nextError =
          cause instanceof Error
            ? cause
            : new Error('The account context was not changed.');
        setError(nextError);
        throw nextError;
      } finally {
        setContextPending(false);
      }
    },
    [acceptSession, client, headers],
  );

  const selectOrganization = useCallback(
    async (organizationId: string) => {
      if (!session) throw new Error('Sign in before selecting a workspace.');
      setContextPending(true);
      setError(undefined);
      try {
        const response = await client.POST('/api/v1/auth/context', {
          headers: { 'x-becomuna-organization': organizationId },
          body: { grantId: session.context.grantId },
        });
        await acceptSession(unwrap(response));
      } catch (cause) {
        const nextError =
          cause instanceof Error
            ? cause
            : new Error('The workspace was not changed.');
        setError(nextError);
        throw nextError;
      } finally {
        setContextPending(false);
      }
    },
    [acceptSession, client, session],
  );

  const selectOperation = useCallback(
    (operationId: string) => {
      if (!operations.items.some((operation) => operation.id === operationId)) {
        throw new Error('The selected operation is not in this workspace.');
      }
      update({ operationId });
      clearQueryCache();
    },
    [operations, update],
  );

  const signOut = useCallback(async () => {
    setError(undefined);
    try {
      if (context.accessToken) {
        const result = await client.DELETE('/api/v1/auth/sessions/current', {
          headers,
        });
        if (!result.response.ok) {
          throw new Error('Sign-out could not be confirmed.');
        }
      }
    } catch {
      setError(
        new Error(
          'Signed out on this device. We could not confirm it everywhere.',
        ),
      );
    } finally {
      sessionChange.current += 1;
      clearAllRecentDestinations();
      clearDeviceDrafts();
      clearDeferredRoleAcceptance();
      clearQueryCache();
      update({ accessToken: '', organizationId: '', operationId: '' });
      setSession(undefined);
      setContexts([]);
      setOperations(NO_OPERATIONS);
    }
  }, [client, context.accessToken, headers, update]);

  const value = useMemo<SessionValue>(
    () => ({
      session,
      contexts,
      operations: operations.items,
      operationsComplete: operations.complete,
      restoring,
      restoreFailed,
      contextPending,
      error,
      selectContext,
      selectOrganization,
      selectOperation,
      operationId: context.operationId,
      signOut,
      reload,
      scopeKey: namedScope(
        session,
        context.organizationId,
        context.operationId,
      ),
      headers,
      organizationHeaders: context.organizationId
        ? { 'x-becomuna-organization': context.organizationId }
        : {},
    }),
    [
      context.organizationId,
      contextPending,
      contexts,
      operations,
      error,
      headers,
      reload,
      restoreFailed,
      restoring,
      selectContext,
      selectOrganization,
      selectOperation,
      session,
      context.operationId,
      signOut,
    ],
  );

  const authentication = useMemo<AuthenticationValue>(
    () => ({
      signIn,
      acceptInvitation,
      async requestCode(email, purpose) {
        setError(undefined);
        return unwrap(
          await client.POST('/api/v1/auth/email-codes', {
            body: { email, purpose },
          }),
        ).challengeId;
      },
      async completeTwoStep(proof) {
        setError(undefined);
        return acceptSession(
          unwrap(
            await client.POST('/api/v1/auth/two-step-sessions', {
              headers: signInHeaders(),
              body: proof,
            }),
          ),
        );
      },
      async verifyCode(proof) {
        setError(undefined);
        return acceptSession(
          unwrap(
            await client.POST('/api/v1/auth/email-sessions', {
              headers: signInHeaders(),
              body: proof,
            }),
          ),
        );
      },
      async resetPassword(proof, accessCode) {
        setError(undefined);
        unwrap(
          await client.POST('/api/v1/auth/password-resets', {
            body: { ...proof, accessCode },
          }),
        );
      },
      async requestSiteSignup(input) {
        setError(undefined);
        return unwrap(
          await client.POST('/api/v1/site-signups', { body: input }),
        ).challengeId;
      },
      async requestAccountSignup(input) {
        setError(undefined);
        return unwrap(
          await client.POST('/api/v1/account-signups', { body: input }),
        ).challengeId;
      },
      async requestChildAccount(input) {
        setError(undefined);
        unwrap(
          await client.POST('/api/v1/child-account-requests', { body: input }),
        );
      },
      async completeAccountSignup(challengeId, proof) {
        setError(undefined);
        return acceptSession(
          unwrap(
            await client.POST(
              '/api/v1/account-signups/{challengeId}/completion',
              {
                headers: signInHeaders(),
                params: { path: { challengeId } },
                body: proof,
              },
            ),
          ),
        );
      },
      async completeSiteSignup(challengeId, proof) {
        setError(undefined);
        const created = unwrap(
          await client.POST('/api/v1/site-signups/{challengeId}/completion', {
            headers: signInHeaders(),
            params: { path: { challengeId } },
            body: proof,
          }),
        );
        const { site, ...next } = created;
        await acceptSession(next);
        return site;
      },
    }),
    [acceptInvitation, signIn, acceptSession, client],
  );
  const externalAuthentication = useMemo<ExternalAuthenticationValue>(
    () => ({ completeExternalSignIn }),
    [completeExternalSignIn],
  );

  return (
    <SessionContext.Provider value={value}>
      <AuthenticationContext.Provider value={authentication}>
        <ExternalAuthenticationContext.Provider value={externalAuthentication}>
          {children}
        </ExternalAuthenticationContext.Provider>
      </AuthenticationContext.Provider>
    </SessionContext.Provider>
  );
}

export function useAuthentication(): AuthenticationValue {
  const value = useContext(AuthenticationContext);
  if (!value) throw new Error('SessionProvider is missing.');
  return value;
}

export function useExternalAuthentication(): ExternalAuthenticationValue {
  const value = useContext(ExternalAuthenticationContext);
  if (!value) throw new Error('SessionProvider is missing.');
  return value;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('SessionProvider is missing.');
  return value;
}
