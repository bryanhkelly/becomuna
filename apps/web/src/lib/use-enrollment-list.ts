import { useState } from 'react';
import { apiHeaders, unwrap } from './api.js';
import { useApiContext } from './api-context.js';
import { useMyProgramEnrollments } from './enrollment-queries.js';
import {
  namedEnrollments,
  readsSiteEnrollments,
  siteEnrollments,
  type NamedEnrollment,
} from './enrollment-rows.js';
import { useFamilyClasses } from './family-queries.js';
import { queryView } from './page-state.js';
import { useSdkQuery } from './query.js';
import { useSession } from './session.js';

interface EnrollmentPage {
  items: NamedEnrollment[];
  nextCursor: string | null;
}

/**
 * The class enrollments the Enrollment page lists, a page at a time: for staff,
 * everyone's in the workspace they chose; for anyone else, their own and those of
 * the learners they support.
 */
export function useEnrollmentList() {
  const { context, client } = useApiContext();
  const { scopeKey, session } = useSession();
  const organizationId = session?.workspace.organizationId ?? '';
  const headers = apiHeaders(context);
  const staff = readsSiteEnrollments(session);
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const page = { limit: 50, ...(cursor ? { cursor } : {}) };
  const site = useSdkQuery<EnrollmentPage | null>(
    `${scopeKey}:site-enrollments:${staff}:${cursor ?? 'first'}`,
    async (signal) => {
      if (!staff) return null;
      const result = unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/class-enrollments',
          {
            headers,
            signal,
            params: { path: { organizationId }, query: page },
          },
        ),
      );
      return {
        items: siteEnrollments(result.items),
        nextCursor: result.nextCursor,
      };
    },
  );
  const own = useSdkQuery(
    `${scopeKey}:enrollments:${staff}:${cursor ?? 'first'}`,
    async (signal) =>
      staff
        ? null
        : unwrap(
            await client.GET('/api/v1/enrollments', {
              headers,
              signal,
              params: { query: page },
            }),
          ),
  );
  // The personal list carries ids; these two reads name the same records.
  const programs = useMyProgramEnrollments();
  const classes = useFamilyClasses();
  const naming =
    !staff && [programs, classes].some((read) => !read.data && read.loading);
  const query = staff ? site : own;
  const items = staff
    ? (site.data?.items ?? [])
    : namedEnrollments(
        own.data?.items ?? [],
        programs.data?.items ?? [],
        classes.data?.items ?? [],
      );
  const nextCursor = query.data?.nextCursor;
  const loading = 'Loading class enrollments...';
  return {
    staff,
    items,
    state: naming
      ? ({ kind: 'loading', message: loading } as const)
      : queryView(query, loading),
    refetch: query.refetch,
    refresh: () => {
      for (const read of staff ? [site] : [own, programs, classes])
        void read.refetch().catch(() => undefined);
    },
    paging: {
      page: cursors.length + 1,
      ...(!query.loading && cursors.length
        ? { onPreviousPage: () => setCursors((all) => all.slice(0, -1)) }
        : {}),
      ...(!query.loading && nextCursor
        ? { onNextPage: () => setCursors((all) => [...all, nextCursor]) }
        : {}),
    },
  };
}
