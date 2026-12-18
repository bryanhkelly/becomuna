const storageKey = 'becomuna.device-marker';
const markerPattern = /^[A-Za-z0-9_-]{22,128}$/;

function newMarker(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * A random marker for this browser, sent only with sign-in so the server can
 * tell a new device from a known one and alert the account owner. It carries
 * no identity, is stored hashed on the server, and is never a credential.
 */
export function deviceMarker(storage: Storage | undefined = globalStorage()) {
  try {
    const existing = storage?.getItem(storageKey);
    if (existing && markerPattern.test(existing)) return existing;
    const marker = newMarker();
    storage?.setItem(storageKey, marker);
    return marker;
  } catch {
    // Private browsing or blocked storage: every sign-in looks new.
    return undefined;
  }
}

function globalStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** Headers for a sign-in request. */
export function signInHeaders(): Record<string, string> {
  const marker = deviceMarker();
  return marker ? { 'x-becomuna-device': marker } : {};
}
