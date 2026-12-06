import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from 'react';
import { createApi, defaultApiContext, type ApiContextValue } from './api';

interface ApiContextState {
  context: ApiContextValue;
  client: ReturnType<typeof createApi>;
  update: (patch: Partial<ApiContextValue>) => void;
  configured: boolean;
}

const ApiContext = createContext<ApiContextState | null>(null);
const configurationKey = 'becomuna.app.context';
const tokenKey = 'becomuna.app.token';

function initialContext(): ApiContextValue {
  try {
    const saved = JSON.parse(
      localStorage.getItem(configurationKey) || '{}',
    ) as Partial<ApiContextValue> & { siteId?: unknown };
    // Earlier releases persisted a server-inferred site as an explicit
    // selection; discard it so only deliberate selections are sent.
    delete saved.siteId;
    return {
      ...defaultApiContext,
      ...saved,
      accessToken: sessionStorage.getItem(tokenKey) || '',
    };
  } catch {
    return defaultApiContext;
  }
}

export function ApiContextProvider({ children }: { children: ReactNode }) {
  const [context, setContext] = useState(initialContext);
  const value = useMemo<ApiContextState>(
    () => ({
      context,
      client: createApi(context),
      update(patch) {
        setContext((current) => {
          const next = { ...current, ...patch };
          const { accessToken, ...persistent } = next;
          localStorage.setItem(configurationKey, JSON.stringify(persistent));
          if (accessToken) sessionStorage.setItem(tokenKey, accessToken);
          else sessionStorage.removeItem(tokenKey);
          return next;
        });
      },
      configured: Boolean(context.baseUrl && context.accessToken),
    }),
    [context],
  );

  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>;
}

export function useApiContext() {
  const value = useContext(ApiContext);
  if (!value) throw new Error('ApiContextProvider is missing.');
  return value;
}
