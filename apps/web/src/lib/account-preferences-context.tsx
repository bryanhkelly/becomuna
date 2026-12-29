import type { paths } from '@becomuna/sdk';
import {
  createContext,
  Fragment,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { unwrap } from './api.js';
import { useDeviceAppearance } from './device-appearance-context.js';
import type { DeviceAppearance } from './device-appearance.js';
import { setDisplayPreferences } from './format.js';
import { isPersonalContext } from './personal-context.js';
import { invalidateSdkQuery, useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export type AccountPreferences =
  paths['/api/v1/me/preferences']['get']['responses']['200']['content']['application/json'];
export type AccountPreferencesChange = NonNullable<
  paths['/api/v1/me/preferences']['put']['requestBody']
>['content']['application/json'];

interface PreferencesValue {
  preferences: AccountPreferences | undefined;
  loading: boolean;
  error: unknown;
  /** Saves a partial change and applies the result everywhere. */
  update: (change: AccountPreferencesChange) => Promise<AccountPreferences>;
  /**
   * Keeps a message across the remount a new display format causes. Set it
   * before a save that may remount; `peek` returns it only once the display
   * format has changed since it was set.
   */
  announcement: {
    set: (text: string | undefined) => void;
    peek: () => string | undefined;
  };
}

const PreferencesContext = createContext<PreferencesValue | null>(null);

/** The API's comfortable density is the device appearance's standard density. */
export function deviceDensity(
  density: AccountPreferences['appearance']['density'],
): DeviceAppearance['density'] {
  return density === 'compact' ? 'compact' : 'standard';
}

export function accountDensity(
  density: DeviceAppearance['density'],
): AccountPreferences['appearance']['density'] {
  return density === 'compact' ? 'compact' : 'comfortable';
}

/** Brentwood's documented root attributes for each accessibility choice. */
export function accessibilityAttributes(
  accessibility: AccountPreferences['accessibility'] | undefined,
): Record<'motion' | 'textSize' | 'contrast' | 'links', string | undefined> {
  return {
    motion: accessibility?.reduceMotion ? 'reduce' : undefined,
    textSize: accessibility?.largerText ? 'large' : undefined,
    contrast: accessibility?.highContrast ? 'more' : undefined,
    links: accessibility?.underlineLinks ? 'underline' : undefined,
  };
}

/** The person's own preferences: one shared read for the shell and its pages. */
function usePreferencesQuery() {
  const { client, session, scopeKey } = useScopedSdk();
  const personal = isPersonalContext(session);
  const key = `${scopeKey}:account-preferences`;
  const query = useSdkQuery(key, async (signal) =>
    personal
      ? unwrap(await client.GET('/api/v1/me/preferences', { signal }))
      : null,
  );
  return { ...query, key };
}

/** The saved language and time zone, for the shell above the provider. */
export function useSavedDisplay(): { locale?: string; timeZone?: string } {
  const saved = usePreferencesQuery().data;
  if (!saved?.stored) return {};
  return {
    locale: saved.locale,
    ...(saved.timeZone ? { timeZone: saved.timeZone } : {}),
  };
}

/**
 * Loads the person's saved preferences once they are signed in to their own
 * account, and applies them: language and region to every date and time,
 * accessibility choices to the page root, and appearance on every device
 * when they chose to sync it.
 */
export function AccountPreferencesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { client } = useScopedSdk();
  const query = usePreferencesQuery();
  const { key } = query;
  const preferences = query.data ?? undefined;
  const { appearance, save } = useDeviceAppearance();

  // Formatters read module state, so set it before children render.
  // Until something is saved, this device's own language and zone apply.
  const applied = preferences?.stored ? preferences : undefined;
  const displayKey = applied
    ? [
        applied.locale,
        applied.timeZone ?? '',
        applied.dateFormat,
        applied.hourCycle,
      ].join('|')
    : 'device';
  useMemo(() => {
    setDisplayPreferences(
      applied
        ? {
            locale: applied.locale,
            ...(applied.timeZone ? { timeZone: applied.timeZone } : {}),
            dateFormat: applied.dateFormat,
            hourCycle: applied.hourCycle,
          }
        : {},
    );
    // displayKey captures every field read above.
  }, [displayKey]);

  const attributes = accessibilityAttributes(preferences?.accessibility);
  useLayoutEffect(() => {
    const root = document.documentElement;
    for (const [name, value] of Object.entries(attributes)) {
      if (value) root.dataset[name] = value;
      else delete root.dataset[name];
    }
    return () => {
      for (const name of Object.keys(attributes)) delete root.dataset[name];
    };
  }, [
    attributes.motion,
    attributes.textSize,
    attributes.contrast,
    attributes.links,
  ]);

  // Synced appearance follows the account to this device.
  const synced = preferences?.syncAppearance ? preferences.appearance : null;
  useLayoutEffect(() => {
    if (!synced) return;
    const next = {
      theme: synced.theme,
      density: deviceDensity(synced.density),
    };
    if (next.theme !== appearance.theme || next.density !== appearance.density)
      save(next);
  }, [synced?.theme, synced?.density]);

  // The message is released only after the display format, and so the page, changed.
  const shownKey = useRef(displayKey);
  shownKey.current = displayKey;
  const announced = useRef<{ text: string; key: string } | undefined>(
    undefined,
  );
  const announcement = useMemo(
    () => ({
      set: (text: string | undefined) => {
        announced.current =
          text === undefined ? undefined : { text, key: shownKey.current };
      },
      peek: () =>
        announced.current && announced.current.key !== shownKey.current
          ? announced.current.text
          : undefined,
    }),
    [],
  );

  const value = useMemo<PreferencesValue>(
    () => ({
      announcement,
      preferences,
      loading: query.loading,
      error: query.error,
      async update(change) {
        const saved = unwrap(
          await client.PUT('/api/v1/me/preferences', { body: change }),
        );
        await invalidateSdkQuery(key);
        return saved;
      },
    }),
    [announcement, client, key, preferences, query],
  );

  return (
    <PreferencesContext.Provider value={value}>
      {/* A new language, zone or format re-renders every formatted date. */}
      <Fragment key={displayKey}>{children}</Fragment>
    </PreferencesContext.Provider>
  );
}

export function useAccountPreferences() {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error('AccountPreferencesProvider is missing.');
  return value;
}
