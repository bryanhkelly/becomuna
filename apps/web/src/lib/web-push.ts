/** The service worker that shows pushed notifications. */
export const pushWorkerPath = '/push-worker.js';

/** Whether this browser can receive web push. */
export function pushSupported(
  scope: {
    navigator?: { serviceWorker?: unknown };
    PushManager?: unknown;
    Notification?: unknown;
  } = globalThis,
): boolean {
  return Boolean(
    scope.navigator?.serviceWorker && scope.PushManager && scope.Notification,
  );
}

/** A VAPID public key (URL-safe base64) as PushManager.subscribe takes it. */
export function applicationServerKey(
  publicKey: string,
): Uint8Array<ArrayBuffer> {
  const base64 = publicKey.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export interface PushSubscriptionBody {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userAgent?: string;
}

/**
 * The body that registers a browser subscription, from
 * `PushSubscription.toJSON()`. Null when the browser gave no keys.
 */
export function pushSubscriptionBody(
  subscription: {
    endpoint?: string;
    keys?: Record<string, string | undefined>;
  },
  userAgent?: string,
): PushSubscriptionBody | null {
  const p256dh = subscription.keys?.['p256dh'];
  const auth = subscription.keys?.['auth'];
  if (!subscription.endpoint || !p256dh || !auth) return null;
  return {
    endpoint: subscription.endpoint,
    keys: { p256dh, auth },
    ...(userAgent ? { userAgent: userAgent.slice(0, 300) } : {}),
  };
}

/** What the device panel says about push on this browser. */
export function pushDeviceState(input: {
  supported: boolean;
  publicKey: string | null | undefined;
  permission: string | undefined;
  endpoint: string | null | undefined;
  registered: readonly string[];
}): 'unsupported' | 'unavailable' | 'blocked' | 'on' | 'off' {
  if (!input.supported) return 'unsupported';
  if (!input.publicKey) return 'unavailable';
  if (input.permission === 'denied') return 'blocked';
  if (input.endpoint && input.registered.includes(input.endpoint)) return 'on';
  return 'off';
}
