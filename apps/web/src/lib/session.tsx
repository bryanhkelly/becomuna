import type { paths } from '@becomuna/sdk';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { apiHeaders, createApi, unwrap } from './api.js';
import { useApiContext } from './api-context.js';
import { clearQueryCache } from './query.js';
import { namedScope } from './session-scope.js';

export type SessionData =
  paths['/api/v1/auth/sessions/current']['get']['responses'][200]['content']['application/json'];
export type AuthContext =
  paths['/api/v1/auth/contexts']['get']['responses'][200]['content']['application/json']['items'][number];

export interface SessionValue {
  session: SessionData | undefined;
  contexts: AuthContext[];
  restoring: boolean;
  contextPending: boolean;
  error: Error | undefined;
  selectContext: (grantId: string) => Promise<void>;
  selectOrganization: (organizationId: string) => Promise<void>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
  scopeKey: string;
  headers: ReturnType<typeof apiHeaders>;
}

export interface AuthenticationValue {
  signIn: (email: string, accessCode: string) => Promise<SessionData>;
  acceptInvitation: (
    email: string,
    invitationCode: string,
    accessCode: string,
  ) => Promise<SessionData>;
}

interface ExternalAuthenticationValue {
  completeExternalSignIn: (providerCredential: string) => Promise<SessionData>;
}

const SessionContext = createContext<SessionValue | null>(null);
const AuthenticationContext = createContext<AuthenticationValue | null>(null);
const ExternalAuthenticationContext =
  createContext<ExternalAuthenticationValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const { context, update } = useApiContext();
  const client = useMemo(() => createApi(context), [context]);
  const headers = useMemo(() => apiHeaders(context), [context]);
  const [session, setSession] = useState<SessionData>();
  const [contexts, setContexts] = useState<AuthContext[]>([]);
  const [restoring, setRestoring] = useState(Boolean(context.accessToken));
  const [contextPending, setContextPending] = useState(false);
  const [error, setError] = useState<Error>();

  const acceptSession = useCallback(
    (next: SessionData) => {
      if (!next.credential) {
        throw new Error('The session was not issued an API credential.');
      }
      const organizationId = next.workspace.organizationId || '';
      update({
        accessToken: next.credential,
        organizationId,
        operationId: next.workspace.operationId || '',
        siteId: next.workspace.siteId || '',
      });
      clearQueryCache();
      setSession(next);
      return next;
    },
    [update],
  );

  const reload = useCallback(async () => {
    if (!context.accessToken) {
      setSession(undefined);
      setContexts([]);
      setRestoring(false);
      return;
    }
    setRestoring(true);
    setError(undefined);
    try {
      const response = await client.GET('/api/v1/auth/sessions/current', {
        headers,
      });
      const next = unwrap(response);
      setSession(next);
      const resolved = await client.GET('/api/v1/auth/contexts', { headers });
      setContexts(unwrap(resolved).items);
    } catch (cause) {
      const nextError =
        cause instanceof Error
          ? cause
          : new Error('The session could not be restored.');
      update({ accessToken: '', operationId: '', siteId: '' });
      setSession(undefined);
      setContexts([]);
      setError(nextError);
    } finally {
      setRestoring(false);
    }
  }, [client, context.accessToken, headers, update]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!session) return;
    const remaining = new Date(session.expiresAt).getTime() - Date.now();
    if (remaining <= 0) {
      update({ accessToken: '', operationId: '', siteId: '' });
      setSession(undefined);
      setContexts([]);
      return;
    }
    const timer = window.setTimeout(
      () => {
        update({ accessToken: '', operationId: '', siteId: '' });
        setSession(undefined);
        setContexts([]);
      },
      Math.min(remaining, 2_147_000_000),
    );
    return () => window.clearTimeout(timer);
  }, [session, update]);

  const completeExternalSignIn = useCallback(
    async (providerCredential: string) => {
      setRestoring(true);
      setError(undefined);
      try {
        const response = await client.POST('/api/v1/auth/sessions', {
          headers,
          body: { idToken: providerCredential },
        });
        return acceptSession(unwrap(response));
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
    [acceptSession, client, headers],
  );

  const signIn = useCallback(
    async (email: string, accessCode: string) => {
      setRestoring(true);
      setError(undefined);
      try {
        const response = await client.POST('/api/v1/auth/sessions', {
          headers,
          body: { email, accessCode },
        });
        return acceptSession(unwrap(response));
      } catch (cause) {
        const nextError =
          cause instanceof Error
            ? cause
            : new Error('Sign-in could not be completed.');
        setError(nextError);
        throw nextError;
      } finally {
        setRestoring(false);
      }
    },
    [acceptSession, client, headers],
  );

  const acceptInvitation = useCallback(
    async (email: string, invitationCode: string, accessCode: string) => {
      setRestoring(true);
      setError(undefined);
      try {
        const response = await client.POST('/api/v1/auth/registrations', {
          headers,
          body: { email, invitationCode, accessCode },
        });
        return acceptSession(unwrap(response));
      } catch (cause) {
        const nextError =
          cause instanceof Error
            ? cause
            : new Error('The access invitation could not be accepted.');
        setError(nextError);
        throw nextError;
      } finally {
        setRestoring(false);
      }
    },
    [acceptSession, client, headers],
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
        acceptSession(unwrap(response));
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
          headers: { ...headers, 'x-becomuna-organization': organizationId },
          body: { grantId: session.context.grantId },
        });
        acceptSession(unwrap(response));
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
    [acceptSession, client, headers, session],
  );

  const signOut = useCallback(async () => {
    if (context.accessToken) {
      try {
        await client.DELETE('/api/v1/auth/sessions/current', { headers });
      } finally {
        update({ accessToken: '', operationId: '', siteId: '' });
      }
    } else {
      update({ accessToken: '', operationId: '', siteId: '' });
    }
    clearQueryCache();
    setSession(undefined);
    setContexts([]);
  }, [client, context.accessToken, headers, update]);

  const value = useMemo<SessionValue>(
    () => ({
      session,
      contexts,
      restoring,
      contextPending,
      error,
      selectContext,
      selectOrganization,
      signOut,
      reload,
      scopeKey: namedScope(session, context.organizationId),
      headers,
    }),
    [
      context.organizationId,
      contextPending,
      contexts,
      error,
      headers,
      reload,
      restoring,
      selectContext,
      selectOrganization,
      session,
      signOut,
    ],
  );

  const authentication = useMemo<AuthenticationValue>(
    () => ({ signIn, acceptInvitation }),
    [acceptInvitation, signIn],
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
