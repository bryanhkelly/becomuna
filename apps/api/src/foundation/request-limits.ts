import { createHash } from 'node:crypto';

const windowMs = 60_000;
/** Callers remembered at once; the longest unseen is forgotten first. */
const mostCallers = 50_000;

export interface RequestLimits {
  /** Requests a minute with one working session. */
  session: number;
  /** Requests a minute from one address without a working session. */
  address: number;
}

/** A page sends some tens of requests, and a school shares one address, so
 * both stop a runaway client and not a busy person or building. */
export const defaultRequestLimits: RequestLimits = {
  session: 1_200,
  address: 1_200,
};

export interface RequestCaller {
  address: string;
  authorization: string | undefined;
}

interface Count {
  startedAt: number;
  requests: number;
}

/** Counts requests by caller for each minute, in this process only.
 *
 * A signed-in person is counted by session and never by address, so one
 * person at a school cannot use up another's requests. A credential counts
 * against its address only when it was refused, so trying many of them stops
 * that address, while sessions already working there continue. */
export function createRequestLimiter(
  limits: RequestLimits,
  now: () => number = Date.now,
) {
  const sessions = new Map<string, Count>();
  const addresses = new Map<string, Count>();

  const current = (counts: Map<string, Count>, key: string) => {
    const count = counts.get(key);
    return count && now() - count.startedAt < windowMs ? count : undefined;
  };
  const add = (counts: Map<string, Count>, key: string) => {
    const count = current(counts, key) ?? { startedAt: now(), requests: 0 };
    count.requests += 1;
    counts.delete(key);
    counts.set(key, count);
    if (counts.size > mostCallers) {
      const [oldest] = counts.keys();
      if (oldest !== undefined) counts.delete(oldest);
    }
  };
  /** Seconds until the caller may continue, or undefined under the limit. */
  const wait = (count: Count | undefined, limit: number) =>
    count && count.requests >= limit
      ? Math.max(1, Math.ceil((count.startedAt + windowMs - now()) / 1000))
      : undefined;
  // The credential itself is never kept.
  const sessionKey = (authorization: string) =>
    createHash('sha256').update(authorization).digest('base64');

  return {
    /** Counts a request; seconds to wait when it must be refused. */
    admit({ address, authorization }: RequestCaller): number | undefined {
      const key = authorization ? sessionKey(authorization) : undefined;
      if (key && sessions.has(key)) {
        const seconds = wait(current(sessions, key), limits.session);
        if (seconds === undefined) add(sessions, key);
        return seconds;
      }
      const seconds = wait(current(addresses, address), limits.address);
      if (seconds === undefined && !key) add(addresses, address);
      return seconds;
    },
    /** Learns from the answer whether the credential works. */
    answered({ address, authorization }: RequestCaller, statusCode: number) {
      if (!authorization) return;
      const key = sessionKey(authorization);
      if (statusCode === 401) sessions.delete(key);
      if (sessions.has(key)) return;
      if (statusCode < 400) add(sessions, key);
      else add(addresses, address);
    },
  };
}

/** Health checks and signed provider messages are never limited: refusing
 * them would look like an outage, or lose a payment notice. Website pages
 * have their own limits, because the web app forwards every visitor. */
export function isLimited(method: string, url: string): boolean {
  return (
    method !== 'OPTIONS' &&
    !url.startsWith('/public/websites/') &&
    !/^\/api\/v1\/(?:health|providers|provider-callbacks)\//.test(url)
  );
}
