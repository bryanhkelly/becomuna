/** A site-registered classroom device keeps its own registration: the
 * device id, the site, and the device key it proves when it pairs. The key
 * is a device credential, not a person's: it is generated here, sent once at
 * registration (the server keeps only its SHA-256) and never displayed. */
export interface ClassroomDeviceRegistration {
  deviceId: string;
  siteId: string;
  label: string;
  deviceKey: string;
}

const storageKey = 'becomuna.classroom-device';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function readClassroomDevice(): ClassroomDeviceRegistration | null {
  try {
    const value: unknown = JSON.parse(storage()?.getItem(storageKey) ?? 'null');
    if (
      value &&
      typeof value === 'object' &&
      'deviceId' in value &&
      'siteId' in value &&
      'label' in value &&
      'deviceKey' in value &&
      typeof value.deviceId === 'string' &&
      uuid.test(value.deviceId) &&
      typeof value.siteId === 'string' &&
      uuid.test(value.siteId) &&
      typeof value.label === 'string' &&
      typeof value.deviceKey === 'string' &&
      value.deviceKey.length >= 32
    ) {
      return {
        deviceId: value.deviceId,
        siteId: value.siteId,
        label: value.label,
        deviceKey: value.deviceKey,
      };
    }
  } catch {
    // An unreadable entry is treated as no registration.
  }
  return null;
}

export function saveClassroomDevice(registration: ClassroomDeviceRegistration) {
  storage()?.setItem(storageKey, JSON.stringify(registration));
}

export function forgetClassroomDevice() {
  storage()?.removeItem(storageKey);
}

/** 32 random bytes, base64url. */
export function newDeviceKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
