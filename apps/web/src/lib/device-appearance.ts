export const themes = ['system', 'light', 'dark'] as const;
export const densities = ['standard', 'compact'] as const;

export type DeviceAppearance = {
  theme: (typeof themes)[number];
  density: (typeof densities)[number];
};

export const defaultDeviceAppearance: DeviceAppearance = {
  theme: 'system',
  density: 'standard',
};

export function isTheme(value: unknown): value is DeviceAppearance['theme'] {
  return themes.some((theme) => theme === value);
}

export function isDensity(
  value: unknown,
): value is DeviceAppearance['density'] {
  return densities.some((density) => density === value);
}

function storageKey(accountId: string) {
  return `becomuna.appearance.v1:${accountId}`;
}

/** Only presentation choices, scoped to the authenticated account on this device. */
export function readDeviceAppearance(
  storage: Pick<Storage, 'getItem'>,
  accountId: string,
): DeviceAppearance {
  try {
    const value: unknown = JSON.parse(
      storage.getItem(storageKey(accountId)) ?? 'null',
    );
    if (
      value &&
      typeof value === 'object' &&
      'theme' in value &&
      'density' in value
    ) {
      return {
        theme: isTheme(value.theme)
          ? value.theme
          : defaultDeviceAppearance.theme,
        density: isDensity(value.density)
          ? value.density
          : defaultDeviceAppearance.density,
      };
    }
  } catch {
    // Storage may be unavailable or contain an older/corrupt value.
  }
  return { ...defaultDeviceAppearance };
}

export function writeDeviceAppearance(
  storage: Pick<Storage, 'setItem'>,
  accountId: string,
  appearance: DeviceAppearance,
): boolean {
  if (
    !accountId ||
    !isTheme(appearance.theme) ||
    !isDensity(appearance.density)
  )
    return false;
  try {
    storage.setItem(storageKey(accountId), JSON.stringify(appearance));
    return true;
  } catch {
    return false;
  }
}
