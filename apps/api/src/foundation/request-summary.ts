/** Upper bounds in milliseconds; anything slower falls in the last group. */
const durationBounds = [50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000];
const routesShown = 10;

interface RouteTotals {
  requests: number;
  refused: number;
  failed: number;
  slowestMs: number;
  /** Requests per duration group, one more than there are bounds. */
  groups: number[];
}

export interface RouteSummary {
  route: string;
  requests: number;
  /** Answered 4xx. */
  refused: number;
  /** Answered 5xx. */
  failed: number;
  /** At least 95 in 100 requests were at most this slow. */
  p95Ms: number;
  slowestMs: number;
}

export interface RequestSummary {
  requests: number;
  refused: number;
  failed: number;
  /** The most requests seen waiting for a database connection at once. */
  mostWaiting: number;
  /** Routes that failed most, then the slowest. */
  routes: RouteSummary[];
}

function percentile95({ groups, requests, slowestMs }: RouteTotals): number {
  let counted = 0;
  for (const [index, count] of groups.entries()) {
    counted += count;
    if (counted >= requests * 0.95)
      return Math.min(durationBounds[index] ?? slowestMs, slowestMs);
  }
  return slowestMs;
}

/** Totals since the last summary, kept per route pattern such as
 * `GET /api/v1/classes/:classId`. Addresses, people, organizations and
 * contents are never recorded, so the number of entries is bounded by the
 * routes the API registers. */
export function createRequestTotals() {
  let routes = new Map<string, RouteTotals>();
  let mostWaiting = 0;
  return {
    record(route: string, statusCode: number, durationMs: number) {
      const totals = routes.get(route) ?? {
        requests: 0,
        refused: 0,
        failed: 0,
        slowestMs: 0,
        groups: Array.from({ length: durationBounds.length + 1 }, () => 0),
      };
      const found = durationBounds.findIndex((bound) => durationMs <= bound);
      const group = found === -1 ? durationBounds.length : found;
      totals.requests += 1;
      if (statusCode >= 500) totals.failed += 1;
      else if (statusCode >= 400) totals.refused += 1;
      totals.slowestMs = Math.max(totals.slowestMs, Math.round(durationMs));
      totals.groups[group] = (totals.groups[group] ?? 0) + 1;
      routes.set(route, totals);
    },
    observeWaiting(waiting: number) {
      mostWaiting = Math.max(mostWaiting, waiting);
    },
    /** Returns the totals and starts again, or undefined without requests. */
    take(): RequestSummary | undefined {
      if (routes.size === 0) return undefined;
      const summaries = [...routes].map(([route, totals]) => ({
        route,
        requests: totals.requests,
        refused: totals.refused,
        failed: totals.failed,
        p95Ms: percentile95(totals),
        slowestMs: totals.slowestMs,
      }));
      const sum = (key: 'requests' | 'refused' | 'failed') =>
        summaries.reduce((total, summary) => total + summary[key], 0);
      const summary = {
        requests: sum('requests'),
        refused: sum('refused'),
        failed: sum('failed'),
        mostWaiting,
        routes: summaries
          .sort((a, b) => b.failed - a.failed || b.p95Ms - a.p95Ms)
          .slice(0, routesShown),
      };
      routes = new Map();
      mostWaiting = 0;
      return summary;
    },
  };
}
