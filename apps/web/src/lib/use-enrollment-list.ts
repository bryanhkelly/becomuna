import { useState } from 'react';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { apiHeaders, unwrap } from './api.js';
import { useApiContext } from './api-context.js';
import { useMyProgramEnrollments } from './enrollment-queries.js';
import {
  hasStaffEnrollmentFilter,
  matchingStaffEnrollments,
  namedEnrollments,
  readsSiteEnrollments,
  siteEnrollments,
  type NamedEnrollment,
  type StaffEnrollmentFilter,
} from './enrollment-rows.js';
import { useFamilyClasses } from './family-queries.js';
import { queryView } from './page-state.js';
import { useSdkQuery } from './query.js';
import { useSession } from './session.js';

interface EnrollmentPage {
  items: NamedEnrollment[];
  nextCursor: string | null;
  complete?: boolean;
}

type StaffEnrollment =
  paths['/api/v1/organizations/{organizationId}/class-enrollments']['get']['responses'][200]['content']['application/json']['items'][number];

/**
 * The class enrollments the Enrollment page lists, a page at a time: for staff,
 * everyone's in the workspace they chose; for anyone else, their own and those of
 * the learners they support.
 */
export function useEnrollmentList(filter: StaffEnrollmentFilter = {}) {
  const { context, client } = useApiContext();
  const { scopeKey, session } = useSession();
  const organizationId = session?.workspace.organizationId ?? '';
  const headers = apiHeaders(context);
  const staff = readsSiteEnrollments(session);
  const filtered = staff && hasStaffEnrollmentFilter(filter);
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const page = { limit: 50, ...(cursor ? { cursor } : {}) };
  const site = useSdkQuery<EnrollmentPage | null>(
    `${scopeKey}:site-enrollments:${staff}:${JSON.stringify(filter)}:${cursor ?? 'first'}`,
    async (signal) => {
      if (!staff) return null;
      const readPage = async (query: { limit: number; cursor?: string }) =>
        unwrap(
          await client.GET(
            '/api/v1/organizations/{organizationId}/class-enrollments',
            {
              headers,
              signal,
              params: { path: { organizationId }, query },
            },
          ),
        );
      if (filtered) {
        // Applying the filter to one arbitrary staff page could hide the
        // selected person's placements. Traverse the authorized collection;
        // retain the SDK's completeness result instead of claiming absence.
        const collection = await iterateCollection<StaffEnrollment>(
          (after) =>
            readPage({ limit: 99, ...(after ? { cursor: after } : {}) }),
          { signal },
        );
        return {
          items: siteEnrollments(
            matchingStaffEnrollments(collection.items, filter),
          ),
          nextCursor: null,
          complete: collection.complete,
        };
      }
      const result = await readPage(page);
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
  const incomplete = filtered && site.data?.complete === false;
  const state = naming
    ? ({ kind: 'loading', message: loading } as const)
    : incomplete && !items.length
      ? ({
          kind: 'error',
          message:
            'The enrollment collection is incomplete. Matching enrollments may exist beyond the records loaded.',
        } as const)
      : queryView(query, loading);
  return {
    staff,
    items,
    filtered,
    incomplete,
    state,
    refetch: query.refetch,
    refresh: () => {
      for (const read of staff ? [site] : [own, programs, classes])
        void read.refetch().catch(() => undefined);
    },
    paging: {
      page: filtered ? 1 : cursors.length + 1,
      ...(!filtered && !query.loading && cursors.length
        ? { onPreviousPage: () => setCursors((all) => all.slice(0, -1)) }
        : {}),
      ...(!filtered && !query.loading && nextCursor
        ? { onNextPage: () => setCursors((all) => [...all, nextCursor]) }
        : {}),
    },
  };
}
