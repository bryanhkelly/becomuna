import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  defaultDeviceAppearance,
  readDeviceAppearance,
  writeDeviceAppearance,
  type DeviceAppearance,
} from './device-appearance.js';
import { useSession } from './session.js';

interface AppearanceValue {
  appearance: DeviceAppearance;
  save: (next: DeviceAppearance) => boolean;
}

const AppearanceContext = createContext<AppearanceValue | null>(null);

function AppearanceScope({
  accountId,
  children,
}: {
  accountId: string;
  children: ReactNode;
}) {
  const [appearance, setAppearance] = useState(() => {
    try {
      return accountId
        ? readDeviceAppearance(window.localStorage, accountId)
        : { ...defaultDeviceAppearance };
    } catch {
      return { ...defaultDeviceAppearance };
    }
  });

  useLayoutEffect(() => {
    // These are the documented Brentwood root controls, not style overrides.
    const root = document.documentElement;
    root.dataset['theme'] = appearance.theme;
    root.dataset['density'] = appearance.density;
    return () => {
      delete root.dataset['theme'];
      delete root.dataset['density'];
    };
  }, [appearance]);

  function save(next: DeviceAppearance) {
    try {
      if (!writeDeviceAppearance(window.localStorage, accountId, next))
        return false;
      setAppearance(next);
      return true;
    } catch {
      return false;
    }
  }

  return (
    <AppearanceContext.Provider value={{ appearance, save }}>
      {children}
    </AppearanceContext.Provider>
  );
}

export function DeviceAppearanceProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { session } = useSession();
  const accountId = session?.accountId ?? '';
  // Remount on account changes, not workspace or represented-person changes.
  return (
    <AppearanceScope key={accountId} accountId={accountId}>
      {children}
    </AppearanceScope>
  );
}

export function useDeviceAppearance() {
  const value = useContext(AppearanceContext);
  if (!value) throw new Error('DeviceAppearanceProvider is missing.');
  return value;
}
